import assert from "node:assert/strict";
import test from "node:test";
import { fixture, hype, near, reverted } from "./helpers.mjs";

test("Pausing deposits does not disable withdrawals", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("10"));
  await (await f.vault.setDepositsOpen(false)).wait();
  await (await f.vault.connect(f.alice).redeem(await f.vault.sharesOf(f.alice.address), hype("9"))).wait();
  assert.equal(await f.vault.sharesOf(f.alice.address), 0n);
});

test("A request escrows shares without fixing a HYPE value or burning supply", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  const shares = await f.vault.sharesOf(f.alice.address);
  await (await f.vault.connect(f.alice).requestRedeem(shares, 0)).wait();
  assert.equal(await f.vault.sharesOf(f.alice.address), 0n);
  assert.equal(await f.vault.totalShares(), shares);
  const request = await f.vault.requests(1);
  assert.equal(request.shares, shares);
  assert.equal(request.basisHype, hype("100"));
  assert.equal(request.state, 1n);
});

test("Queued shares retain market losses rather than shifting them onto other depositors", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await f.deposit(f.bob, hype("100"));
  await (await f.vault.connect(f.operator).invest(hype("120"), 0)).wait();
  await (await f.vault.connect(f.alice).requestRedeem(await f.vault.sharesOf(f.alice.address), 0)).wait();
  await (await f.strategy.setValue(hype("20"))).wait();
  const request = await f.vault.requests(1);
  const [gross,, fee] = await f.vault.previewRedeem(request.shares, request.basisHype);
  near(gross, hype("50"));
  assert.equal(fee, 0n);
});

test("Insufficient liquidity cannot burn shares or mark a request claimed", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  const shares = await f.vault.sharesOf(f.alice.address);
  await (await f.vault.connect(f.operator).invest(hype("60"), 0)).wait();
  await (await f.vault.connect(f.alice).requestRedeem(shares, 0)).wait();
  await reverted(() => f.vault.claimRedeem(1), f.vault, "InsufficientLiquidity");
  assert.equal((await f.vault.requests(1)).state, 1n);
  assert.equal(await f.vault.totalShares(), shares);
});

test("An operator can return liquidity and anyone can settle only to the requesting wallet", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await (await f.vault.connect(f.operator).invest(hype("60"), 0)).wait();
  await (await f.vault.connect(f.alice).requestRedeem(await f.vault.sharesOf(f.alice.address), hype("99"))).wait();
  await (await f.vault.connect(f.operator).withdrawStrategy(hype("60"), hype("59"))).wait();
  const before = await f.provider.getBalance(f.alice.address);
  await (await f.vault.connect(f.stranger).claimRedeem(1)).wait();
  near(await f.provider.getBalance(f.alice.address) - before, hype("100"));
  assert.equal((await f.vault.requests(1)).state, 2n);
  assert.equal(await f.vault.pendingRequestOf(f.alice.address), 0n);
  await reverted(() => f.vault.claimRedeem(1), f.vault, "InvalidRequest");
});

test("Only a request's owner may cancel it or change its minimum payout", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("10"));
  const shares = await f.vault.sharesOf(f.alice.address);
  await (await f.vault.connect(f.alice).requestRedeem(shares, hype("11"))).wait();
  await reverted(() => f.vault.connect(f.bob).setRedeemMinimum(1, 0), f.vault, "InvalidRequest");
  await reverted(() => f.vault.connect(f.bob).cancelRedeem(1), f.vault, "InvalidRequest");
  await reverted(() => f.vault.claimRedeem(1), f.vault, "Slippage");
  await (await f.vault.connect(f.alice).cancelRedeem(1)).wait();
  assert.equal(await f.vault.sharesOf(f.alice.address), shares);
  assert.equal(await f.vault.feeBasisHype(f.alice.address), hype("10"));
});

test("A request can still be created and cancelled when valuation is stale", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("10"));
  const shares = await f.vault.sharesOf(f.alice.address);
  const block = await f.provider.getBlock("latest");
  await (await f.strategy.setValuationTime(block.timestamp - 301)).wait();
  await reverted(() => f.vault.totalAssets(), f.vault, "StaleValuation");
  await (await f.vault.connect(f.alice).requestRedeem(shares, 0)).wait();
  await (await f.vault.connect(f.alice).cancelRedeem(1)).wait();
  assert.equal(await f.vault.sharesOf(f.alice.address), shares);
});

test("Receiving HYPE cannot reenter a deposit during redemption", async t => {
  const f = await fixture(t);
  const receiver = await f.deploy("test/fixtures/MockStrategy.sol", "ReentryReceiver", [await f.vault.getAddress()]);
  await (await receiver.enter({ value: hype("1") })).wait();
  await (await receiver.exit()).wait();
  assert.equal(await receiver.attempted(), true);
  assert.equal(await receiver.reentered(), false);
  assert.equal(await f.vault.sharesOf(await receiver.getAddress()), 0n);
});
