import assert from "node:assert/strict";
import test from "node:test";
import { POSTING_POLICY, maximumPostingCost, assessPostingBudget, reservePostingGas } from "../scripts/posting-budget.mjs";

const nowMs = Date.UTC(2026, 10, 30, 12);
const id = number => `0x${number.toString(16).padStart(64, "0")}`;
const unit = 10_000_000_000_000_000n;
const pending = (number, maxCostWei = unit) => ({ id: id(number), maxCostWei: maxCostWei.toString() });
const receipt = (number, blockTimeMs = nowMs, overrides = {}) => ({
  id: id(number), maxCostWei: unit.toString(), gasUsed: "100000", effectiveGasPrice: "100000000000",
  blockTimeMs, ...overrides,
});
const assess = overrides => assessPostingBudget({ pending: [], settled: [], newCostWei: unit, nowMs, ...overrides });

// Test fixture only. This does not satisfy production durability requirements.
function testStore() {
  let state = { pending: [], settled: [] };
  let tail = Promise.resolve();
  return {
    transact(callback) {
      const result = tail.then(async () => {
        const draft = structuredClone(state);
        const output = await callback(draft);
        state = draft;
        return output;
      });
      tail = result.catch(() => {});
      return result;
    },
    snapshot: () => structuredClone(state),
  };
}

test("The approved policy is exactly 0.03 HYPE and is not live", () => {
  assert.equal(POSTING_POLICY.dailyCapWei, 3n * unit);
  assert.equal(POSTING_POLICY.dailyCapHype, "0.03");
  assert.equal(POSTING_POLICY.liveSpendingEnabled, false);
});

test("Reservation quotes use maximum gas cost rather than a gas price snapshot", () => {
  assert.equal(maximumPostingCost("90000", "200000000"), 18000000000000n);
  assert.throws(() => maximumPostingCost("90000", "0"), /positive/);
});

test("The cap allows its exact boundary but refuses one extra wei", () => {
  assert.equal(assess({ newCostWei: 3n * unit }).withinBudget, true);
  assert.equal(assess({ newCostWei: 3n * unit + 1n }).withinBudget, false);
});

test("Outstanding transactions count in addition to today's confirmed gas", () => {
  const result = assess({ pending: [pending(1)], settled: [receipt(2)] });
  assert.equal(result.spentWei, unit);
  assert.equal(result.reservedWei, unit);
  assert.equal(result.remainingWei, unit);
});

test("Pending transactions do not release their budget when UTC midnight passes", () => {
  const result = assess({
    pending: [{ ...pending(1, 3n * unit), reservedAtMs: Date.UTC(2026, 10, 29, 23, 59) }],
    nowMs: Date.UTC(2026, 10, 30, 0, 1),
  });
  assert.equal(result.withinBudget, false);
});

test("Yesterday's confirmed gas does not consume today's allowance", () => {
  const result = assess({ settled: [receipt(1, Date.UTC(2026, 10, 29, 23, 59))] });
  assert.equal(result.spentWei, 0n);
});

test("Reverted posting transactions still count their gas", () => {
  const result = assess({ settled: [receipt(1, nowMs, { status: 0 })] });
  assert.equal(result.spentWei, unit);
});

test("Invalid or inconsistent accounting fails instead of returning free budget", () => {
  assert.throws(() => assess({ pending: [pending(1), pending(1)] }), /Duplicate/);
  assert.throws(() => assess({ newCostWei: -1n }), /Invalid/);
  assert.throws(() => assess({ newCostWei: 0.03 }), /integer wei/);
  assert.throws(() => assess({ nowMs: NaN }), /timestamp/);
  assert.throws(() => assess({ settled: [receipt(1, nowMs + 1)] }), /future/);
  assert.throws(() => assess({ settled: [receipt(1, nowMs, { maxCostWei: "1" })] }), /exceeds/);
});

test("A store is mandatory and there is no automatic in memory production ledger", async () => {
  await assert.rejects(reservePostingGas({ id: id(1), maxCostWei: unit, nowMs }), /durable budget store/);
});

test("Reservations are idempotent and their maximum cannot be increased", async () => {
  const store = testStore();
  const request = { store, id: id(1), maxCostWei: unit, nowMs };
  assert.equal((await reservePostingGas(request)).state, "reserved");
  assert.equal((await reservePostingGas(request)).state, "already_reserved");
  await assert.rejects(reservePostingGas({ ...request, maxCostWei: unit * 2n }), /cannot change/);
  assert.equal(store.snapshot().pending.length, 1);
});

test("Serialized concurrent requests cannot reserve more than the approved cap", async () => {
  const store = testStore();
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, (_, i) => reservePostingGas({ store, id: id(i), maxCostWei: unit, nowMs })),
  );
  assert.equal(results.filter(result => result.status === "fulfilled").length, 3);
  assert.equal(results.filter(result => result.status === "rejected").length, 9);
  assert.equal(store.snapshot().pending.reduce((sum, row) => sum + BigInt(row.maxCostWei), 0n), 3n * unit);
});
