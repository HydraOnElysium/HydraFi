import assert from "node:assert/strict";
import test from "node:test";
import { fixture, hype, near, reverted } from "./helpers.mjs";

test("Deposits start closed and only the owner can open them", async t => {
  const f = await fixture(t, { open: false });
  assert.equal(await f.vault.depositsOpen(), false);
  await reverted(() => f.vault.connect(f.alice).deposit(0, { value: hype("1") }), f.vault, "Closed");
  await reverted(() => f.vault.connect(f.alice).setDepositsOpen(true), f.vault, "OwnableUnauthorizedAccount");
});

test("Deposits mint shares but do not charge a performance fee", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  assert.equal(await f.vault.feeBasisHype(f.alice.address), hype("100"));
  assert.equal(await f.vault.platformFees(), 0n);
  assert.equal(await f.vault.holderFees(), 0n);
  assert.equal(await f.vault.totalAssets(), hype("100"));
  assert.equal(await f.vault.sharesOf(f.alice.address), hype("100") * 1_000_000n);
});

test("Zero deposits and unmet share minimums revert", async t => {
  const f = await fixture(t);
  await reverted(() => f.vault.deposit(0), f.vault, "InvalidAmount");
  await reverted(() => f.vault.deposit(hype("2") * 1_000_000n, { value: hype("1") }), f.vault, "Slippage");
});

test("Two wallets receive shares at the current price without diluting earlier gains", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await f.donate(hype("100"));
  await f.deposit(f.bob, hype("100"));
  const alice = await f.vault.sharesOf(f.alice.address);
  const bob = await f.vault.sharesOf(f.bob.address);
  near(alice, bob * 2n, 1_000_000n);
  const [gross] = await f.vault.previewRedeem(bob, await f.vault.feeBasisHype(f.bob.address));
  near(gross, hype("100"));
});

test("Only qualifying gains incur the 10 percent fee, divided 70 and 30", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await f.donate(hype("100"));
  const shares = await f.vault.sharesOf(f.alice.address);
  const [gross, net, fee] = await f.vault.previewRedeem(shares, hype("100"));
  near(gross, hype("200"));
  near(net, hype("190"));
  near(fee, hype("10"));
  const before = await f.provider.getBalance(f.alice.address);
  const receipt = await (await f.vault.connect(f.alice).redeem(shares, net)).wait();
  const after = await f.provider.getBalance(f.alice.address);
  assert.equal(after + receipt.fee - before, net);
  near(await f.vault.platformFees(), hype("7"));
  near(await f.vault.holderFees(), hype("3"));
  assert.equal(await f.vault.sharesOf(f.alice.address), 0n);
});

test("A loss followed by recovery below the original basis incurs no performance fee", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await (await f.vault.connect(f.operator).invest(hype("60"), 0)).wait();
  await (await f.strategy.setValue(hype("20"))).wait();
  let preview = await f.vault.previewRedeem(await f.vault.sharesOf(f.alice.address), hype("100"));
  near(preview[0], hype("60"));
  assert.equal(preview[2], 0n);
  await (await f.strategy.setValue(hype("50"))).wait();
  preview = await f.vault.previewRedeem(await f.vault.sharesOf(f.alice.address), hype("100"));
  near(preview[0], hype("90"));
  assert.equal(preview[2], 0n);
});

test("Partial redemptions remove the same proportion of the account fee basis", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await f.donate(hype("20"));
  const shares = await f.vault.sharesOf(f.alice.address);
  await (await f.vault.connect(f.alice).redeem(shares / 2n, 0)).wait();
  assert.equal(await f.vault.feeBasisHype(f.alice.address), hype("50"));
  assert.equal(await f.vault.sharesOf(f.alice.address), shares / 2n);
  near((await f.vault.previewRedeem(shares / 2n, hype("50")))[2], hype("1"));
});

test("Fees can only be paid to the immutable recipients and are not charged twice", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await f.donate(hype("100"));
  await (await f.vault.connect(f.alice).redeem(await f.vault.sharesOf(f.alice.address), 0)).wait();
  const owed = await f.vault.holderFees();
  const before = await f.provider.getBalance(f.holders.address);
  const nav = await f.vault.totalAssets();
  await (await f.vault.connect(f.stranger).claimFees(true)).wait();
  assert.equal(await f.provider.getBalance(f.holders.address) - before, owed);
  assert.equal(await f.vault.totalAssets(), nav);
  await reverted(() => f.vault.claimFees(true), f.vault, "InvalidAmount");
});

test("A donation inflation attempt cannot turn the attacker's donation into profit", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, 1n);
  await f.donate(hype("100"));
  await f.deposit(f.bob, hype("100"), 1n);
  const [, net] = await f.vault.previewRedeem(await f.vault.sharesOf(f.alice.address), 1n);
  assert.ok(net < hype("100"), "The attacker must lose money relative to their donation");
  assert.ok(await f.vault.sharesOf(f.bob.address) > 0n);
});

test("Account share totals remain conserved through multiple deposits and redemptions", async t => {
  const f = await fixture(t);
  for (let i = 1; i <= 12; i++) {
    await f.deposit(i % 2 ? f.alice : f.bob, BigInt(i) * 123456789012345n);
    if (i % 3 === 0) {
      const owned = await f.vault.sharesOf(f.alice.address);
      await (await f.vault.connect(f.alice).redeem(owned / 4n, 0)).wait();
    }
    assert.equal(
      await f.vault.totalShares(),
      await f.vault.sharesOf(f.alice.address) + await f.vault.sharesOf(f.bob.address),
    );
    assert.equal(await f.vault.platformFees() + await f.vault.holderFees(), 0n);
  }
});
