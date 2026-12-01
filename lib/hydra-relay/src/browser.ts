import { Interface, formatUnits, getAddress, parseUnits, toQuantity } from "ethers";
import { VAULT_ABI, PROPORTIONAL_ACCOUNTING_MODEL } from "./vault-protocol";
import { GATEWAY_PROBE_ADDRESS, GATEWAY_PROBE_DATA, GATEWAY_PROBE_RESULT } from "./gateway-identity";
export { relayCancellationMessage } from "./cancellation";

export const ELYSIUM_CHAIN_HEX = "0x1863d";
export const EXPLORER = "https://elysium.kinetiq.xyz";
export interface WalletProvider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
}
export type VaultReader = (to: string, data: string, account: string, value?: string) => Promise<string>;
export interface VaultIntent { from: string; to: string; data: string; value: string }
const abi = new Interface(VAULT_ABI);
export class QuoteBudgetError extends Error {
  constructor() { super("This share purchase exceeds the supplied HYPE budget."); }
}
export function parseAmount(text: string, decimals = 18, allowZero = false): bigint {
  if (!new RegExp(`^(?:0|[1-9][0-9]*)(?:\\.[0-9]{1,${decimals}})?$`).test(text)) {
    throw new Error(`Enter a plain amount with no more than ${decimals} decimal places.`);
  }
  const value = parseUnits(text, decimals);
  if (value < 0n || (!allowZero && value === 0n) || value >= 2n ** 256n) throw new Error("Enter an amount greater than zero and within the supported range.");
  return value;
}
export function displayAmount(value: string | bigint, decimals = 18): string {
  const exact = formatUnits(value, decimals);
  const magnitude = BigInt(value) < 0n ? -BigInt(value) : BigInt(value);
  if (magnitude > 0n && decimals > 6 && magnitude < 10n ** BigInt(decimals - 6)) return exact;
  const [whole, fraction] = exact.split(".");
  return `${whole}${fraction && fraction !== "0" ? "." + fraction.slice(0, 6).replace(/0+$/, "") : ""}`.replace(/\.$/, "");
}
export function minimumAfterSlippage(value: bigint, bps = 50): bigint {
  if (!Number.isInteger(bps) || bps < 0 || bps > 500) throw new Error("Choose slippage from zero through five percent.");
  const minimum = value * BigInt(10_000 - bps) / 10_000n;
  if (minimum <= 0n) throw new Error("This amount is too small for a protected transaction.");
  return minimum;
}
function intent(vault: string, account: string, method: string, args: bigint[], value = 0n): VaultIntent {
  return { to: getAddress(vault), from: getAddress(account), data: abi.encodeFunctionData(method, args), value: toQuantity(value) };
}
async function read(reader: VaultReader, vault: string, account: string, method: string, args: unknown[], value?: string) {
  const result = await reader(getAddress(vault), abi.encodeFunctionData(method, args), getAddress(account), value);
  if (!/^0x[0-9a-f]+$/i.test(result)) throw new Error("The vault returned invalid quote data.");
  return abi.decodeFunctionResult(method, result);
}
async function verifyModel(reader: VaultReader, vault: string, account: string) {
  const [model] = await read(reader, vault, account, "accountingModel", []);
  if (model !== PROPORTIONAL_ACCOUNTING_MODEL) throw new Error("This vault does not use the approved proportional position model.");
}
export async function quoteDeposit(reader: VaultReader, vault: string, account: string, amount: string, slippageBps = 50) {
  const hype = parseAmount(amount);
  await verifyModel(reader, vault, account);
  const [[supply], [cash]] = await Promise.all([
    read(reader, vault, account, "totalShares", []), read(reader, vault, account, "availableLiquidity", []),
  ]);
  // Cash provides a strict upper bound, not a NAV price. Refine with actual
  // payable deposit simulations. Abort on every failure except budget exhaustion.
  let high = hype * ((supply as bigint) + 1_000_000n) / ((cash as bigint) + 1n);
  let low = 0n;
  const budget = toQuantity(hype);
  for (let round = 0; round < 18 && low < high; round++) {
    const candidate = (low + high + 1n) / 2n;
    try {
      const [minted, spent] = await read(reader, vault, account, "deposit", [candidate], budget);
      if (minted !== candidate || (spent as bigint) <= 0n || (spent as bigint) > hype) throw new Error("Invalid executable deposit quote.");
      low = candidate;
    } catch (error) {
      if (!(error instanceof QuoteBudgetError)) throw error;
      high = candidate - 1n;
    }
  }
  const minimumShares = minimumAfterSlippage(low, slippageBps);
  const [minted, spent] = await read(reader, vault, account, "deposit", [minimumShares], budget);
  if (minted !== minimumShares || (spent as bigint) <= 0n || (spent as bigint) > hype) throw new Error("Invalid executable deposit quote.");
  return {
    expectedShares: low.toString(), minimumShares: minimumShares.toString(),
    estimatedSpentHype: String(spent), estimatedRefundHype: (hype - (spent as bigint)).toString(),
    intent: intent(vault, account, "deposit", [minimumShares], hype),
  };
}
export async function quoteWithdrawal(reader: VaultReader, vault: string, account: string, amountShares: string, slippageBps = 50) {
  const shares = parseAmount(amountShares, 24);
  await verifyModel(reader, vault, account);
  const ownedResult = await read(reader, vault, account, "sharesOf", [account]);
  const owned = ownedResult[0] as bigint;
  if (owned === 0n || shares > owned) throw new Error("This exceeds your available vault shares.");
  const [gross, net, fee] = await read(reader, vault, account, "quoteWithdrawal", [account, shares]);
  return withdrawalResult(vault, account, shares, gross as bigint, net as bigint, fee as bigint, slippageBps);
}
function withdrawalResult(vault: string, account: string, shares: bigint, gross: bigint, net: bigint, fee: bigint, slippageBps: number) {
  if (gross <= 0n || net <= 0n || fee < 0n || net + fee !== gross) throw new Error("The vault returned an invalid withdrawal quote.");
  const minimum = minimumAfterSlippage(net, slippageBps);
  return {
    shares: String(shares), grossHype: String(gross), netHype: String(net), feeHype: String(fee), minimumHype: String(minimum),
    redeemIntent: intent(vault, account, "redeem", [shares, minimum]),
    requestIntent: intent(vault, account, "requestRedeem", [shares, minimum]),
  };
}
/**
 * HYPE is a target, not a promised payment. Convert it to proportional ownership
 * using a fresh full exit quote, then simulate those exact shares. Never treat
 * pending shares as available or gains as a separate guaranteed reward balance.
 */
export async function quoteWithdrawalAmount(
  reader: VaultReader, vault: string, account: string,
  selection: "amount" | "all" | "gains", amountHype = "", slippageBps = 50,
) {
  const requested = selection === "amount" ? parseAmount(amountHype) : null;
  await verifyModel(reader, vault, account);
  const [ownedResult, basisResult] = await Promise.all([
    read(reader, vault, account, "sharesOf", [account]),
    read(reader, vault, account, "feeBasisHype", [account]),
  ]);
  const owned = ownedResult[0] as bigint, basis = basisResult[0] as bigint;
  if (owned <= 0n) throw new Error("There are no available shares. Shares in a pending withdrawal must be claimed or cancelled separately.");
  const full = await read(reader, vault, account, "quoteWithdrawal", [account, owned]);
  const fullNet = full[1] as bigint;
  const target = selection === "all" ? fullNet : selection === "gains" ? fullNet - basis : requested!;
  if (target <= 0n) throw new Error("There are no estimated gains available to withdraw.");
  if (target > fullNet) throw new Error("This exceeds your available position value. Refresh your position or choose Withdraw all.");
  const shares = target === fullNet ? owned : target * owned / fullNet;
  if (shares <= 0n) throw new Error("This amount is too small to redeem a share.");
  const [gross, net, fee] = shares === owned ? full : await read(reader, vault, account, "quoteWithdrawal", [account, shares]);
  return { ...withdrawalResult(vault, account, shares, gross as bigint, net as bigint, fee as bigint, slippageBps),
    targetHype: target.toString() };
}
export async function readPendingRequest(reader: VaultReader, vault: string, account: string) {
  const [id] = await read(reader, vault, account, "pendingRequestOf", [account]);
  if (id === 0n) return null;
  const request = await read(reader, vault, account, "requests", [id]);
  if (getAddress(request[0] as string) !== getAddress(account) || request[4] !== 1n) throw new Error("The pending request could not be verified.");
  return { id: String(id), shares: String(request[1]), basisHype: String(request[2]), minHype: String(request[3]) };
}
/** Request ownership without depending on a working pool liquidation quote. */
export async function prepareUnquotedWithdrawal(reader: VaultReader, vault: string, account: string, minimumHype: string) {
  const minimum = parseAmount(minimumHype);
  await verifyModel(reader, vault, account);
  const [shares] = await read(reader, vault, account, "sharesOf", [account]);
  if ((shares as bigint) <= 0n) throw new Error("There are no available shares to request.");
  return { shares: String(shares), minimumHype: minimum.toString(),
    requestIntent: intent(vault, account, "requestRedeem", [shares as bigint, minimum]) };
}
export function requestIntent(vault: string, account: string, action: "claim" | "cancel" | "minimum", requestId: string, minimumHype?: string): VaultIntent {
  if (!/^[1-9][0-9]*$/.test(requestId)) throw new Error("Invalid withdrawal request.");
  const id = BigInt(requestId);
  if (action === "claim") return intent(vault, account, "claimRedeem", [id]);
  if (action === "cancel") return intent(vault, account, "cancelRedeem", [id]);
  if (action === "minimum" && minimumHype !== undefined) return intent(vault, account, "setRedeemMinimum", [id, parseAmount(minimumHype)]);
  throw new Error("Unsupported withdrawal request action.");
}
export class GatewaySetupError extends Error {
  constructor(public readonly rpcUrl: string, public readonly diagnostic?: string) {
    super(diagnostic ? `Wallet gateway check failed: ${diagnostic}. Nothing was sent.` :
      "Select the HYDRA RPC in your wallet’s Elysium network settings, then try again. Adding a network does not always replace its existing RPC.");
  }
}
class WalletRpcReadError extends Error {}
function walletRpcDiagnostic(error: unknown): string {
  const value = error as { code?: unknown; message?: unknown; data?: { message?: unknown; originalError?: { message?: unknown } } } | null;
  const messages = [value?.message, value?.data?.message, value?.data?.originalError?.message]
    .filter((message): message is string => typeof message === "string" && message.length > 0);
  const detail = [...new Set(messages)].join(". ").slice(0, 360) || "Wallet RPC read failed without error details";
  return `${typeof value?.code === "number" ? `RPC ${value.code}: ` : ""}${detail}`;
}
async function isHydraGateway(provider: WalletProvider, diagnostics?: string[]): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
   try {
    const chain = await provider.request({ method: "eth_chainId" });
    if (chain !== ELYSIUM_CHAIN_HEX) {
      diagnostics?.push(`Wallet chain is ${String(chain).slice(0, 32)}, expected ${ELYSIUM_CHAIN_HEX}`);
      return false;
    }
    const identity = await provider.request({
      method: "eth_call",
      params: [{ to: GATEWAY_PROBE_ADDRESS, data: GATEWAY_PROBE_DATA }, "latest"],
    });
    if (identity === GATEWAY_PROBE_RESULT) return true;
    diagnostics?.push(`RPC read returned ${typeof identity === "string" ? identity.slice(0, 130) : "an unexpected response"} instead of the HYDRA identity`);
    return false;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    const detail = walletRpcDiagnostic(error);
    const temporary = code !== 4001 && code !== -32002 && code !== -32601 && code !== -32602 &&
      /fetch|network|timeout|timed out|disconnect|connection|temporar|unavailable|internal json.rpc/i.test(detail);
    if (temporary && attempt < 2) {
      await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
      continue;
    }
    throw new WalletRpcReadError(detail);
   }
  }
  return false;
}
export async function setupElysium(provider: WalletProvider, rpcUrl: string): Promise<void> {
  const url = new URL(rpcUrl);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("A secure public HYDRA RPC URL is required.");
  try {
  if (await isHydraGateway(provider)) return;
  await provider.request({
    method: "wallet_addEthereumChain",
    params: [{
      chainId: ELYSIUM_CHAIN_HEX, chainName: "Elysium",
      nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
      rpcUrls: [url.href], blockExplorerUrls: [EXPLORER],
    }],
  });
  await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: ELYSIUM_CHAIN_HEX }] });
  const diagnostics: string[] = [];
  if (!await isHydraGateway(provider, diagnostics)) throw new GatewaySetupError(url.href, diagnostics[0]);
  } catch (error) {
    // A connection failure is not evidence of a wrong RPC. Do not rewrite the
    // wallet network or bypass identity verification after a failed read.
    if (error instanceof WalletRpcReadError) throw new GatewaySetupError(url.href, error.message);
    throw error;
  }
}
export async function sendVaultIntent(provider: WalletProvider, transaction: VaultIntent, rpcUrl: string): Promise<string> {
  const accounts = await provider.request({ method: "eth_accounts" });
  if (!Array.isArray(accounts) || typeof accounts[0] !== "string" || getAddress(accounts[0]) !== getAddress(transaction.from)) {
    throw new Error("The selected wallet changed. Reconnect and request a new quote.");
  }
  if (!await isHydraGateway(provider)) throw new GatewaySetupError(rpcUrl);
  const hash = await provider.request({ method: "eth_sendTransaction", params: [transaction] });
  if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error("The wallet did not return a valid transaction hash.");
  return hash;
}
