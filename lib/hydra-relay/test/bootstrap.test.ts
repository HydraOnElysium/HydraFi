import assert from "node:assert/strict";
import test from "node:test";
import { Interface, Wallet, concat, keccak256, parseEther, type JsonRpcProvider } from "ethers";
import type { Pool } from "pg";
import { prepareBootstrapPlan, bootstrapHistory, checkBootstrapFees, type BootstrapAdapter } from "../src/bootstrap";
import { verifyPostingAccount, prepareNextPosting, reconcilePostings, verifyReservedTransaction } from "../src/poster";
import { readRelayConfig, INBOX_ADDRESS } from "../src/networks";
import { RelayRuntime } from "../src/runtime";
import type { PostingRow, RelayJobRow } from "../src/ledger";

// Deterministic test wallets only. Never read a configured production signer.
const owner = new Wallet("0x" + "11".repeat(32));
const other = new Wallet("0x" + "22".repeat(32));
const gas = new Wallet("0x" + "33".repeat(32));
const steps = ["strategy", "holderRewards", "vault"].map((role, nonce) => ({
  role, transaction: { from: owner.address, to: null, nonce: `0x${nonce}`, value: "0x0", data: `0x600${nonce}6000f3` },
}));
const base = { type: 2, chainId: 99901, nonce: 0, data: steps[0]!.transaction.data, value: 0n,
  gasLimit: 100_000n, maxFeePerGas: 2_000_000_000n, maxPriorityFeePerGas: 0n };
const config = { ...readRelayConfig({}), ownerAddress: owner.address, platformPayoutAddress: other.address, gasAddress: gas.address };
const adapter: BootstrapAdapter = {
  enabled: true, roleAddresses: [owner.address, other.address],
  async prepare(raw) { return prepareBootstrapPlan(raw, owner.address, steps); },
  async preflight(raw) { return this.prepare(raw); },
  async read() { return { handled: false }; },
};

test("a bootstrap envelope binds the real owner, exact creation and Elysium signature", async () => {
  const raw = await owner.signTransaction(base);
  const plan = prepareBootstrapPlan(raw, owner.address, steps);
  assert.equal(plan.action, "bootstrap:strategy");
  assert.equal(plan.account, owner.address);
  assert.equal(plan.elysiumTransactionHash, keccak256(raw));
  const abi = new Interface(["function sendL2Message(bytes message) returns(uint256)"]);
  assert.equal(abi.decodeFunctionData("sendL2Message", plan.hyperEvmTransaction.data)[0], concat(["0x04", raw]));
  assert.equal(plan.hyperEvmTransaction.to, INBOX_ADDRESS);
  assert.equal(plan.broadcast, false);
});
test("preflight omits its own queued creation without losing prior confirmed steps", async () => {
  const rows: RelayJobRow[] = [];
  for (let i = 0; i < 2; i++) {
    const raw = await owner.signTransaction({ ...base, nonce: i, data: steps[i]!.transaction.data });
    rows.push({ id: keccak256(raw), account: owner.address.toLowerCase(), elysium_nonce: String(i),
      raw_transaction: raw, action: `bootstrap:${steps[i]!.role}`, status: i ? "queued" : "landed",
      attempts: 0, error_code: null });
  }
  assert.deepEqual(bootstrapHistory(owner.address, steps, rows).hashes, rows.map(row => row.id));
  assert.deepEqual(bootstrapHistory(owner.address, steps, rows, rows[1]!.id).hashes, [rows[0]!.id]);
  assert.deepEqual(bootstrapHistory(owner.address, steps, [rows[0]!], rows[0]!.id).hashes, []);
  assert.throws(() => bootstrapHistory(owner.address, steps, [rows[1]!]), /history is incomplete/);
});
test("bootstrap rejects another wallet, chain, recipient, value, nonce and calldata", async () => {
  for (const changes of [
    { chainId: 999 }, { to: other.address }, { value: 1n }, { nonce: 3 }, { data: "0x60046000f3" },
    { gasLimit: 10_000_001n }, { maxFeePerGas: 0n },
    { accessList: [{ address: other.address, storageKeys: [] }] },
  ]) {
    const raw = await owner.signTransaction({ ...base, ...changes });
    assert.throws(() => prepareBootstrapPlan(raw, owner.address, steps));
  }
  assert.throws(() => prepareBootstrapPlan("0x" + "11".repeat(50_001), owner.address, steps));
  assert.throws(() => prepareBootstrapPlan("0x02", owner.address, steps));
  const wrong = await other.signTransaction(base);
  assert.throws(() => prepareBootstrapPlan(wrong, owner.address, steps));
});
test("bootstrap fee checks reject consumed nonces, delegated owners, insufficient gas and fees", async () => {
  const raw = await owner.signTransaction(base);
  const good = {
    getCode: async () => "0x", getBalance: async () => parseEther("1"),
    send: async () => "0x3b9aca00", getTransactionCount: async () => 0,
    getNetwork: async () => ({ chainId: 99901n }), estimateGas: async () => 75_000n,
  };
  await checkBootstrapFees(good as unknown as JsonRpcProvider, raw);
  for (const patch of [
    { getTransactionCount: async () => 1 }, { getCode: async () => "0xef0100" },
    { getBalance: async () => 1n }, { estimateGas: async () => 100_001n },
    { send: async () => "0x2540be400" }, { getNetwork: async () => ({ chainId: 999n }) },
  ]) await assert.rejects(checkBootstrapFees({ ...good, ...patch } as unknown as JsonRpcProvider, raw));
});
test("owner bootstrap does not authorize ordinary transfers or public vault calls", async () => {
  const runtime = new RelayRuntime({ config, pool: {} as Pool, elysium: {} as JsonRpcProvider,
    hyper: {} as JsonRpcProvider, bootstrap: adapter });
  const raw = await owner.signTransaction({ ...base, to: other.address, data: "0x" });
  await assert.rejects(runtime.submit(raw), /not enabled for public transactions/);
});
test("bootstrap checks the posting wallet and chain without requiring a deployed vault", async () => {
  const hyper = { getNetwork: async () => ({ chainId: 999n }),
    getTransactionCount: async () => 0,
    getCode: async (address: string) => address === gas.address ? "0x" : "0x1234" } as unknown as JsonRpcProvider;
  const deps = { config, hyper, elysium: {} as JsonRpcProvider, signer: gas,
    pool: { query: async (sql: string) => ({ rows: sql.includes("MAX(nonce)") ? [{ maximum: null, count: "0" }] : [] }) } as unknown as Pool, bootstrap: adapter };
  await verifyPostingAccount(deps);
  await assert.rejects(verifyPostingAccount({ ...deps, bootstrap: { ...adapter, enabled: false } }), /not been enabled/);
  await assert.rejects(verifyPostingAccount({ ...deps, bootstrap: { ...adapter, roleAddresses: [gas.address] } }), /cannot control/);
});
test("bootstrap queue selection excludes all ordinary jobs while financial release is off", async () => {
  let selected = false;
  const client = {
    async query(sql: string, args?: unknown[]) {
      if (sql.includes("FOR UPDATE OF j")) {
        assert.ok(sql.includes("j.action NOT LIKE 'bootstrap:%'"));
        assert.ok(sql.includes("j.action LIKE 'bootstrap:%'"));
        assert.deepEqual(args, [false, true]);
        selected = true;
      }
      return { rows: [] };
    }, release() {},
  };
  const pool = { connect: async () => client } as unknown as Pool;
  assert.equal(await prepareNextPosting({ pool, config, hyper: {} as JsonRpcProvider, elysium: {} as JsonRpcProvider,
    signer: gas, bootstrap: adapter }), false);
  assert.equal(selected, true);
});
test("a restart verifies the stored posting against the exact bootstrap job", async () => {
  const raw = await owner.signTransaction(base);
  const plan = await adapter.prepare(raw);
  const outer = await gas.signTransaction({ type: 2, chainId: 999, nonce: 0, value: 0,
    to: INBOX_ADDRESS, data: plan.hyperEvmTransaction.data, gasLimit: 200_000n,
    maxFeePerGas: 2_000_000_000n, maxPriorityFeePerGas: 0n });
  const job: RelayJobRow = { id: keccak256(raw), account: owner.address.toLowerCase(), elysium_nonce: "0",
    raw_transaction: raw, action: plan.action, status: "reserved", attempts: 1, error_code: null };
  const posting: PostingRow = { id: keccak256(outer), job_id: job.id, gas_account: gas.address.toLowerCase(),
    nonce: "0", raw_transaction: outer, max_cost_wei: "400000000000000", status: "reserved", block_number: null };
  verifyReservedTransaction(posting, job, config, plan);
  assert.throws(() => verifyReservedTransaction(posting, { ...job, id: "0x" + "ff".repeat(32) }, config, plan));
  assert.throws(() => verifyReservedTransaction(posting, { ...job, action: "deposit" }, config, plan));
  let sent = 0;
  const hyper = {
    getTransactionReceipt: async () => null,
    send: async () => { sent++; return posting.id; },
  } as unknown as JsonRpcProvider;
  const pool = { query: async (sql: string) => ({ rows: sql.includes("SELECT * FROM hydra_relay_postings")
    ? [posting] : sql.includes("SELECT * FROM hydra_relay_jobs") ? [{ ...job, action: "deposit" }] : [] }) } as unknown as Pool;
  await reconcilePostings({ pool, hyper, elysium: {} as JsonRpcProvider, config, signer: gas, bootstrap: adapter });
  assert.equal(sent, 0, "ordinary postings remain paused even if bootstrap is enabled");
});
