import assert from "node:assert/strict";
import test from "node:test";
import { keccak256 } from "ethers";
import { fixture, hype, near } from "./helpers.mjs";
import { readVaultPortfolio } from "../scripts/portfolio.mjs";

async function options(f) {
  const vaultAddress = await f.vault.getAddress();
  return {
    provider: f.provider, vaultAddress, account: f.alice.address,
    abi: JSON.parse(f.vault.interface.formatJson()),
    expectedCodeHash: keccak256(await f.provider.getCode(vaultAddress)),
    expectedChainId: 31337n,
  };
}

test("Portfolio reads actual shares and gains from one block rather than illustrative balances", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("100"));
  await f.donate(hype("100"));
  const report = await readVaultPortfolio(await options(f));
  assert.equal(report.feeBasisHype, hype("100").toString());
  near(BigInt(report.currentNetHype), hype("190"));
  near(BigInt(report.estimatedPerformanceFeeHype), hype("10"));
  near(BigInt(report.netResultHype), hype("90"));
  assert.equal(report.pending, null);
  assert.ok(report.block.hash);
  assert.doesNotThrow(() => JSON.stringify(report));
});

test("Pending withdrawal shares remain part of a wallet's reported portfolio", async t => {
  const f = await fixture(t);
  await f.deposit(f.alice, hype("10"));
  const shares = await f.vault.sharesOf(f.alice.address);
  await (await f.vault.connect(f.alice).requestRedeem(shares, hype("9"))).wait();
  const report = await readVaultPortfolio(await options(f));
  assert.equal(report.availableShares, "0");
  assert.equal(report.pendingShares, shares.toString());
  assert.equal(report.pending.hasLiquidity, true);
  assert.equal(report.pending.minimumMet, true);
  near(BigInt(report.currentGrossHype), hype("10"));
});

test("Wrong chain or bytecode cannot be represented as a verified portfolio", async t => {
  const f = await fixture(t);
  const config = await options(f);
  await assert.rejects(readVaultPortfolio({ ...config, expectedChainId: 99901 }), /Wrong network/);
  await assert.rejects(readVaultPortfolio({ ...config, expectedCodeHash: `0x${"00".repeat(32)}` }), /bytecode does not match/);
});
