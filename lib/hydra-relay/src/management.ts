import { Interface, Transaction, concat, getAddress, keccak256 } from "ethers";
import { INBOX_ADDRESS } from "./networks";
import { RelayError, type PreparedPlan } from "./preflight";

export const MANAGEMENT_POLICY = Object.freeze({
  maxInvestmentBps: 1_000n,
  maxDailyInvestmentBps: 7_000n,
  minInvestmentWei: 1_000_000_000_000_000n,
  // Must be at least the deployed vault's onchain RESERVE_BPS (30%).
  liquidityBufferBps: 3_000n,
  lossBps: 300n,
  cooldownSeconds: 900,
  maxDailyExecutionGasWei: 10_000_000_000_000_000n,
});
export const MANAGEMENT_ABI = [
  "function setOperator(address next)", "function setDepositsOpen(bool open)",
  "function invest(uint256 hype,uint256 minValueOut)", "function claimFees(bool holderStream)",
];
export type ManagementAction = "assign_operator" | "open_deposits" | "close_deposits" |
  "invest" | "claim_platform" | "claim_holders";
const abi = new Interface(MANAGEMENT_ABI);
const inbox = new Interface(["function sendL2Message(bytes message) returns(uint256)"]);

/** Strategy allocation budgets, never limits on customer deposits. */
export function managementLimits(assets: bigint) {
  if (assets < 0n) throw new RelayError("Vault assets cannot be negative", "management_valuation");
  return {
    maxInvestmentWei: assets * MANAGEMENT_POLICY.maxInvestmentBps / 10_000n,
    maxDailyInvestmentWei: assets * MANAGEMENT_POLICY.maxDailyInvestmentBps / 10_000n,
  };
}

export function managementInvestment(input: {
  assets: bigint; liquid: bigint; investedToday: bigint; lastInvestmentAt: number; now: number;
}): bigint {
  const p = MANAGEMENT_POLICY;
  if (input.assets < 0n || input.liquid < 0n || input.liquid > input.assets || input.investedToday < 0n) return 0n;
  if (input.now - input.lastInvestmentAt < p.cooldownSeconds) return 0n;
  const limits = managementLimits(input.assets);
  const spare = input.liquid - (input.assets * p.liquidityBufferBps + 9_999n) / 10_000n;
  const remaining = limits.maxDailyInvestmentWei - input.investedToday;
  const amount = [spare, remaining, limits.maxInvestmentWei].reduce((a, b) => a < b ? a : b);
  return amount >= p.minInvestmentWei ? amount : 0n;
}

export function automaticInvestment(input: Parameters<typeof managementInvestment>[0]): bigint {
  // Planning headroom avoids immediately holding a queued call after a small
  // price move. Posting preflight still enforces the full fresh limits.
  const planned = managementInvestment(input) * 9_500n / 10_000n;
  return planned >= MANAGEMENT_POLICY.minInvestmentWei ? planned : 0n;
}

export function assertManagementInvestment(amount: bigint, input: Parameters<typeof managementInvestment>[0]): void {
  if (amount < MANAGEMENT_POLICY.minInvestmentWei || amount > managementInvestment(input)) {
    throw new RelayError("Investment exceeds the current reserve, interval or daily limit", "management_amount");
  }
}

export function decodeManagementCall(
  call: { from?: unknown; to?: unknown; data?: unknown; input?: unknown; value?: unknown },
  owner: string, vault: string, operator: string | null,
): { action: ManagementAction; amount: bigint; operatorCall: boolean } {
  if (typeof call.from !== "string" || typeof call.to !== "string" || getAddress(call.to) !== getAddress(vault)) {
    throw new RelayError("Unrecognized management sender or vault", "management_identity");
  }
  const data = call.data ?? call.input;
  if (typeof data !== "string" || data.length > 138 || BigInt(String(call.value ?? "0")) !== 0n ||
    (call.data !== undefined && call.input !== undefined && call.data !== call.input)) {
    throw new RelayError("Management transactions cannot transfer HYPE", "management_value");
  }
  const decoded = abi.parseTransaction({ data });
  if (!decoded || abi.encodeFunctionData(decoded.fragment, decoded.args).toLowerCase() !== data.toLowerCase()) {
    throw new RelayError("Unrecognized management calldata", "management_data");
  }
  const sender = getAddress(call.from), isOwner = sender === getAddress(owner);
  const isOperator = operator !== null && sender === getAddress(operator);
  if (decoded.name === "invest") {
    const amount = decoded.args[0] as bigint;
    const minimum = amount * (10_000n - MANAGEMENT_POLICY.lossBps) / 10_000n;
    // Dynamic amount bounds require the fresh vault state and usage counters
    // checked by preflightSignedManagement, both at enqueue and before posting.
    if (!isOperator || amount < MANAGEMENT_POLICY.minInvestmentWei ||
      decoded.args[1] !== minimum) throw new RelayError("Investment exceeds the approved service bounds", "management_amount");
    return { action: "invest", amount, operatorCall: true };
  }
  if (decoded.name === "setOperator") {
    if (!isOwner || !operator || getAddress(decoded.args[0]) !== getAddress(operator)) {
      throw new RelayError("Only the owner can assign the configured dedicated operator", "management_identity");
    }
    return { action: "assign_operator", amount: 0n, operatorCall: false };
  }
  if (decoded.name === "setDepositsOpen") {
    if (!isOwner) throw new RelayError("Only the owner can change deposit availability", "management_identity");
    return { action: decoded.args[0] ? "open_deposits" : "close_deposits", amount: 0n, operatorCall: false };
  }
  if (!isOwner && !isOperator) throw new RelayError("Unapproved management signer", "management_identity");
  return { action: decoded.args[0] ? "claim_holders" : "claim_platform", amount: 0n, operatorCall: !isOwner };
}

export function prepareManagementPlan(raw: string, owner: string, vault: string, operator: string | null): PreparedPlan {
  if (!/^0x[0-9a-f]+$/i.test(raw) || raw.length > 16_386) throw new RelayError("Invalid management signature", "management_signature");
  const tx = Transaction.from(raw);
  if (!tx.isSigned() || tx.chainId !== 99901n || tx.type !== 2 || tx.accessList?.length ||
    tx.authorizationList?.length || tx.gasLimit <= 0n || tx.gasLimit > 10_000_000n ||
    !tx.maxFeePerGas || tx.maxFeePerGas <= 0n || (tx.maxPriorityFeePerGas ?? 0n) > tx.maxFeePerGas) {
    throw new RelayError("Invalid management transaction envelope", "management_signature");
  }
  const decoded = decodeManagementCall({ from: tx.from, to: tx.to, data: tx.data, value: tx.value }, owner, vault, operator);
  return { action: `bootstrap:management:${decoded.action}`, account: tx.from!, elysiumNonce: tx.nonce,
    elysiumTransactionHash: keccak256(raw), broadcast: false, requiresSeparateHyperEvmGas: true,
    requiresElysiumExecutionReceipt: true,
    hyperEvmTransaction: { chainId: 999, to: INBOX_ADDRESS, value: "0x0",
      data: inbox.encodeFunctionData("sendL2Message", [concat(["0x04", raw])]) } };
}
