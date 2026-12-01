import { Interface, Transaction, concat, getAddress, keccak256 } from "ethers";
import type { JsonRpcProvider } from "ethers";
import type { PoolClient } from "pg";
import { INBOX_ADDRESS } from "./networks";
import { RelayError, type PreparedPlan } from "./preflight";
import type { RelayJobRow } from "./ledger";

export interface BootstrapStep {
  role: string;
  transaction: { from: string; to: null; nonce: string; value: string; data: string };
}
export interface BootstrapAdapter {
  enabled: boolean;
  roleAddresses: string[];
  acceptsOwnerTest?(raw: string): Promise<boolean>;
  acceptsRestrictedCall?(raw: string): Promise<boolean>;
  publicDepositReady?(): Promise<boolean>;
  prepare(raw: string): Promise<PreparedPlan>;
  preflight(raw: string, client?: PoolClient): Promise<PreparedPlan>;
  read(method: string, params: unknown[]): Promise<{ handled: boolean; result?: unknown }>;
}
const inbox = new Interface(["function sendL2Message(bytes message) returns(uint256)"]);

/** Preflight omits its own queued job, not any previously approved creation. */
export function bootstrapHistory(owner: string, steps: BootstrapStep[], rows: RelayJobRow[], excludeHash?: string) {
  const jobs = steps.map(step => rows.find(job =>
    job.id !== excludeHash && BigInt(job.elysium_nonce) === BigInt(step.transaction.nonce)));
  const hashes: string[] = [];
  let gap = false;
  for (const job of jobs) {
    if (!job) { gap = true; continue; }
    if (gap) throw new RelayError("Deployment history is incomplete", "deployment_history");
    const prepared = prepareBootstrapPlan(job.raw_transaction, owner, steps);
    if (prepared.elysiumTransactionHash !== job.id) throw new RelayError("Deployment history hash mismatch", "deployment_history");
    hashes.push(job.id);
  }
  return { jobs, hashes };
}

/** Owner authority comes from the signed creation, never from a claimed address. */
export function prepareBootstrapPlan(raw: string, owner: string, steps: BootstrapStep[]): PreparedPlan {
  if (!/^0x[0-9a-f]+$/i.test(raw) || raw.length > 100_002) throw new RelayError("Invalid creation size", "invalid_creation");
  const tx = Transaction.from(raw);
  if (
    !tx.isSigned() || !tx.from || getAddress(tx.from) !== getAddress(owner) || tx.to !== null ||
    tx.chainId !== 99901n || tx.type !== 2 || tx.value !== 0n || tx.authorizationList?.length ||
    tx.accessList?.length || tx.gasLimit === 0n || tx.gasLimit > 10_000_000n ||
    !tx.maxFeePerGas || tx.maxFeePerGas <= 0n
  ) throw new RelayError("Only the approved owner's zero value contract creations are allowed", "invalid_creation");
  const step = steps.find(item => BigInt(item.transaction.nonce) === BigInt(tx.nonce));
  if (!step || step.transaction.data.toLowerCase() !== tx.data.toLowerCase()) {
    throw new RelayError("Creation does not match the immutable deployment draft", "creation_mismatch");
  }
  return {
    action: `bootstrap:${step.role}`, account: tx.from, elysiumNonce: tx.nonce,
    elysiumTransactionHash: keccak256(raw),
    hyperEvmTransaction: { chainId: 999, to: INBOX_ADDRESS, value: "0x0",
      data: inbox.encodeFunctionData("sendL2Message", [concat(["0x04", raw])]) },
    broadcast: false, requiresSeparateHyperEvmGas: true, requiresElysiumExecutionReceipt: true,
  };
}

export async function checkBootstrapFees(provider: JsonRpcProvider, raw: string): Promise<void> {
  const tx = Transaction.from(raw);
  const [code, balance, fee, nonce] = await Promise.all([
    provider.getCode(tx.from!), provider.getBalance(tx.from!), provider.send("eth_gasPrice", []),
    provider.getTransactionCount(tx.from!, "latest"),
  ]);
  if ((await provider.getNetwork()).chainId !== 99901n) throw new RelayError("Wrong Elysium chain", "chain_mismatch");
  if (code !== "0x" || nonce !== tx.nonce) throw new RelayError("Owner wallet nonce changed", "nonce_not_ready");
  if (tx.maxFeePerGas! < BigInt(fee) * 11n / 10n || tx.maxFeePerGas! > BigInt(fee) * 20n) {
    throw new RelayError("Refresh the owner gas estimate", "fee_low");
  }
  if (balance < tx.gasLimit * tx.maxFeePerGas!) throw new RelayError("Owner needs Elysium HYPE for deployment gas", "funds");
  const estimate = await provider.estimateGas({ from: tx.from!, to: null, data: tx.data, value: 0n });
  if (estimate > tx.gasLimit) throw new RelayError("Deployment gas limit is too low", "gas_low");
}
