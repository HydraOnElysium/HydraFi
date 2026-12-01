import { Contract, Transaction, Wallet, getAddress, keccak256, type JsonRpcProvider } from "ethers";
import type { Pool } from "pg";
import { maximumPostingCost } from "./posting-budget.mjs";
import { confirmPosting, reservePosting, withRelayLock, type PostingRow, type RelayJobRow } from "./ledger";
import { ELYSIUM_CONFIRMATIONS, HYPEREVM_CHAIN_ID, INBOX_ADDRESS, POSTING_CONFIRMATIONS, type RelayConfig } from "./networks";
import { RelayError, preflightUserTransaction, verifyVault } from "./preflight";
import { prepareInboxPlan } from "./inbox-plan.mjs";
import type { BootstrapAdapter } from "./bootstrap";
import type { PreparedPlan } from "./preflight";

export interface PosterDependencies {
  pool: Pool;
  elysium: JsonRpcProvider;
  hyper: JsonRpcProvider;
  config: RelayConfig;
  signer: Wallet;
  bootstrap?: BootstrapAdapter;
}

/** A different database must not restart accounting for an already used key. */
export async function verifyPostingHistory(deps: Pick<PosterDependencies, "pool" | "hyper" | "signer">): Promise<void> {
  const address = deps.signer.address.toLowerCase();
  const [history, latest, pending] = await Promise.all([
    deps.pool.query<{ maximum: string | null; count: string }>(
      "SELECT MAX(nonce)::text AS maximum, COUNT(*)::text AS count FROM hydra_relay_postings WHERE gas_account = $1", [address]),
    deps.hyper.getTransactionCount(deps.signer.address, "latest"),
    deps.hyper.getTransactionCount(deps.signer.address, "pending"),
  ]);
  const maximum = history.rows[0]?.maximum;
  const expected = maximum == null ? 0 : Number(maximum) + 1;
  if (!Number.isSafeInteger(expected) || Number(history.rows[0]?.count ?? 0) !== expected || latest > expected || pending > expected) {
    throw new RelayError("Posting history is missing or another service is using this gas wallet. Restore the reviewed ledger and stop the other signer; do not reset the budget.", "posting_history_missing");
  }
  const unresolved = await deps.pool.query<{ id: string }>(
    "SELECT id FROM hydra_relay_postings WHERE gas_account = $1 AND status <> 'confirmed' AND nonce < $2", [address, String(latest)]);
  for (const row of unresolved.rows) {
    if (!await deps.hyper.getTransactionReceipt(row.id)) {
      throw new RelayError("A posting nonce was used by a different transaction. Stop and reconcile the ledger before spending again.", "posting_nonce_conflict");
    }
  }
}

export async function verifyPostingAccount(deps: PosterDependencies): Promise<void> {
  const { config, hyper, elysium, signer } = deps;
  const publicEnabled = config.enabled && config.releaseApproved;
  if (!publicEnabled && !deps.bootstrap?.enabled) throw new RelayError("Live relay spending has not been enabled", "relay_disabled");
  if (!config.ownerAddress || !config.platformPayoutAddress || (publicEnabled && config.vaultDeploymentBlock === null)) {
    throw new RelayError("The approved deployment manifest is incomplete", "deployment_missing");
  }
  if (!config.gasAddress || getAddress(config.gasAddress) !== signer.address) throw new RelayError("The gas signer does not match the approved account", "signer_mismatch");
  if ((await hyper.getNetwork()).chainId !== BigInt(HYPEREVM_CHAIN_ID)) throw new RelayError("HyperEVM RPC returned the wrong chain", "chain_mismatch");
  const [senderCode, inboxCode] = await Promise.all([hyper.getCode(signer.address), hyper.getCode(INBOX_ADDRESS)]);
  if (senderCode !== "0x" || inboxCode === "0x") throw new RelayError("Invalid gas sender or inbox contract", "posting_code");
  await verifyPostingHistory(deps);
  if (!publicEnabled) {
    if (deps.bootstrap!.roleAddresses.some(address => getAddress(address) === signer.address)) {
      throw new RelayError("Posting wallet cannot control deployment roles", "gas_account_role");
    }
    return;
  }
  const vault = await verifyVault(elysium, config);
  const [owner, operator, strategy] = await Promise.all([
    vault.getFunction("owner")(), vault.getFunction("operator")(), vault.getFunction("strategy")(),
  ]);
  if ([owner, operator, strategy, config.vaultAddress].some(address => getAddress(address) === signer.address)) {
    throw new RelayError("The gas account must not control or hold vault assets", "gas_account_role");
  }
}

/** Verify durable signed bytes before any repeat broadcast after a restart. */
export function verifyReservedTransaction(posting: PostingRow, job: RelayJobRow, config: RelayConfig, ownerPlan?: PreparedPlan): void {
  const transaction = Transaction.from(posting.raw_transaction);
  const plan = ownerPlan ?? prepareInboxPlan({ signedElysiumTransaction: job.raw_transaction, vaultAddress: config.vaultAddress });
  if (
    plan.elysiumTransactionHash !== job.id || plan.action !== job.action ||
    plan.account?.toLowerCase() !== job.account.toLowerCase() || BigInt(plan.elysiumNonce) !== BigInt(job.elysium_nonce) ||
    !transaction.isSigned() || transaction.type !== 2 || transaction.chainId !== 999n ||
    transaction.hash !== posting.id || !transaction.from ||
    getAddress(transaction.from) !== getAddress(posting.gas_account) ||
    getAddress(transaction.from) !== getAddress(config.gasAddress!) ||
    transaction.nonce !== Number(posting.nonce) ||
    !transaction.to || getAddress(transaction.to) !== getAddress(INBOX_ADDRESS) ||
    transaction.value !== 0n || transaction.data.toLowerCase() !== plan.hyperEvmTransaction.data.toLowerCase() ||
    maximumPostingCost(transaction.gasLimit, transaction.maxFeePerGas) !== BigInt(posting.max_cost_wei)
  ) throw new RelayError("Stored posting bytes failed verification", "posting_integrity");
}

export async function reconcilePostings(deps: PosterDependencies): Promise<void> {
  const { pool, hyper, config } = deps;
  const rows = await pool.query<PostingRow>("SELECT * FROM hydra_relay_postings WHERE status <> 'confirmed' ORDER BY created_at LIMIT 10");
  for (const posting of rows.rows) {
    const receipt = await hyper.getTransactionReceipt(posting.id);
    if (receipt) {
      const height = await hyper.getBlockNumber();
      if (height - receipt.blockNumber + 1 < POSTING_CONFIRMATIONS) continue;
      const receiptStatus = receipt.status;
      if (receipt.hash.toLowerCase() !== posting.id || (receiptStatus !== 0 && receiptStatus !== 1)) {
        throw new RelayError("Posting receipt identity or status is unavailable", "receipt_invalid");
      }
      const block = await hyper.getBlock(receipt.blockNumber);
      if (!block || block.hash !== receipt.blockHash || block.timestamp * 1000 > Date.now()) throw new RelayError("Posting receipt is not canonical", "receipt_reorg");
      await withRelayLock(pool, client => confirmPosting(client, posting.id, {
        gasUsed: receipt.gasUsed, gasPrice: receipt.gasPrice, status: receiptStatus,
        blockNumber: receipt.blockNumber, blockHash: receipt.blockHash, blockTime: new Date(block.timestamp * 1000),
      }));
      continue;
    }
    if (posting.gas_account !== config.gasAddress?.toLowerCase()) continue;
    const job = await pool.query<RelayJobRow>("SELECT * FROM hydra_relay_jobs WHERE id = $1", [posting.job_id]);
    if (!job.rows[0]) throw new RelayError("Posting job is missing", "posting_integrity");
    const ownerJob = job.rows[0].action.startsWith("bootstrap:");
    if (ownerJob ? !deps.bootstrap?.enabled : (!config.enabled || !config.releaseApproved)) continue;
    if (job.rows[0].action === "deposit" && deps.bootstrap?.publicDepositReady && !await deps.bootstrap.publicDepositReady()) continue;
    const ownerPlan = ownerJob ? await deps.bootstrap!.prepare(job.rows[0].raw_transaction) : undefined;
    verifyReservedTransaction(posting, job.rows[0], config, ownerPlan);
    // Retries use the exact same signed bytes and nonce, never a new reservation.
    try {
      const hash = await hyper.send("eth_sendRawTransaction", [posting.raw_transaction]) as string;
      if (hash.toLowerCase() !== posting.id) throw new RelayError("Posting RPC returned a different hash", "posting_hash");
      await pool.query("UPDATE hydra_relay_postings SET status = 'broadcast', updated_at = clock_timestamp() WHERE id = $1 AND status <> 'confirmed'", [posting.id]);
    } catch (error) {
      if (error instanceof RelayError) throw error;
      // A timeout does not establish rejection. Keep the full reservation.
      await pool.query("UPDATE hydra_relay_jobs SET error_code = 'posting_unconfirmed', updated_at = clock_timestamp() WHERE id = $1 AND status NOT IN ('landed','execution_failed')", [posting.job_id]);
    }
  }
}

export async function reconcileExecutions(deps: PosterDependencies): Promise<void> {
  const jobs = await deps.pool.query<RelayJobRow>(`
    SELECT j.* FROM hydra_relay_jobs j WHERE j.status IN ('reserved','posted','failed')
      AND EXISTS (SELECT 1 FROM hydra_relay_postings p WHERE p.job_id = j.id)
    ORDER BY j.updated_at LIMIT 30`);
  const head = await deps.elysium.getBlockNumber();
  for (const job of jobs.rows) {
    const receipt = await deps.elysium.getTransactionReceipt(job.id);
    if (!receipt) {
      // Rotate pending jobs so one slow group cannot starve later executions.
      await deps.pool.query("UPDATE hydra_relay_jobs SET updated_at = clock_timestamp() WHERE id = $1", [job.id]);
      continue;
    }
    if (head - receipt.blockNumber + 1 < ELYSIUM_CONFIRMATIONS) continue;
    if (receipt.status !== 0 && receipt.status !== 1) throw new RelayError("Elysium receipt status is unavailable", "receipt_invalid");
    const block = await deps.elysium.getBlock(receipt.blockNumber);
    if (!block || block.hash !== receipt.blockHash) throw new RelayError("Elysium receipt is not canonical", "receipt_reorg");
    await deps.pool.query(`
      UPDATE hydra_relay_jobs SET status = $2, active = false, error_code = $3,
        updated_at = clock_timestamp() WHERE id = $1`,
    [job.id, receipt.status === 1 ? "landed" : "execution_failed", receipt.status === 1 ? null : "vault_execution_reverted"]);
  }
}

/** Persist the signature and maximum gas reservation atomically before sending. */
export async function prepareNextPosting(deps: PosterDependencies): Promise<boolean> {
  return withRelayLock(deps.pool, async client => {
    const found = await client.query<RelayJobRow>(`
      SELECT j.* FROM hydra_relay_jobs j
      WHERE j.status IN ('queued','held') AND j.active = true
      AND (($1::boolean AND j.action NOT LIKE 'bootstrap:%') OR ($2::boolean AND j.action LIKE 'bootstrap:%'))
      AND NOT EXISTS (
        SELECT 1 FROM hydra_relay_jobs previous
        WHERE previous.account = j.account AND previous.active = true AND previous.elysium_nonce < j.elysium_nonce
      ) ORDER BY j.updated_at LIMIT 1 FOR UPDATE OF j`,
    [deps.config.enabled && deps.config.releaseApproved, deps.bootstrap?.enabled === true]);
    const job = found.rows[0];
    if (!job) return false;
    try {
      const existing = await client.query("SELECT id FROM hydra_relay_postings WHERE job_id = $1", [job.id]);
      if (existing.rowCount) throw new RelayError("A posting reservation already exists", "posting_integrity");
      const landed = await deps.elysium.getTransactionReceipt(job.id);
      if (landed) {
        const canonical = await deps.elysium.getBlock(landed.blockNumber);
        if (!canonical || canonical.hash !== landed.blockHash) throw new RelayError("Elysium receipt is not canonical", "receipt_reorg");
        if (await deps.elysium.getBlockNumber() - landed.blockNumber + 1 < ELYSIUM_CONFIRMATIONS) {
          throw new RelayError("Elysium execution is awaiting confirmations", "execution_confirming");
        }
        if (landed.status !== 0 && landed.status !== 1) throw new RelayError("Elysium receipt status is unavailable", "receipt_invalid");
        await client.query("UPDATE hydra_relay_jobs SET status = $2, active = false, updated_at = clock_timestamp() WHERE id = $1", [job.id, landed.status === 1 ? "landed" : "execution_failed"]);
        return true;
      }
      const ownerJob = job.action.startsWith("bootstrap:");
      if (job.action === "deposit" && deps.bootstrap?.publicDepositReady && !await deps.bootstrap.publicDepositReady()) {
        throw new RelayError("New deposits are paused while management is unavailable", "deposits_paused");
      }
      const plan = ownerJob
        ? await deps.bootstrap!.preflight(job.raw_transaction, client)
        : await preflightUserTransaction(deps.elysium, deps.config, job.raw_transaction, client);
      const [estimate, gasPriceHex, onchainNonce, balance, nonceRow] = await Promise.all([
        deps.hyper.estimateGas({ from: deps.signer.address, to: INBOX_ADDRESS, data: plan.hyperEvmTransaction.data, value: 0 }),
        deps.hyper.send("eth_gasPrice", []) as Promise<string>,
        deps.hyper.getTransactionCount(deps.signer.address, "pending"),
        deps.hyper.getBalance(deps.signer.address),
        client.query<{ maximum: string | null }>("SELECT MAX(nonce)::text AS maximum FROM hydra_relay_postings WHERE gas_account = $1", [deps.signer.address.toLowerCase()]),
      ]);
      const previous = nonceRow.rows[0]?.maximum;
      const nonce = Math.max(onchainNonce, previous === null || previous === undefined ? 0 : Number(previous) + 1);
      if (!Number.isSafeInteger(nonce)) throw new RelayError("Invalid gas wallet nonce", "posting_nonce");
      const gasLimit = (estimate * 12n + 9n) / 10n;
      const maxFeePerGas = BigInt(gasPriceHex) * 2n;
      const maximum = maximumPostingCost(gasLimit, maxFeePerGas);
      const pending = await client.query<{ held: string }>("SELECT COALESCE(SUM(max_cost_wei), 0)::text AS held FROM hydra_relay_postings WHERE gas_account = $1 AND status <> 'confirmed'", [deps.signer.address.toLowerCase()]);
      if (balance < maximum + BigInt(pending.rows[0]!.held)) throw new RelayError("The dedicated HyperEVM gas wallet needs HYPE", "gas_wallet_unfunded");
      const raw = await deps.signer.signTransaction({
        type: 2, chainId: 999, nonce, to: INBOX_ADDRESS, data: plan.hyperEvmTransaction.data,
        value: 0, gasLimit, maxFeePerGas, maxPriorityFeePerGas: 0,
      });
      const posting: PostingRow = {
        id: keccak256(raw), job_id: job.id, gas_account: deps.signer.address.toLowerCase(),
        nonce: String(nonce), raw_transaction: raw, max_cost_wei: maximum.toString(), status: "reserved", block_number: null,
      };
      verifyReservedTransaction(posting, job, deps.config, ownerJob ? plan : undefined);
      await reservePosting(client, posting, job.action);
      return true;
    } catch (error) {
      const code = error instanceof RelayError ? error.reason : "posting_held";
      if (code === "nonce_not_ready" && await deps.elysium.getTransactionCount(job.account, "latest") > Number(job.elysium_nonce)) {
        await client.query("UPDATE hydra_relay_jobs SET status = 'failed', active = false, error_code = 'nonce_used', updated_at = clock_timestamp() WHERE id = $1", [job.id]);
        return false;
      }
      await client.query("UPDATE hydra_relay_jobs SET status = 'held', error_code = $2, updated_at = clock_timestamp() WHERE id = $1", [job.id, code]);
      return false;
    }
  });
}
