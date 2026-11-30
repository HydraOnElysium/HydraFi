import assert from "node:assert/strict";
import test from "node:test";
import { id } from "ethers";
import { fixture, hype, near, reverted } from "./helpers.mjs";

const ceil = (a, b) => (a + b - 1n) / b;
async function seeded(t, options = {}) {
  const f = await fixture(t, { proportional: true, ...options });
  await f.deposit(f.alice, hype("100"));
  await (await f.vault.connect(f.operator).invest(hype("60"), hype("59"))).wait();
  return f;
}
async function state(f) {
  return {
    shares: await f.vault.totalShares(), cash: await f.vault.availableLiquidity(),
    units: [await f.strategy.units(0), await f.strategy.units(1)],
  };
}
function noDilution(before, after) {
  const a = before.shares + 1_000_000n;
  const b = after.shares + 1_000_000n;
  assert.ok((after.cash + 1n) * a >= (before.cash + 1n) * b, "Cash per effective share fell");
  for (let i = 0; i < 2; i++) {
    assert.ok(after.units[i] * a >= before.units[i] * b, "LP units per effective share fell");
  }
}

test("Proportional accounting starts closed and has an explicit model identity", async t => {
  const f = await fixture(t, { proportional: true, open: false });
  assert.equal(await f.vault.accountingModel(), id("HYDRA_PROPORTIONAL_V1"));
  await reverted(() => f.vault.connect(f.alice).deposit(1, { value: 1 }), f.vault, "Closed");
  await reverted(() => f.vault.connect(f.alice).setDepositsOpen(true), f.vault, "OwnableUnauthorizedAccount");
});

test("A deposit buys exact shares, refunds excess and records only actual cost", async t => {
  const f = await seeded(t);
  const before = await state(f);
  const target = before.shares / 10n;
  const expectedCash = ceil((before.cash + 1n) * target, before.shares + 1_000_000n);
  const expectedPool = before.units.reduce((sum, units) => sum + ceil(units * target, before.shares + 1_000_000n), 0n);
  const expectedSpent = expectedCash + expectedPool;
  const initialBalance = await f.provider.getBalance(f.bob.address);
  const receipt = await (await f.vault.connect(f.bob).deposit(target, { value: hype("20") })).wait();
  assert.equal(initialBalance - await f.provider.getBalance(f.bob.address) - receipt.fee, expectedSpent);
  assert.equal(await f.vault.sharesOf(f.bob.address), target);
  assert.equal(await f.vault.feeBasisHype(f.bob.address), expectedSpent);
  noDilution(before, await state(f));
});

test("Cash alone cannot buy shares without the corresponding strategy collateral", async t => {
  const f = await seeded(t);
  const before = await state(f);
  await (await f.strategy.setFaults(true, false, false, false, false)).wait();
  await reverted(() => f.vault.connect(f.bob).deposit(before.shares / 10n, { value: hype("20") }), f.vault, "CollateralMismatch");
  assert.deepEqual(await state(f), before);
  assert.equal(await f.vault.sharesOf(f.bob.address), 0n);
  assert.equal(await f.vault.feeBasisHype(f.bob.address), 0n);
});

test("A deposit cannot substitute collateral identities or duplicate components", async t => {
  const f = await seeded(t);
  const target = await f.vault.totalShares() / 10n;
  await (await f.strategy.setFaults(false, false, true, false, false)).wait();
  await reverted(() => f.vault.connect(f.bob).deposit(target, { value: hype("20") }), f.vault, "CollateralMismatch");
  await (await f.strategy.setFaults(false, false, false, true, false)).wait();
  await reverted(() => f.vault.connect(f.bob).deposit(target, { value: hype("20") }), f.vault, "CollateralMismatch");
});

test("Inflated price reports cannot change shares or the actual entry cost", async t => {
  const f = await seeded(t);
  const target = await f.vault.totalShares() / 10n;
  const ordinary = await f.vault.connect(f.bob).deposit.staticCall(target, { value: hype("20") });
  await (await f.strategy.setQuoteMultiplier(1_000_000_000_000n)).wait();
  const inflated = await f.vault.connect(f.bob).deposit.staticCall(target, { value: hype("20") });
  assert.deepEqual(Array.from(ordinary), Array.from(inflated));
  await f.deposit(f.bob, hype("20"), target);
  assert.equal(await f.vault.feeBasisHype(f.bob.address), ordinary[1]);
});

test("Redemption unwinds matching LP units instead of spending other holders' cash", async t => {
  const f = await seeded(t);
  const shares = await f.vault.sharesOf(f.alice.address) / 10n;
  const before = await state(f);
  const expectedCashPart = (before.cash + 1n) * shares / (before.shares + 1_000_000n);
  const unitsRemoved = before.units.map(units => units * shares / (before.shares + 1_000_000n));
  const quote = await f.vault.connect(f.alice).redeem.staticCall(shares, 0);
  assert.equal(quote, expectedCashPart + unitsRemoved[0] + unitsRemoved[1]);
  await (await f.vault.connect(f.alice).redeem(shares, quote)).wait();
  const after = await state(f);
  assert.equal(after.cash, before.cash - expectedCashPart);
  assert.deepEqual(after.units, before.units.map((units, i) => units - unitsRemoved[i]));
  noDilution(before, after);
});

test("An exit that removes another holder's units reverts atomically", async t => {
  const f = await seeded(t);
  const before = await state(f);
  await (await f.strategy.setFaults(false, true, false, false, false)).wait();
  await reverted(() => f.vault.connect(f.alice).redeem(before.shares / 10n, 0), f.vault, "CollateralMismatch");
  assert.deepEqual(await state(f), before);
});

test("Withdrawal minimums protect actual proceeds and preserve shares on failure", async t => {
  const f = await seeded(t);
  const before = await state(f);
  const shares = before.shares / 10n;
  const quote = await f.vault.connect(f.alice).redeem.staticCall(shares, 0);
  await reverted(() => f.vault.connect(f.alice).redeem(shares, quote + 1n), f.vault, "Slippage");
  assert.deepEqual(await state(f), before);
  assert.equal(await f.vault.sharesOf(f.alice.address), before.shares);
});

test("Fees use realized HYPE profit and retain the agreed platform and holder split", async t => {
  const f = await seeded(t, { holderRewards: true });
  await (await f.owner.sendTransaction({ to: await f.strategy.bank(), value: hype("60") })).wait();
  await (await f.strategy.setPrice(0, hype("2"))).wait();
  await (await f.strategy.setPrice(1, hype("2"))).wait();
  const shares = await f.vault.sharesOf(f.alice.address);
  const net = await f.vault.connect(f.alice).redeem.staticCall(shares, 0);
  near(net, hype("154"), 10n);
  await (await f.vault.connect(f.alice).redeem(shares, net)).wait();
  near(await f.vault.platformFees(), hype("4.2"), 5n);
  near(await f.vault.holderFees(), hype("1.8"), 5n);
  const fee = await f.vault.holderFees();
  await (await f.vault.claimFees(true)).wait();
  assert.equal(await f.rewards.totalFunded(), fee);
  assert.equal(await f.rewards.totalPaid(), 0n);
});

test("Unharvested native fees belong to existing holders before the next deposit", async t => {
  const f = await seeded(t);
  const target = await f.vault.totalShares() / 10n;
  const ordinary = await f.vault.connect(f.bob).deposit.staticCall(target, { value: hype("20") });
  await (await f.owner.sendTransaction({ to: f.strategy.target, value: hype("10") })).wait();
  const harvested = await f.vault.connect(f.bob).deposit.staticCall(target, { value: hype("20") });
  near(harvested[1] - ordinary[1], hype("1"), 1n);
});

test("Executable withdrawal quotes match settlement and cannot persist a simulated unwind", async t => {
  const f = await seeded(t);
  await (await f.owner.sendTransaction({ to: await f.strategy.bank(), value: hype("60") })).wait();
  await (await f.strategy.setPrice(0, hype("2"))).wait();
  await (await f.strategy.setPrice(1, hype("2"))).wait();
  const shares = await f.vault.totalShares() / 2n;
  const before = await state(f);
  const basis = await f.vault.feeBasisHype(f.alice.address);
  const quote = await f.vault.quoteWithdrawal.staticCall(f.alice.address, shares);
  assert.equal(quote.net, await f.vault.connect(f.alice).redeem.staticCall(shares, 0));
  assert.equal(quote.gross - quote.net, quote.fee);
  assert.ok(quote.fee > 0n);
  await (await f.vault.connect(f.stranger).quoteWithdrawal(f.alice.address, shares)).wait();
  assert.deepEqual(await state(f), before);
  assert.equal(await f.vault.feeBasisHype(f.alice.address), basis);
  assert.equal(await f.vault.platformFees(), 0n);
  assert.equal(await f.vault.holderFees(), 0n);
  await reverted(() => f.vault.simulateWithdrawal(shares, basis), f.vault, "Forbidden");
});

test("Pending quotes preserve the request and reject failed collateral simulations", async t => {
  const f = await seeded(t);
  const shares = await f.vault.totalShares() / 2n;
  await (await f.vault.connect(f.alice).requestRedeem(shares, 0)).wait();
  const before = await state(f);
  const quote = await f.vault.quotePendingWithdrawal.staticCall(1);
  assert.equal(quote.net, await f.vault.connect(f.stranger).claimRedeem.staticCall(1));
  await (await f.vault.connect(f.stranger).quotePendingWithdrawal(1)).wait();
  assert.deepEqual(await state(f), before);
  assert.equal((await f.vault.requests(1)).state, 1n);
  await (await f.strategy.setFaults(false, true, false, false, false)).wait();
  await reverted(() => f.vault.quotePendingWithdrawal(1), f.vault, "CollateralMismatch");
  await reverted(() => f.vault.quotePendingWithdrawal(99), f.vault, "InvalidRequest");
});

test("Requests remain proportional through later deposits and price changes", async t => {
  const f = await seeded(t);
  const shares = await f.vault.totalShares() / 2n;
  await (await f.vault.connect(f.alice).requestRedeem(shares, 0)).wait();
  assert.equal(await f.vault.totalShares(), shares * 2n);
  await f.deposit(f.bob, hype("20"), shares / 5n);
  await (await f.strategy.setPrice(0, hype("0.5"))).wait();
  await (await f.strategy.setPrice(1, hype("0.5"))).wait();
  const request = await f.vault.requests(1);
  const expected = await f.vault.connect(f.stranger).claimRedeem.staticCall(1);
  assert.ok(expected < request.basisHype);
  assert.ok(expected > 0n);
  const balance = await f.provider.getBalance(f.alice.address);
  await (await f.vault.connect(f.stranger).claimRedeem(1)).wait();
  assert.equal(await f.provider.getBalance(f.alice.address) - balance, expected);
  assert.equal((await f.vault.requests(1)).state, 2n);
});

test("Closed deposits do not block proportional exits or request cancellation", async t => {
  const f = await seeded(t);
  await (await f.vault.setDepositsOpen(false)).wait();
  const shares = await f.vault.totalShares() / 10n;
  await (await f.vault.connect(f.alice).requestRedeem(shares, 0)).wait();
  await reverted(() => f.vault.connect(f.bob).cancelRedeem(1), f.vault, "InvalidRequest");
  await (await f.vault.connect(f.alice).cancelRedeem(1)).wait();
  await (await f.vault.connect(f.alice).redeem(shares, 0)).wait();
});

test("Reserve, concentration and quote mutation checks constrain operator allocations", async t => {
  const f = await seeded(t);
  await reverted(() => f.vault.connect(f.bob).invest(1, 0), f.vault, "Forbidden");
  await reverted(() => f.vault.connect(f.operator).invest(hype("11"), 0), f.vault, "RiskLimit");
  await (await f.strategy.setFaults(false, false, false, false, true)).wait();
  await reverted(() => f.vault.connect(f.operator).invest(1, 0), f.vault, "CollateralMismatch");
});

test("Mixed deposits and withdrawals never dilute cash or collateral per remaining share", async t => {
  const f = await seeded(t);
  let seed = 431n;
  const random = max => { seed = (seed * 1103515245n + 12345n) % (1n << 31n); return seed % max; };
  for (let step = 0; step < 30; step++) {
    const before = await state(f);
    const signer = random(2n) === 0n ? f.alice : f.bob;
    const owned = await f.vault.sharesOf(signer.address);
    if (owned > 0n && random(2n) === 0n) {
      await (await f.vault.connect(signer).redeem(owned / (random(5n) + 2n), 0)).wait();
    } else {
      const target = (random(100n) + 1n) * 1_000_000_000_000n;
      await f.deposit(signer, hype("1"), target);
    }
    const after = await state(f);
    noDilution(before, after);
    assert.equal(await f.vault.sharesOf(f.alice.address) + await f.vault.sharesOf(f.bob.address), after.shares);
    assert.equal(await f.provider.getBalance(f.strategy.target), 0n);
    assert.equal(await f.provider.getBalance(f.vault.target), after.cash + await f.vault.platformFees() + await f.vault.holderFees());
  }
});
