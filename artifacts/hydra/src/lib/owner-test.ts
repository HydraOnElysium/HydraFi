import { prepareHydraOwnerTest, type HydraOwnerTestAction, type HydraOwnerTestTransaction } from "@workspace/api-client-react";
import { getAddress, Interface, toQuantity } from "ethers";
import { GatewaySetupError, setupElysium, type WalletProvider } from "@workspace/hydra-relay/browser";
import { hydraRpcUrl, rpcCall } from "./vault-chain";
import { preserveReviewedOwnerTestIntent } from "./owner-test-review";

export const TEST_OWNER = "0x1ea7791b1c235aFD5E5AA2ED0D6B90600AEAA660";
export const TEST_VAULT = "0x1837b6eA2E8432c04C0a6Bf2ddd6dD16f43988a9";
export const MAX_TEST_DEPOSIT_WEI = 1_000_000_000_000_000n;
export const TEST_DEPOSIT_SHARES = 10n ** 21n;
export const TEST_INVEST_WEI = 10n ** 14n;
export const TEST_INVEST_MIN_WEI = 97n * 10n ** 12n;

const VAULT_IFACE = new Interface([
  "function setDepositsOpen(bool open)",
  "function deposit(uint256 shares)",
  "function invest(uint256 amount, uint256 minAssetValue)",
  "function redeem(uint256 shares, uint256 minHype)",
]);

export type DecodedTestCall =
  | { kind: "setDepositsOpen"; open: boolean }
  | { kind: "deposit"; shares: bigint }
  | { kind: "invest"; amount: bigint; minValue: bigint }
  | { kind: "redeem"; shares: bigint; minHype: bigint };

/** Decodes calldata and rejects anything that does not re-encode byte for byte. */
export function decodeTestCall(data: string): DecodedTestCall {
  const parsed = VAULT_IFACE.parseTransaction({ data });
  if (!parsed) throw new Error("Unsupported vault call.");
  const args = Array.from(parsed.args) as unknown[];
  if (VAULT_IFACE.encodeFunctionData(parsed.fragment, args).toLowerCase() !== data.toLowerCase()) {
    throw new Error("Non canonical calldata.");
  }
  switch (parsed.name) {
    case "setDepositsOpen": return { kind: "setDepositsOpen", open: args[0] as boolean };
    case "deposit": return { kind: "deposit", shares: args[0] as bigint };
    case "invest": return { kind: "invest", amount: args[0] as bigint, minValue: args[1] as bigint };
    case "redeem": return { kind: "redeem", shares: args[0] as bigint, minHype: args[1] as bigint };
    default: throw new Error("Unsupported vault call.");
  }
}

/** True only when calldata and value exactly match the approved shape for the action. */
export function checkTestCall(action: HydraOwnerTestAction, call: DecodedTestCall, value: bigint): boolean {
  switch (action) {
    case "open": return call.kind === "setDepositsOpen" && call.open === true && value === 0n;
    case "close": return call.kind === "setDepositsOpen" && call.open === false && value === 0n;
    case "deposit": return call.kind === "deposit" && call.shares === TEST_DEPOSIT_SHARES && value === MAX_TEST_DEPOSIT_WEI;
    case "invest": return call.kind === "invest" && call.amount === TEST_INVEST_WEI && call.minValue === TEST_INVEST_MIN_WEI && value === 0n;
    case "withdraw": return call.kind === "redeem" && call.shares > 0n && call.minHype > 0n && value === 0n;
    default: return false;
  }
}

/** Signs one controlled test step. Only ever called from an explicit owner click. */
export async function sendOwnerTestStep(
  provider: WalletProvider, account: string, action: HydraOwnerTestAction, reviewed: HydraOwnerTestTransaction,
): Promise<string> {
  try { await setupElysium(provider, hydraRpcUrl()); }
  catch (error) {
    if (error instanceof GatewaySetupError) throw new Error(`${error.message} RPC: ${error.rpcUrl}`);
    throw error;
  }
  // Preparation only reads/simulates. A dropped connection here is safe to
  // retry once, unlike eth_sendTransaction, which must never be retried.
  const refresh = async () => {
    try { return await prepareHydraOwnerTest({ action }); }
    catch (error) {
      if (!(error instanceof TypeError) || !/fetch|network/i.test(error.message)) throw error;
      await new Promise(resolve => setTimeout(resolve, 300));
      try { return await prepareHydraOwnerTest({ action }); }
      catch (retryError) {
        if (!(retryError instanceof TypeError)) throw retryError;
        throw new Error(`Could not refresh the unsigned ${action} review: ${retryError.message}. No signing request was sent.`);
      }
    }
  };
  const fresh = await refresh();
  if (fresh.action !== action || reviewed.action !== action) {
    throw new Error("The prepared intent changed. Prepare and review it again before signing.");
  }
  const tx = preserveReviewedOwnerTestIntent(reviewed, fresh);
  const owner = getAddress(TEST_OWNER);
  if (getAddress(fresh.owner) !== owner || getAddress(fresh.vault) !== getAddress(TEST_VAULT)) {
    throw new Error("The server returned an unexpected owner or vault.");
  }
  const accounts = await provider.request({ method: "eth_accounts" });
  if (getAddress(account) !== owner || !Array.isArray(accounts) ||
    typeof accounts[0] !== "string" || getAddress(accounts[0]) !== owner) {
    throw new Error("Select the approved vault owner wallet before signing.");
  }
  if (await provider.request({ method: "eth_chainId" }) !== "0x1863d") throw new Error("Select Elysium before signing.");
  const value = BigInt(tx.value);
  if (getAddress(tx.to) !== getAddress(TEST_VAULT) || getAddress(tx.from) !== owner ||
    tx.chainId.toLowerCase() !== "0x1863d") {
    throw new Error("Unexpected test transaction target, sender or chain.");
  }
  if (value > MAX_TEST_DEPOSIT_WEI || (action === "deposit" ? value <= 0n : value !== 0n)) {
    throw new Error("Unexpected transaction value for this step.");
  }
  if (!checkTestCall(action, decodeTestCall(tx.data), value)) {
    throw new Error("The transaction call does not match the approved step.");
  }
  if (action === "withdraw") {
    // Simulate the EXACT reviewed calldata, not the newly moving quote. No
    // signature prompt if the approved floor can no longer be executed.
    try {
      const estimate = BigInt(String(await rpcCall("eth_estimateGas", [{
        from: tx.from, to: tx.to, data: tx.data, value: tx.value,
      }])));
      const gas = (estimate * 12n + 9n) / 10n;
      if (estimate <= 0n || gas > 10_000_000n) throw new Error("Invalid gas estimate");
      tx.gas = toQuantity(gas);
    } catch {
      throw new Error("Could not validate the reviewed withdrawal minimum. Prepare a new review before signing. Nothing was sent.");
    }
  }
  const hash = await provider.request({ method: "eth_sendTransaction", params: [tx] });
  if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error("Wallet returned an invalid transaction hash.");
  return hash;
}
