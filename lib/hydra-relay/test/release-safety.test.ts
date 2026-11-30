import test from "node:test";
import assert from "node:assert/strict";
import { Wallet, id, keccak256, Interface, type JsonRpcProvider } from "ethers";
import type { Pool } from "pg";
import { assertRelayCancellation, relayCancellationMessage } from "../src/cancellation";
import { verifyPostingHistory } from "../src/poster";
import { RelayRuntime } from "../src/runtime";
import { readRelayConfig, VAULT_ABI, PROPORTIONAL_ACCOUNTING_MODEL } from "../src/networks";
import { indexVaultEvents, readFeeCollections } from "../src/indexer";

test("queue cancellation requires a fresh signature bound to wallet, hash and chain", async () => {
  const owner = Wallet.createRandom(), other = Wallet.createRandom();
  const hash = id("transaction"), now = 1000, expires = 1300;
  const signature = await owner.signMessage(relayCancellationMessage(hash, owner.address, expires));
  assertRelayCancellation(hash, owner.address, expires, signature, now);
  assert.throws(() => assertRelayCancellation(id("different"), owner.address, expires, signature, now), /Only/);
  assert.throws(() => assertRelayCancellation(hash, other.address, expires, signature, now), /Only/);
  assert.throws(() => assertRelayCancellation(hash, owner.address, expires, signature, 1400), /expired/);
  assert.throws(() => assertRelayCancellation(hash, owner.address, expires, signature, 0), /expired/);
});

test("only unreserved jobs can be removed and their nonce is freed atomically", async () => {
  const owner = Wallet.createRandom(), hash = id("unposted");
  let reserved = true, status = "held", active = true;
  const client = { release() {}, query: async (sql: string) => {
    if (sql.includes("SELECT * FROM hydra_relay_jobs")) return { rows: [{ id: hash, account: owner.address, status }] };
    if (sql.includes("SELECT id FROM hydra_relay_postings")) return { rows: [], rowCount: reserved ? 1 : 0 };
    if (sql.includes("UPDATE hydra_relay_jobs")) { status = "cancelled"; active = false; }
    return { rows: [], rowCount: 0 };
  }};
  const runtime = new RelayRuntime({ config: readRelayConfig({}), pool: { connect: async () => client } as unknown as Pool,
    elysium: {} as JsonRpcProvider, hyper: {} as JsonRpcProvider });
  const expiresAt = Math.floor(Date.now()/1000) + 300;
  const signature = await owner.signMessage(relayCancellationMessage(hash, owner.address, expiresAt));
  await assert.rejects(runtime.cancelUnposted(hash, owner.address, expiresAt, signature), /reserved or sent/);
  assert.equal(active, true);
  reserved = false;
  assert.equal((await runtime.cancelUnposted(hash, owner.address, expiresAt, signature)).status, "cancelled");
  assert.equal(active, false);
});

test("a fresh or incomplete database cannot reset spending for a used posting key", async () => {
  const signer = Wallet.createRandom();
  let count = "0", maximum: string | null = null, nonce = 3, receipt: unknown = null, conflict = false;
  const deps = { signer,
    pool: { query: async (sql: string) => ({ rows: sql.includes("MAX(nonce)") ? [{ count, maximum }] : conflict ? [{ id: id("conflict") }] : [] }) } as unknown as Pool,
    hyper: { getTransactionCount: async () => nonce, getTransactionReceipt: async () => receipt } as unknown as JsonRpcProvider,
  };
  await assert.rejects(verifyPostingHistory(deps), /history is missing/);
  count = "2"; maximum = "2";
  await assert.rejects(verifyPostingHistory(deps), /history is missing/);
  count = "3"; await verifyPostingHistory(deps);
  conflict = true;
  await assert.rejects(verifyPostingHistory(deps), /different transaction/);
  receipt = {}; await verifyPostingHistory(deps);
  count = "0"; maximum = null; nonce = 0; conflict = false;
  await verifyPostingHistory(deps);
});

test("fee collection backfills without regressing the existing wallet history cursor", async () => {
  const vault = Wallet.createRandom().address, platform = Wallet.createRandom().address;
  const abi = new Interface(VAULT_ABI);
  const event = abi.encodeEventLog(abi.getEvent("FeesClaimed")!, [platform, false, 7n]);
  const writes: { sql: string; params: unknown[] }[] = [];
  const client = { release() {}, query: async (sql: string, params: unknown[] = []) => {
    writes.push({ sql, params });
    if (sql.includes("pg_try_advisory")) return { rows: [{ locked: true }] };
    if (sql.includes("SELECT * FROM hydra_chain_cursors")) return { rows: [{ block_number: 10000, block_hash: id("10000") }] };
    return { rows: [] };
  }};
  const provider = { getNetwork: async () => ({ chainId: 99901n }), getCode: async () => "0x6000",
    call: async () => abi.encodeFunctionResult("accountingModel", [PROPORTIONAL_ACCOUNTING_MODEL]),
    getBlockNumber: async () => 10012,
    getBlock: async (n: number) => ({ hash: id(String(n)), timestamp: 1000 }),
    getLogs: async ({ fromBlock, toBlock }: { fromBlock: number; toBlock: number }) => {
      assert.equal(fromBlock, 100); assert.equal(toBlock, 2099);
      return [{ ...event, removed: false, blockNumber: 101, blockHash: id("101"), transactionHash: id("fee"), index: 0 }];
    },
  } as unknown as JsonRpcProvider;
  const more = await indexVaultEvents({ connect: async () => client } as unknown as Pool, provider,
    { ...readRelayConfig({}), vaultAddress: vault, vaultCodeHash: keccak256("0x6000"), vaultDeploymentBlock: 100 });
  assert.equal(more, true, "The worker can immediately continue a bounded catchup batch");
  const inserted = writes.find(x => x.sql.includes("INSERT INTO hydra_chain_events"))!;
  assert.equal(inserted.params[2], platform.toLowerCase()); assert.equal(inserted.params[9], "7");
  const cursors = writes.filter(x => x.sql.includes("INSERT INTO hydra_chain_cursors"));
  assert.equal(cursors.length, 1); assert.equal(cursors[0]!.params[0], `99901:${vault.toLowerCase()}:fees`);
});

test("unknown collection history is not displayed as zero", async () => {
  let indexed: string | null = null;
  const pool = { query: async () => ({ rows: [{ indexed, platform: "0", holders: "0" }] }) } as unknown as Pool;
  const vault = Wallet.createRandom().address;
  assert.equal((await readFeeCollections(pool, vault)).collectedPlatformFeesHype, null);
  indexed = "100";
  assert.equal((await readFeeCollections(pool, vault)).collectedPlatformFeesHype, "0");
});
