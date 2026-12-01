import { Interface, getAddress, type JsonRpcProvider } from "ethers";
import type { Pool } from "pg";
import { VAULT_ABI, type RelayConfig } from "./networks";
import { verifyVault } from "./preflight";

const FINALITY_DEPTH = 6;
const INDEX_LOCK = 684593102;
const decoder = new Interface(VAULT_ABI);
const walletEvents = new Set(["Deposit", "Redeemed", "RedemptionRequested", "RedemptionCancelled", "RedemptionMinimumUpdated", "FeesClaimed"]);

export async function indexVaultEvents(pool: Pool, provider: JsonRpcProvider, config: RelayConfig): Promise<boolean> {
  if (!config.vaultAddress || config.vaultDeploymentBlock === null) return false;
  await verifyVault(provider, config);
  const vault = config.vaultAddress.toLowerCase();
  const cursorId = `99901:${vault}`;
  const target = await provider.getBlockNumber() - FINALITY_DEPTH;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lock = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_xact_lock($1) AS locked", [INDEX_LOCK]);
    if (!lock.rows[0]!.locked) { await client.query("ROLLBACK"); return false; }
    const cursors = await client.query<{ block_number: number; block_hash: string }>("SELECT * FROM hydra_chain_cursors WHERE id = $1 FOR UPDATE", [cursorId]);
    const cursor = cursors.rows[0];
    let previous = cursor ? Number(cursor.block_number) : config.vaultDeploymentBlock - 1;
    const feesCursorId = `${cursorId}:fees`;
    const feeCursors = await client.query<{ block_number: number }>("SELECT block_number FROM hydra_chain_cursors WHERE id = $1 FOR UPDATE", [feesCursorId]);
    let feesPrevious = feeCursors.rows[0] ? Number(feeCursors.rows[0].block_number) : config.vaultDeploymentBlock - 1;
    if (cursor && previous >= 0) {
      const block = await provider.getBlock(previous);
      if (!block || block.hash !== cursor.block_hash) {
        // With only one checkpoint, no older prefix can be assumed canonical.
        // Rebuild the derived index from deployment instead of trusting 64 blocks.
        previous = config.vaultDeploymentBlock - 1;
        feesPrevious = previous;
        await client.query("DELETE FROM hydra_chain_cursors WHERE id = $1", [feesCursorId]);
        await client.query("DELETE FROM hydra_chain_events WHERE chain_id = '99901' AND vault = $1 AND block_number > $2", [vault, previous]);
        const rewind = previous >= 0 ? await provider.getBlock(previous) : null;
        await client.query("UPDATE hydra_chain_cursors SET block_number = $2, block_hash = $3, updated_at = clock_timestamp() WHERE id = $1", [cursorId, previous, rewind?.hash ?? "0x"]);
      }
    }
    // Backfill previously ignored fee events without resetting wallet history.
    const from = Math.min(previous, feesPrevious) + 1;
    if (from > target) { await client.query("COMMIT"); return false; }
    let to = Math.min(target, from + 1_999);
    let endBlock = await provider.getBlock(to);
    if (!endBlock?.hash) throw new Error("Indexing block is unavailable");
    let logs;
    try { logs = await provider.getLogs({ address: config.vaultAddress, fromBlock: from, toBlock: to }); }
    catch (error) {
      // Retry a smaller READ range when a provider limits log-query size.
      // Never advance the cursor or manufacture an empty result on failure.
      if (to - from < 500) throw error;
      to = Math.min(target, from + 499);
      endBlock = await provider.getBlock(to);
      if (!endBlock?.hash) throw new Error("Indexing retry block is unavailable");
      logs = await provider.getLogs({ address: config.vaultAddress, fromBlock: from, toBlock: to });
    }
    const blocks = new Map<number, { hash: string | null; timestamp: number }>();
    for (const log of logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index)) {
      if (log.removed) throw new Error("Cannot index a removed event");
      let event;
      try { event = decoder.parseLog(log); } catch { continue; }
      if (!event || !walletEvents.has(event.name)) continue;
      const values: Record<string, string> = Object.fromEntries(event.fragment.inputs.map((input, i) => [input.name, String(event.args[i])]));
      let account = (values.account ?? values.recipient)?.toLowerCase();
      if (!account && values.id) {
        const request = await client.query<{ account: string }>(`
          SELECT account FROM hydra_chain_events WHERE chain_id = '99901' AND vault = $1
          AND kind = 'RedemptionRequested' AND request_id = $2 ORDER BY block_number DESC LIMIT 1`, [vault, values.id]);
        account = request.rows[0]?.account;
      }
      if (!account) throw new Error("A withdrawal event has no indexed request owner");
      if (!blocks.has(log.blockNumber)) {
        const block = await provider.getBlock(log.blockNumber);
        if (!block) throw new Error("Event block is unavailable");
        blocks.set(log.blockNumber, block);
      }
      const block = blocks.get(log.blockNumber)!;
      if (block.hash !== log.blockHash) throw new Error("Event changed during indexing");
      const id = `99901:${vault}:${log.transactionHash}:${log.index}`;
      await client.query(`
        INSERT INTO hydra_chain_events
          (id,chain_id,vault,account,kind,transaction_hash,block_number,log_index,block_hash,block_time,amount_hype,basis_hype,fee_hype,shares,request_id,data)
        VALUES ($1,'99901',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT (id) DO NOTHING`,
      [id, vault, account, event.name, log.transactionHash, log.blockNumber, log.index, log.blockHash,
        new Date(block.timestamp * 1000), values.hype ?? values.netHype ?? null, values.basisHype ?? null,
        values.feeHype ?? null, values.shares ?? null, values.id ?? null, JSON.stringify(values)]);
    }
    if ((await provider.getBlock(to))?.hash !== endBlock.hash) throw new Error("Indexing range changed before commit");
    if (to > previous) await client.query(`
      INSERT INTO hydra_chain_cursors (id,block_number,block_hash) VALUES ($1,$2,$3)
      ON CONFLICT (id) DO UPDATE SET block_number = EXCLUDED.block_number,
        block_hash = EXCLUDED.block_hash, updated_at = clock_timestamp()`,
    [cursorId, to, endBlock.hash]);
    await client.query(`
      INSERT INTO hydra_chain_cursors (id,block_number,block_hash) VALUES ($1,$2,$3)
      ON CONFLICT (id) DO UPDATE SET block_number = EXCLUDED.block_number,
        block_hash = EXCLUDED.block_hash, updated_at = clock_timestamp()`,
    [feesCursorId, to, endBlock.hash]);
    await client.query("COMMIT");
    return to < target;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}

export async function readFeeCollections(pool: Pool, vault: string) {
  const address = getAddress(vault).toLowerCase();
  const result = await pool.query<{ indexed: string | null; platform: string; holders: string }>(`
    SELECT (SELECT block_number::text FROM hydra_chain_cursors WHERE id = $2) AS indexed,
      COALESCE(SUM(amount_hype) FILTER (WHERE data->>'holderStream' = 'false'), 0)::text AS platform,
      COALESCE(SUM(amount_hype) FILTER (WHERE data->>'holderStream' = 'true'), 0)::text AS holders
    FROM hydra_chain_events WHERE chain_id = '99901' AND vault = $1 AND kind = 'FeesClaimed'`,
  [address, `99901:${address}:fees`]);
  const row = result.rows[0];
  return { collectedPlatformFeesHype: row?.indexed == null ? null : row.platform,
    collectedHolderFundingHype: row?.indexed == null ? null : row.holders,
    feesIndexedThroughBlock: row?.indexed == null ? null : Number(row.indexed) };
}

export async function readVaultActivity(pool: Pool, provider: JsonRpcProvider, config: RelayConfig, address: string) {
  await verifyVault(provider, config);
  const vault = config.vaultAddress!.toLowerCase();
  const account = getAddress(address).toLowerCase();
  const target = Math.max(0, await provider.getBlockNumber() - FINALITY_DEPTH);
  const client = await pool.connect();
  try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const cursor = await client.query<{ block_number: number }>("SELECT block_number FROM hydra_chain_cursors WHERE id = $1", [`99901:${vault}`]);
  const indexed = cursor.rows[0] ? Number(cursor.rows[0].block_number) : null;
  const complete = indexed !== null && indexed >= target;
  const rows = await client.query(`
    SELECT * FROM hydra_chain_events WHERE chain_id = '99901' AND vault = $1 AND account = $2
    ORDER BY block_number DESC, log_index DESC LIMIT 50`, [vault, account]);
  const totals = await client.query<{ deposits: string; withdrawals: string; fees: string; realized: string }>(`
    SELECT COALESCE(SUM(amount_hype) FILTER (WHERE kind = 'Deposit'),0)::text AS deposits,
      COALESCE(SUM(amount_hype) FILTER (WHERE kind = 'Redeemed'),0)::text AS withdrawals,
      COALESCE(SUM(fee_hype) FILTER (WHERE kind = 'Redeemed'),0)::text AS fees,
      COALESCE(SUM(amount_hype - basis_hype) FILTER (WHERE kind = 'Redeemed'),0)::text AS realized
    FROM hydra_chain_events WHERE chain_id = '99901' AND vault = $1 AND account = $2`, [vault, account]);
  const sum = totals.rows[0]!;
  const result = {
    complete, indexedThroughBlock: indexed, confirmedTargetBlock: target,
    // A complete canonical prefix is real history, even while newer blocks are
    // catching up. Consumers label its block explicitly; no cursor means unknown.
    depositedHype: indexed !== null ? sum.deposits : null, withdrawnHype: indexed !== null ? sum.withdrawals : null,
    performanceFeesHype: indexed !== null ? sum.fees : null, realizedNetResultHype: indexed !== null ? sum.realized : null,
    events: rows.rows.map(row => ({
      id: row.id as string, kind: row.kind as string, transactionHash: row.transaction_hash as string,
      blockNumber: Number(row.block_number), timestamp: (row.block_time as Date).toISOString(),
      amountHype: row.amount_hype as string | null, basisHype: row.basis_hype as string | null,
      feeHype: row.fee_hype as string | null, shares: row.shares as string | null, requestId: row.request_id as string | null,
    })),
  };
  await client.query("COMMIT");
  return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}
