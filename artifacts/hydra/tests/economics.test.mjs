import assert from "node:assert/strict";
import test from "node:test";
import { ECONOMICS as E, splitCreatorRevenue, splitPerformanceGain } from "../src/lib/economics.ts";

test("received creator fees use the approved 50/30/10/10 allocation", () => {
  assert.equal(E.platformShare + E.tokenHolderShare + E.buyAndBurnShare + E.treasuryShare, 100);
  assert.deepEqual(splitCreatorRevenue(100), {
    platform: 50,
    holders: 30,
    buyAndBurn: 10,
    treasury: 10,
  });
});

test("creator revenue is conserved for zero and fractional amounts", () => {
  for (const revenue of [0, 0.01, 1, 26, 21, 21_000]) {
    const total = Object.values(splitCreatorRevenue(revenue)).reduce((sum, value) => sum + value, 0);
    assert.ok(Math.abs(total - revenue) < Math.max(1, revenue) * 1e-12);
  }
});

test("the recipients divide the creator stream, not the whole trading fee", () => {
  for (const [rate, expected] of [
    [E.creatorBeforeLp, { platform: 13, holders: 7.8, buyAndBurn: 2.6, treasury: 2.6 }],
    [E.creatorAfterLp, { platform: 10.5, holders: 6.3, buyAndBurn: 2.1, treasury: 2.1 }],
  ]) {
    const received = 1_000 * rate / 100;
    const actual = splitCreatorRevenue(received);
    for (const key of Object.keys(expected)) {
      assert.ok(Math.abs(actual[key] - expected[key]) < 1e-10, key);
    }
  }
});

test("vault performance fees stay unchanged at 10 percent, split 70/30", () => {
  assert.equal(E.performanceFee, 10);
  assert.equal(E.performancePlatformShare, 70);
  assert.equal(E.performanceHolderShare, 30);
  assert.deepEqual(splitPerformanceGain(100), {
    depositors: 90,
    fee: 10,
    holders: 3,
    platform: 7,
  });
});
