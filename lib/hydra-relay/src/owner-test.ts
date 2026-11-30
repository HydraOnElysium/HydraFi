import { Interface, Transaction, concat, getAddress, keccak256 } from "ethers";
import { INBOX_ADDRESS } from "./networks";
import { RelayError, type PreparedPlan } from "./preflight";

export const OWNER_TEST_DEPOSIT = 1_000_000_000_000_000n;
export const OWNER_TEST_SHARES = OWNER_TEST_DEPOSIT * 1_000_000n;
export const OWNER_TEST_INVESTMENT = 100_000_000_000_000n;
export const OWNER_TEST_MIN_INVESTMENT = OWNER_TEST_INVESTMENT * 97n / 100n;
export const OWNER_TEST_ABI = [
  "function setDepositsOpen(bool open)", "function deposit(uint256 targetShares) payable",
  "function invest(uint256 hype,uint256 minValueOut)",
  "function redeem(uint256 shares,uint256 minHype)",
];
export type OwnerTestAction = "open" | "deposit" | "invest" | "withdraw" | "close";
export interface OwnerTestProgressInput {
  enabled: boolean; open: boolean; shares: bigint; total: bigint; balance: bigint;
  pending: boolean; failed: boolean; deposited: boolean; landed: ReadonlySet<OwnerTestAction>;
}
export function ownerTestProgress(input: OwnerTestProgressInput) {
  const { enabled, open, shares, total, balance, pending, failed, deposited, landed } = input;
  if (["open", "deposit", "invest", "withdraw", "close"].every(action => landed.has(action as OwnerTestAction))) {
    return { phase: "complete" as const, nextAction: null, blockers: [] as string[] };
  }
  let phase: "ready" | "awaiting_confirmation" | "needs_review" | "complete" = "ready";
  let nextAction: OwnerTestAction | null = null;
  const blockers: string[] = [];
  if (!enabled) blockers.push("The restricted owner test is disabled. Public release flags are unchanged.");
  if (pending) phase = "awaiting_confirmation";
  else if (["open", "deposit", "invest", "withdraw", "close"].every(action => landed.has(action as OwnerTestAction)) &&
    shares === 0n && !open) phase = "complete";
  else if (failed) {
    phase = "needs_review";
    blockers.push("An earlier test action failed. Do not repeat the deposit. Withdraw your shares or close deposits.");
    nextAction = shares > 0n ? "withdraw" : open ? "close" : null;
  } else if (shares > 0n) {
    nextAction = !landed.has("invest") && open && landed.has("deposit") &&
      shares === OWNER_TEST_SHARES && total === shares && balance === OWNER_TEST_DEPOSIT ? "invest" : "withdraw";
  } else if (landed.has("withdraw") && open) nextAction = "close";
  else if (!open && !deposited && !landed.has("open") && total === 0n && balance === 0n) nextAction = "open";
  else if (open && landed.has("open") && !deposited && total === 0n && balance === 0n) nextAction = "deposit";
  else {
    phase = "needs_review";
    blockers.push("The vault differs from the empty single owner test state. Review before continuing.");
    nextAction = open ? "close" : null;
  }
  return { phase, nextAction, blockers };
}
export function assertOwnerTestAction(input: OwnerTestProgressInput, action: OwnerTestAction) {
  if (!input.enabled) throw new RelayError("Owner testing is disabled", "owner_test_disabled");
  if (input.pending) throw new RelayError("Wait for posting and execution confirmations", "owner_test_pending");
  if (action === "close" && input.open) return;
  if (action === "withdraw" && input.shares > 0n) return;
  const progress = ownerTestProgress(input);
  if (progress.phase !== "ready" || progress.blockers.length || action !== progress.nextAction) {
    throw new RelayError("This owner test action is not currently allowed", "owner_test_order");
  }
}
const actions = new Interface(OWNER_TEST_ABI);
const inbox = new Interface(["function sendL2Message(bytes message) returns(uint256)"]);

/** Pure bounds check shared by wallet simulation and signed delivery. */
export function decodeOwnerTestCall(
  call: { from?: unknown; to?: unknown; data?: unknown; input?: unknown; value?: unknown },
  owner: string, vault: string,
): { action: OwnerTestAction; args: readonly unknown[] } {
  if (typeof call.from !== "string" || getAddress(call.from) !== getAddress(owner) ||
    typeof call.to !== "string" || getAddress(call.to) !== getAddress(vault)) {
    throw new RelayError("Only the reviewed vault owner and vault are supported", "owner_test_identity");
  }
  const data = call.data ?? call.input;
  if (typeof data !== "string" || data.length > 138 || (call.data && call.input && call.data !== call.input)) {
    throw new RelayError("Invalid owner test data", "owner_test_data");
  }
  const value = BigInt(String(call.value ?? "0"));
  const decoded = actions.parseTransaction({ data, value });
  if (!decoded || actions.encodeFunctionData(decoded.fragment, decoded.args).toLowerCase() !== data.toLowerCase()) {
    throw new RelayError("Noncanonical owner test call", "owner_test_data");
  }
  let action: OwnerTestAction;
  if (decoded.name === "setDepositsOpen") action = decoded.args[0] ? "open" : "close";
  else if (decoded.name === "deposit") {
    if (value !== OWNER_TEST_DEPOSIT || decoded.args[0] !== OWNER_TEST_SHARES) {
      throw new RelayError("Only the exact 0.001 HYPE test deposit is supported", "owner_test_amount");
    }
    action = "deposit";
  } else if (decoded.name === "invest") {
    if (decoded.args[0] !== OWNER_TEST_INVESTMENT || decoded.args[1] !== OWNER_TEST_MIN_INVESTMENT) {
      throw new RelayError("Only the reviewed test investment and loss bound are supported", "owner_test_amount");
    }
    action = "invest";
  } else {
    if (decoded.args[0] <= 0n || decoded.args[1] <= 0n) {
      throw new RelayError("Withdrawal shares and minimum must be positive", "owner_test_amount");
    }
    action = "withdraw";
  }
  if (action !== "deposit" && value !== 0n) {
    throw new RelayError("Only the test deposit can send HYPE", "owner_test_amount");
  }
  return { action, args: Array.from(decoded.args) };
}

export function prepareOwnerTestPlan(raw: string, owner: string, vault: string): PreparedPlan {
  if (!/^0x[0-9a-f]+$/i.test(raw) || raw.length > 16_386) {
    throw new RelayError("Invalid owner test transaction size", "owner_test_data");
  }
  const tx = Transaction.from(raw);
  if (!tx.isSigned() || !tx.from || tx.chainId !== 99901n || tx.type !== 2 ||
    tx.authorizationList?.length || tx.accessList?.length || tx.gasLimit <= 0n ||
    tx.gasLimit > 10_000_000n || !tx.maxFeePerGas || tx.maxFeePerGas <= 0n) {
    throw new RelayError("Invalid owner test signature or envelope", "owner_test_signature");
  }
  const { action } = decodeOwnerTestCall({ from: tx.from, to: tx.to, data: tx.data, value: tx.value }, owner, vault);
  return { action: `bootstrap:test:${action}`, account: tx.from, elysiumNonce: tx.nonce,
    elysiumTransactionHash: keccak256(raw), broadcast: false,
    requiresSeparateHyperEvmGas: true, requiresElysiumExecutionReceipt: true,
    hyperEvmTransaction: { chainId: 999, to: INBOX_ADDRESS, value: "0x0",
      data: inbox.encodeFunctionData("sendL2Message", [concat(["0x04", raw])]) } };
}
