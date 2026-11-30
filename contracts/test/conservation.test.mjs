import assert from "node:assert/strict";
import test from "node:test";
import { fixture, hype } from "./helpers.mjs";

test("Share, cash and fee accounting remain conserved across a reproducible mixed sequence", async t => {
  const f = await fixture(t);
  const accounts = [f.alice, f.bob, f.stranger];
  let seed = 123456789;
  const random = limit => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  };
  for (let step = 0; step < 60; step++) {
    const account = accounts[random(accounts.length)];
    const owned = await f.vault.sharesOf(account.address);
    const pending = await f.vault.pendingRequestOf(account.address);
    const action = random(6);
    if (action === 0) {
      await f.donate(hype("0.01"));
    } else if (action === 1 && pending !== 0n) {
      await (await f.vault.connect(account).cancelRedeem(pending)).wait();
    } else if (action === 2 && pending !== 0n) {
      await (await f.vault.claimRedeem(pending)).wait();
    } else if (action === 3 && owned > 10n && pending === 0n) {
      await (await f.vault.connect(account).requestRedeem(owned / 2n, 0)).wait();
    } else if (action === 4 && owned > 10n) {
      await (await f.vault.connect(account).redeem(owned / 3n, 0)).wait();
    } else {
      await f.deposit(account, BigInt(random(1000) + 1) * 1000000000000n);
    }
    let accountedShares = 0n;
    for (const wallet of accounts) {
      accountedShares += await f.vault.sharesOf(wallet.address);
      const id = await f.vault.pendingRequestOf(wallet.address);
      if (id !== 0n) {
        const request = await f.vault.requests(id);
        assert.equal(request.state, 1n);
        accountedShares += request.shares;
      }
    }
    assert.equal(await f.vault.totalShares(), accountedShares, `Shares at step ${step}`);
    assert.equal(
      await f.provider.getBalance(await f.vault.getAddress()),
      await f.vault.totalAssets() + await f.vault.platformFees() + await f.vault.holderFees(),
      `Cash and liabilities at step ${step}`,
    );
  }
});
