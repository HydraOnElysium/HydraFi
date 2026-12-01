import type { Pool, PoolClient } from "pg";
import { POSTING_POLICY } from "./posting-budget.mjs";
import { RelayError } from "./preflight";

const RELAY_LOCK = 684593101;
export interface RelayJobRow {
  id: string; account: string; elysium_nonce: string; raw_transaction: string;
  action: string; status: string; attempts: number; error_code: string | null;
}
export interface PostingRow {
  id: string; job_id: string; gas_account: string; nonce: string; raw_transaction: string;
  max_cost_wei: string; status: string; block_number: number | null;
}
export interface BudgetSnapshot {
  day: string; spentWei: bigint; reservedWei: bigint; remainingWei: bigint;
}

/** One PostgreSQL lock protects the global cap and gas nonce across instances. */
export async function withRelayLock<T>(pool: Pool, callback: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '5s'");
    await client.query("SET LOCAL statement_timeout = '30s'");
    await client.query("SELECT pg_advisory_xact_lock($1)", [RELAY_LOCK]);
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function readBudget(client: Pick<PoolClient, "query">): Promise<BudgetSnapshot> {
  const result = await client.query<{
    day: string; spent: string; reserved: string;
  }>(`
    SELECT to_char(statement_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
      COALESCE(SUM(actual_cost_wei) FILTER (
        WHERE status = 'confirmed' AND block_time >=
          (date_trunc('day', statement_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
      ), 0)::text AS spent,
      COALESCE(SUM(max_cost_wei) FILTER (WHERE status <> 'confirmed'), 0)::text AS reserved
    FROM hydra_relay_postings`);
  const row = result.rows[0]!;
  const spentWei = BigInt(row.spent);
  const reservedWei = BigInt(row.reserved);
  if (spentWei < 0n || reservedWei < 0n) throw new Error("Invalid persistent gas accounting");
  const committed = spentWei + reservedWei;
  return { day: row.day, spentWei, reservedWei, remainingWei: committed >= POSTING_POLICY.dailyCapWei ? 0n : POSTING_POLICY.dailyCapWei - committed };
}

export async function enqueueJob(
  pool: Pool, job: Omit<RelayJobRow, "status" | "attempts" | "error_code">,
  verify?: (client: PoolClient) => Promise<void>,
): Promise<string> {
  return withRelayLock(pool, async client => {
    const existing = await client.query<RelayJobRow>("SELECT * FROM hydra_relay_jobs WHERE id = $1", [job.id]);
    const row = existing.rows[0];
    if (row) {
      if (row.status === "cancelled") throw new RelayError("This signed transaction was removed from the queue. Prepare a fresh transaction.", "transaction_cancelled");
      if (row.status === "failed") throw new Error("A previous posting failed; review it before retrying");
      return row.id;
    }
    const active = await client.query("SELECT id FROM hydra_relay_jobs WHERE account = $1 AND elysium_nonce = $2 AND active = true", [job.account, job.elysium_nonce]);
    if (active.rowCount) throw new Error("This wallet nonce already has a pending transaction");
    const counts = await client.query<{ pending: string; daily: string }>(`
      SELECT COUNT(*) FILTER (WHERE active = true)::text AS pending,
        COUNT(*) FILTER (WHERE created_at >= (clock_timestamp() - INTERVAL '24 hours'))::text AS daily
      FROM hydra_relay_jobs WHERE account = $1`, [job.account]);
    if (Number(counts.rows[0]!.pending) >= 3 || Number(counts.rows[0]!.daily) >= 100) throw new Error("Wallet relay request limit reached");
    if (verify) await verify(client);
    await client.query(`
      INSERT INTO hydra_relay_jobs (id, account, elysium_nonce, raw_transaction, action)
      VALUES ($1, $2, $3, $4, $5)`,
    [job.id, job.account, job.elysium_nonce, job.raw_transaction, job.action]);
    return job.id;
  });
}

/** Must be called in the same locked transaction that assigns the gas nonce. */
export async function reservePosting(client: PoolClient, posting: PostingRow, action: string): Promise<void> {
  const cost = BigInt(posting.max_cost_wei);
  if (cost <= 0n || cost > POSTING_POLICY.dailyCapWei) throw new Error("Invalid posting reservation");
  const budget = await readBudget(client);
  // Keep the final 20 percent available for money leaving and request changes.
  const ownerRecovery = action === "bootstrap:test:withdraw" || action === "bootstrap:test:close" ||
    action === "bootstrap:management:close_deposits";
  const protectedExitBudget = action === "deposit" || (action.startsWith("bootstrap:") && !ownerRecovery)
    ? POSTING_POLICY.dailyCapWei / 5n : 0n;
  if (budget.remainingWei < cost + protectedExitBudget) throw new RelayError("The shared posting budget is held for withdrawals or exhausted until the next UTC day", "posting_budget");
  await client.query(`
    INSERT INTO hydra_relay_postings
      (id, job_id, gas_account, nonce, raw_transaction, max_cost_wei)
    VALUES ($1, $2, $3, $4, $5, $6)`,
  [posting.id, posting.job_id, posting.gas_account, posting.nonce, posting.raw_transaction, posting.max_cost_wei]);
  await client.query("UPDATE hydra_relay_jobs SET status = 'reserved', attempts = attempts + 1, updated_at = clock_timestamp() WHERE id = $1", [posting.job_id]);
}

export async function confirmPosting(
  client: PoolClient, id: string,
  receipt: { gasUsed: bigint; gasPrice: bigint; status: number; blockNumber: number; blockHash: string; blockTime: Date },
): Promise<void> {
  const result = await client.query<PostingRow>("SELECT * FROM hydra_relay_postings WHERE id = $1 FOR UPDATE", [id]);
  const posting = result.rows[0];
  if (!posting) throw new Error("Posting reservation not found");
  if (posting.status === "confirmed") return;
  const paid = receipt.gasUsed * receipt.gasPrice;
  if (paid < 0n || paid > BigInt(posting.max_cost_wei)) throw new Error("Receipt exceeds the reserved gas maximum");
  await client.query(`
    UPDATE hydra_relay_postings SET status = 'confirmed', receipt_status = $2,
      actual_cost_wei = $3, block_number = $4, block_hash = $5, block_time = $6,
      updated_at = clock_timestamp() WHERE id = $1`,
  [id, receipt.status, paid.toString(), receipt.blockNumber, receipt.blockHash, receipt.blockTime]);
  await client.query(`
    UPDATE hydra_relay_jobs SET status = $2, active = $3, error_code = $4,
      updated_at = clock_timestamp() WHERE id = $1 AND status NOT IN ('landed', 'execution_failed')`,
  [posting.job_id, receipt.status === 1 ? "posted" : "failed", receipt.status === 1, receipt.status === 1 ? null : "posting-reverted"]);
}
