import assert from "node:assert/strict";
import test from "node:test";
import { fixture, hype, reverted } from "./helpers.mjs";

test("Only the designated operator can allocate assets", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await reverted(() => f.vault.connect(f.stranger).invest(hype("10"), 0), f.vault, "Forbidden");
});

test("Investing below the required 30 percent liquid reserve reverts atomically", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await reverted(() => f.vault.connect(f.operator).invest(hype("71"), 0), f.vault, "RiskLimit");
  assert.equal(await f.strategy.value(), 0n);
  assert.equal(await f.vault.availableLiquidity(), hype("100"));
});

test("A single token above the 20 percent exposure limit is refused", async t => {
  const f = await fixture(t);
  const token = await f.deploy("test/fixtures/MockStrategy.sol", "MockAsset");
  await f.deposit(f.alice, hype("100"));
  await (await f.strategy.setExposures([await token.getAddress()], [hype("21")])).wait();
  await reverted(() => f.vault.connect(f.operator).invest(hype("30"), 0), f.vault, "RiskLimit");
});

test("Duplicate token entries cannot split exposure to bypass the cap", async t => {
  const f = await fixture(t);
  const token = await f.deploy("test/fixtures/MockStrategy.sol", "MockAsset");
  await f.deposit(f.alice, hype("100"));
  await (await f.strategy.setExposures([await token.getAddress(), await token.getAddress()], [hype("15"), hype("15")])).wait();
  await reverted(() => f.vault.connect(f.operator).invest(hype("30"), 0), f.vault, "RiskLimit");
});

test("Investment execution loss above the configured bound reverts atomically", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await (await f.strategy.setExecutionLoss(500)).wait();
  await reverted(() => f.vault.connect(f.operator).invest(hype("30"), 0), f.vault, "Slippage");
  assert.equal(await f.strategy.value(), 0n);
  assert.equal(await f.vault.totalAssets(), hype("100"));
});

test("Stale or future valuation is rejected instead of fabricating a share price", async t => {
  const f = await fixture(t);
  const block = await f.provider.getBlock("latest");
  await (await f.strategy.setValuationTime(block.timestamp + 1000)).wait();
  await reverted(() => f.vault.totalAssets(), f.vault, "StaleValuation");
});

test("Pausing deposits prevents new strategy allocations but permits liquidity exits", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await (await f.vault.connect(f.operator).invest(hype("30"), 0)).wait();
  await (await f.vault.setDepositsOpen(false)).wait();
  await reverted(() => f.vault.connect(f.operator).invest(hype("1"), 0), f.vault, "Closed");
  await (await f.vault.connect(f.operator).withdrawStrategy(hype("30"), hype("29"))).wait();
  assert.equal(await f.vault.totalAssets(), hype("100"));
});
