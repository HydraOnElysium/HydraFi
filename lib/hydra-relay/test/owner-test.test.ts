import assert from "node:assert/strict";
import test from "node:test";
import { Interface, Wallet } from "ethers";
import type { JsonRpcProvider } from "ethers";
import type { Pool, PoolClient } from "pg";
import { reservePosting } from "../src/ledger";
import {
  OWNER_TEST_ABI, OWNER_TEST_DEPOSIT, OWNER_TEST_SHARES, OWNER_TEST_INVESTMENT, OWNER_TEST_MIN_INVESTMENT,
  prepareOwnerTestPlan, decodeOwnerTestCall, ownerTestProgress, assertOwnerTestAction,
  type OwnerTestProgressInput, type OwnerTestAction,
} from "../src/owner-test";
import { RelayRuntime } from "../src/runtime";
import { readRelayConfig } from "../src/networks";
import { RelayError } from "../src/preflight";

// Disposable deterministic test signers, never configured user keys.
const owner = new Wallet("0x" + "11".repeat(32));
const other = new Wallet("0x" + "22".repeat(32));
const vault = "0x" + "44".repeat(20);
const abi = new Interface(OWNER_TEST_ABI);
const envelope = { type: 2, chainId: 99901, nonce: 5, to: vault, value: 0n,
  gasLimit: 3_000_000n, maxFeePerGas: 2_000_000_000n, maxPriorityFeePerGas: 0n,
  data: abi.encodeFunctionData("setDepositsOpen", [true]) };
const input = (changes: Partial<OwnerTestProgressInput> = {}): OwnerTestProgressInput => ({
  enabled: true, open: false, shares: 0n, total: 0n, balance: 0n, pending: false, failed: false,
  deposited: false, landed: new Set<OwnerTestAction>(), ...changes,
});
test("signed owner test supports only the five exact reviewed actions", async () => {
  const cases = [
    ["open", "setDepositsOpen", [true], 0n],
    ["close", "setDepositsOpen", [false], 0n],
    ["deposit", "deposit", [OWNER_TEST_SHARES], OWNER_TEST_DEPOSIT],
    ["invest", "invest", [OWNER_TEST_INVESTMENT, OWNER_TEST_MIN_INVESTMENT], 0n],
    ["withdraw", "redeem", [OWNER_TEST_SHARES, 990_000_000_000_000n], 0n],
  ] as const;
  for (const [action, method, args, value] of cases) {
    const raw = await owner.signTransaction({ ...envelope, data: abi.encodeFunctionData(method, args), value });
    const plan = prepareOwnerTestPlan(raw, owner.address, vault);
    assert.equal(plan.action, `bootstrap:test:${action}`);
    assert.equal(plan.account, owner.address);
    assert.equal(plan.broadcast, false);
    assert.equal(plan.requiresElysiumExecutionReceipt, true);
    assert.equal(plan.hyperEvmTransaction.value, "0x0");
  }
});
test("test signature rejects wrong wallet, vault, chain and dangerous envelope fields", async () => {
  const wrongWallet = await other.signTransaction(envelope);
  assert.throws(() => prepareOwnerTestPlan(wrongWallet, owner.address, vault));
  for (const change of [
    { to: other.address }, { chainId: 999 }, { value: 1n }, { gasLimit: 10_000_001n },
    { gasLimit: 0n }, { maxFeePerGas: 0n },
    { accessList: [{ address: vault, storageKeys: [] }] },
    { data: envelope.data + "00" }, { data: "0xdeadbeef" },
  ]) {
    const raw = await owner.signTransaction({ ...envelope, ...change });
    assert.throws(() => prepareOwnerTestPlan(raw, owner.address, vault));
  }
});
test("deposit, investment, minimums and canonical calldata cannot expand the test", () => {
  const call = (method: string, args: unknown[], value = 0n) => ({
    from: owner.address, to: vault, value, data: abi.encodeFunctionData(method, args),
  });
  for (const tx of [
    call("deposit", [OWNER_TEST_SHARES], OWNER_TEST_DEPOSIT + 1n),
    call("deposit", [OWNER_TEST_SHARES - 1n], OWNER_TEST_DEPOSIT),
    call("deposit", [OWNER_TEST_SHARES], 0n),
    call("invest", [OWNER_TEST_INVESTMENT + 1n, OWNER_TEST_MIN_INVESTMENT]),
    call("invest", [OWNER_TEST_INVESTMENT, 0n]),
    call("redeem", [1n, 0n]), call("redeem", [0n, 1n]),
    { ...call("setDepositsOpen", [true]), input: "0x00" },
  ]) assert.throws(() => decodeOwnerTestCall(tx, owner.address, vault));
});
test("progress follows open, one deposit, bounded investment, exit and close", () => {
  assert.equal(ownerTestProgress(input()).nextAction, "open");
  const opened = input({ open: true, landed: new Set(["open"]) });
  assert.equal(ownerTestProgress(opened).nextAction, "deposit");
  const deposited = { ...opened, deposited: true, shares: OWNER_TEST_SHARES, total: OWNER_TEST_SHARES,
    balance: OWNER_TEST_DEPOSIT, landed: new Set<OwnerTestAction>(["open", "deposit"]) };
  assert.equal(ownerTestProgress(deposited).nextAction, "invest");
  assert.throws(() => assertOwnerTestAction(deposited, "deposit"));
  const invested = { ...deposited, landed: new Set<OwnerTestAction>(["open", "deposit", "invest"]) };
  assert.equal(ownerTestProgress(invested).nextAction, "withdraw");
  assert.throws(() => assertOwnerTestAction(invested, "invest"));
  const withdrawn = input({ open: true, deposited: true,
    landed: new Set(["open", "deposit", "invest", "withdraw"]) });
  assert.equal(ownerTestProgress(withdrawn).nextAction, "close");
  assert.equal(ownerTestProgress(input({ deposited: true,
    landed: new Set(["open", "deposit", "invest", "withdraw", "close"]) })).phase, "complete");
});
test("pending work and other depositors stop investment; recovery never authorizes more funding", () => {
  const funded = input({ open: true, deposited: true, shares: OWNER_TEST_SHARES, total: OWNER_TEST_SHARES,
    balance: OWNER_TEST_DEPOSIT, landed: new Set(["open", "deposit"]) });
  const otherDeposits = { ...funded, total: funded.total + 1n };
  assert.throws(() => assertOwnerTestAction(otherDeposits, "invest"));
  assertOwnerTestAction(otherDeposits, "withdraw");
  const failed = { ...funded, failed: true };
  assert.equal(ownerTestProgress(failed).phase, "needs_review");
  assertOwnerTestAction(failed, "withdraw");
  assertOwnerTestAction(failed, "close");
  assert.throws(() => assertOwnerTestAction(failed, "deposit"));
  assert.throws(() => assertOwnerTestAction(failed, "invest"));
  assert.throws(() => assertOwnerTestAction({ ...funded, pending: true }, "withdraw"));
  assert.throws(() => assertOwnerTestAction({ ...funded, enabled: false }, "withdraw"));
  assert.throws(() => assertOwnerTestAction(input({ deposited: true }), "open"));
});
test("restricted routing never enables public spending and only recognizes the approved owner", async () => {
  const runtime = new RelayRuntime({ config: readRelayConfig({}), pool: {} as Pool,
    elysium: {} as JsonRpcProvider, hyper: {} as JsonRpcProvider,
    bootstrap: { enabled: true, roleAddresses: [owner.address],
      async acceptsOwnerTest(raw) {
        try { prepareOwnerTestPlan(raw, owner.address, vault); return true; } catch { return false; }
      },
      async prepare(raw) { return prepareOwnerTestPlan(raw, owner.address, vault); },
      async preflight(raw) { return this.prepare(raw); },
      async read() { return { handled: false }; },
    } });
  await assert.rejects(runtime.submit(await owner.signTransaction(envelope)),
    error => error instanceof RelayError && error.reason === "signer_missing");
  await assert.rejects(runtime.submit(await other.signTransaction(envelope)),
    error => error instanceof RelayError && error.reason === "relay_disabled");
});
test("test withdrawal and closing can use the protected exit budget without raising the cap", async () => {
  const client = { query: async () => ({ rows: [
    { day: "2026-11-30", spent: "29000000000000000", reserved: "0" },
  ] }) } as unknown as PoolClient;
  const posting = { id: "0x" + "1".repeat(64), job_id: "0x" + "2".repeat(64),
    gas_account: owner.address, nonce: "0", raw_transaction: "0x01",
    max_cost_wei: "10000000000000", status: "reserved", block_number: null };
  await assert.rejects(reservePosting(client, posting, "bootstrap:test:open"));
  await assert.rejects(reservePosting(client, posting, "bootstrap:test:deposit"));
  await assert.rejects(reservePosting(client, posting, "bootstrap:test:invest"));
  await reservePosting(client, posting, "bootstrap:test:withdraw");
  await reservePosting(client, posting, "bootstrap:test:close");
  await assert.rejects(reservePosting(client, { ...posting, max_cost_wei: "1000000000000001" }, "bootstrap:test:withdraw"));
});
