import assert from "node:assert/strict";
import test from "node:test";
import { ZeroHash, concat, keccak256 } from "ethers";
import { fixture, hype, reverted } from "./helpers.mjs";
import { buildHolderRewards, holderRewardLeaf, verifyHolderRewards } from "../scripts/holder-rewards.mjs";
import { readHolderSnapshot } from "../scripts/holder-snapshot.mjs";

async function rewardsFixture(t) {
  const f = await fixture(t, { holderRewards: true });
  // Real vault fee accounting, with local donated gain, not a live strategy return.
  await f.deposit(f.alice, hype("100"));
  await f.donate(hype("100"));
  await (await f.vault.connect(f.alice).redeem(await f.vault.sharesOf(f.alice.address), 0)).wait();
  const fee = await f.vault.holderFees();
  await (await f.vault.connect(f.stranger).claimFees(true)).wait();
  const block = await f.provider.getBlock("latest");
  const input = {
    chainId: (await f.provider.getNetwork()).chainId,
    distributor: await f.rewards.getAddress(), holderToken: await f.rewardToken.getAddress(),
    epochId: 1, snapshotBlock: block.number, snapshotHash: block.hash, fundingWei: fee,
    balances: [{ account: f.alice.address, balance: 2n }, { account: f.bob.address, balance: 1n }],
  };
  const plan = buildHolderRewards(input);
  const publish = async (data = plan) => (await f.rewards.publishEpoch(
    data.root, data.manifest.fundingWei, data.manifest.snapshotBlock,
    data.manifest.snapshotHash, data.manifestHash,
  )).wait();
  const activate = async () => {
    await f.connection.provider.request({ method: "evm_increaseTime", params: [3601] });
    await f.connection.provider.request({ method: "evm_mine", params: [] });
  };
  return { ...f, fee, input, plan, publish, activate };
}

test("Vault funds only the holder stream, and funding is not a holder payment", async t => {
  const f = await rewardsFixture(t);
  assert.equal(await f.rewards.totalFunded(), f.fee);
  assert.equal(await f.rewards.totalPaid(), 0n);
  assert.equal(await f.rewards.unallocatedHype(), f.fee);
  assert.equal(await f.vault.holderFees(), 0n);
  assert.ok(await f.vault.platformFees() > 0n);
  await reverted(() => f.owner.sendTransaction({ to: f.rewards.target, value: 1n }), f.rewards, "UnauthorizedFunding");
});

test("Only the owner can publish, and cannot reserve more than funded fees", async t => {
  const f = await rewardsFixture(t);
  const args = [f.plan.root, f.fee, f.input.snapshotBlock, f.input.snapshotHash, f.plan.manifestHash];
  await reverted(() => f.rewards.connect(f.stranger).publishEpoch(...args), f.rewards, "OwnableUnauthorizedAccount");
  args[1] = f.fee + 1n;
  await reverted(() => f.rewards.publishEpoch(...args), f.rewards, "InsufficientFunding");
  args[1] = f.fee;
  args[0] = ZeroHash;
  await reverted(() => f.rewards.publishEpoch(...args), f.rewards, "InvalidEpoch");
  await f.publish();
  assert.equal(await f.rewards.totalReserved(), f.fee);
  assert.equal(await f.rewards.unallocatedHype(), 0n);
  await reverted(() => f.publish(), f.rewards, "InsufficientFunding");
});

test("Claims wait for publication delay, then pay the holder, never the submitter", async t => {
  const f = await rewardsFixture(t);
  await f.publish();
  const c = f.plan.claims.find(row => row.account === f.alice.address);
  await reverted(() => f.rewards.claim(1, c.account, c.amountWei, c.proof), f.rewards, "NotClaimable");
  await f.activate();
  const before = await f.provider.getBalance(c.account);
  await (await f.rewards.connect(f.stranger).claim(1, c.account, c.amountWei, c.proof)).wait();
  assert.equal(await f.provider.getBalance(c.account) - before, BigInt(c.amountWei));
  assert.equal(await f.rewards.totalPaid(), BigInt(c.amountWei));
  await reverted(() => f.rewards.claim(1, c.account, c.amountWei, c.proof), f.rewards, "AlreadyClaimed");
});

test("Changing the account, amount or epoch invalidates an otherwise valid proof", async t => {
  const f = await rewardsFixture(t);
  await f.publish();
  await f.activate();
  const c = f.plan.claims[0];
  await reverted(() => f.rewards.claim(1, f.stranger.address, c.amountWei, c.proof), f.rewards, "InvalidProof");
  await reverted(() => f.rewards.claim(1, c.account, BigInt(c.amountWei) + 1n, c.proof), f.rewards, "InvalidProof");
  await reverted(() => f.rewards.claim(2, c.account, c.amountWei, c.proof), f.rewards, "InvalidEpoch");
  assert.equal(await f.rewards.totalPaid(), 0n);
});

test("Pending publications can be cancelled, but active claims cannot be revoked", async t => {
  const f = await rewardsFixture(t);
  await f.publish();
  await (await f.rewards.cancelEpoch(1)).wait();
  assert.equal(await f.rewards.totalReserved(), 0n);
  assert.equal(await f.rewards.unallocatedHype(), f.fee);
  const c = f.plan.claims[0];
  await reverted(() => f.rewards.claim(1, c.account, c.amountWei, c.proof), f.rewards, "InvalidEpoch");
  const second = buildHolderRewards({ ...f.input, epochId: 2 });
  await f.publish(second);
  await f.activate();
  await reverted(() => f.rewards.cancelEpoch(2), f.rewards, "NotClaimable");
  for (const row of second.claims) {
    await (await f.rewards.claim(2, row.account, row.amountWei, row.proof)).wait();
  }
  assert.equal(await f.rewards.totalPaid(), f.fee);
  assert.equal(await f.rewards.totalReserved(), 0n);
  assert.equal(await f.provider.getBalance(f.rewards.target), 0n);
});

test("Allocations conserve every wei and are independent of input order", async t => {
  const f = await rewardsFixture(t);
  const balances = [f.alice, f.bob, f.stranger].map(signer => ({ account: signer.address, balance: 1n }));
  const a = buildHolderRewards({ ...f.input, fundingWei: 11n, balances });
  const b = buildHolderRewards({ ...f.input, fundingWei: 11n, balances: [...balances].reverse() });
  assert.deepEqual(a, b);
  assert.equal(a.claims.reduce((sum, c) => sum + BigInt(c.amountWei), 0n), 11n);
  for (const c of a.claims) {
    let node = holderRewardLeaf({
      ...f.input, account: c.account, amount: c.amountWei,
    });
    for (const sibling of c.proof) node = keccak256(concat([node, sibling].sort()));
    assert.equal(node, a.root);
  }
  assert.throws(() => buildHolderRewards({ ...f.input, balances: [balances[0], balances[0]] }), /Duplicate/);
  assert.throws(() => buildHolderRewards({ ...f.input, fundingWei: Number.MAX_SAFE_INTEGER + 1 }), /Unsafe/);
});

test("Contract budgets isolate other epochs even if the publisher builds an overallocated root", async t => {
  const f = await rewardsFixture(t);
  const malicious = buildHolderRewards({ ...f.input, fundingWei: f.fee * 3n });
  await (await f.rewards.publishEpoch(
    malicious.root, f.fee / 2n, f.input.snapshotBlock, f.input.snapshotHash, malicious.manifestHash,
  )).wait();
  const second = buildHolderRewards({ ...f.input, epochId: 2, fundingWei: f.fee - f.fee / 2n });
  await f.publish(second);
  await f.activate();
  const c = malicious.claims[0];
  await reverted(() => f.rewards.claim(1, c.account, c.amountWei, c.proof), f.rewards, "InsufficientFunding");
  for (const row of second.claims) {
    await (await f.rewards.claim(2, row.account, row.amountWei, row.proof)).wait();
  }
  assert.equal(await f.rewards.totalReserved(), f.fee / 2n);
});

test("Snapshot replay matches historical token balances, burns and Montra exclusions", async t => {
  const f = await fixture(t, { holderRewards: true });
  const deployment = await f.rewardToken.deploymentTransaction().wait();
  await (await f.rewardToken.mint(f.alice.address, 100n)).wait();
  await (await f.rewardToken.mint(f.bob.address, 50n)).wait();
  await (await f.rewardToken.setExcluded(f.bob.address, true)).wait();
  await (await f.rewardToken.connect(f.alice).transfer(f.stranger.address, 25n)).wait();
  await (await f.rewardToken.connect(f.alice).burn(5n)).wait();
  const snapshot = await f.provider.getBlock("latest");
  await (await f.rewardToken.connect(f.alice).transfer(f.bob.address, 10n)).wait();
  for (let i = 0; i < 6; i++) await f.connection.provider.request({ method: "evm_mine", params: [] });
  const args = {
    provider: f.provider, holderToken: f.rewardToken.target, deploymentBlock: deployment.blockNumber,
    snapshotBlock: snapshot.number, expectedCodeHash: keccak256(await f.provider.getCode(f.rewardToken.target)),
    expectedChainId: (await f.provider.getNetwork()).chainId, pageSize: 2,
  };
  const result = await readHolderSnapshot(args);
  assert.equal(result.eligibleSupply, "95");
  assert.equal(result.balances.find(row => row.account === f.alice.address).balance, "70");
  assert.equal(result.balances.find(row => row.account === f.stranger.address).balance, "25");
  assert.ok(!result.balances.some(row => row.account === f.bob.address));
  await assert.rejects(() => readHolderSnapshot({ ...args, expectedChainId: 99901 }), /Wrong snapshot chain/);
  await assert.rejects(() => readHolderSnapshot({ ...args, expectedCodeHash: ZeroHash }), /code mismatch/);
  await assert.rejects(() => readHolderSnapshot({ ...args, deploymentBlock: deployment.blockNumber + 1 }), /existed before/);
  const head = await f.provider.getBlockNumber();
  await assert.rejects(() => readHolderSnapshot({ ...args, snapshotBlock: head }), /not finalized/);
});

test("A failed recipient cannot consume its claim or block another holder", async t => {
  const f = await rewardsFixture(t);
  const receiver = await f.deploy("test/fixtures/MockStrategy.sol", "RewardReceiver", [f.rewards.target]);
  const plan = buildHolderRewards({
    ...f.input, balances: [{ account: receiver.target, balance: 1n }, { account: f.bob.address, balance: 1n }],
  });
  await f.publish(plan);
  await f.activate();
  const bad = plan.claims.find(row => row.account === receiver.target);
  await (await receiver.configure(1, bad.amountWei, bad.proof, true)).wait();
  await reverted(() => f.rewards.claim(1, bad.account, bad.amountWei, bad.proof), f.rewards, "PaymentFailed");
  assert.equal(await f.rewards.claimed(1, bad.account), false);
  assert.equal(await f.rewards.totalPaid(), 0n);
  const good = plan.claims.find(row => row.account === f.bob.address);
  await (await f.rewards.claim(1, good.account, good.amountWei, good.proof)).wait();
  await (await receiver.configure(1, bad.amountWei, bad.proof, false)).wait();
  await (await f.rewards.claim(1, bad.account, bad.amountWei, bad.proof)).wait();
  assert.equal(await receiver.attempted(), true);
  assert.equal(await receiver.reentered(), false);
  assert.equal(await f.rewards.totalPaid(), f.fee);
});

test("A root built for another chain cannot authorize a claim here", async t => {
  const f = await rewardsFixture(t);
  const wrong = buildHolderRewards({ ...f.input, chainId: f.input.chainId + 1n });
  await f.publish(wrong);
  await f.activate();
  const c = wrong.claims[0];
  await reverted(() => f.rewards.claim(1, c.account, c.amountWei, c.proof), f.rewards, "InvalidProof");
});

test("Manifest verification binds the actual epoch and rebuilds untrusted proofs", async t => {
  const f = await rewardsFixture(t);
  await f.publish();
  const epoch = await f.rewards.epochs(1);
  const expected = {
    ...f.input, root: epoch.root, manifestHash: epoch.manifestHash, amountWei: epoch.amount,
    snapshotBlock: epoch.snapshotBlock, snapshotHash: epoch.snapshotHash,
  };
  const alteredProofs = { ...f.plan, claims: [{ account: f.stranger.address, proof: [] }] };
  assert.deepEqual(verifyHolderRewards(alteredProofs, expected), f.plan);
  assert.throws(() => verifyHolderRewards(f.plan), /required/);
  assert.throws(() => verifyHolderRewards(f.plan, { ...expected, amountWei: epoch.amount + 1n }), /deployed epoch/);
  assert.throws(() => verifyHolderRewards(f.plan, { ...expected, distributor: f.stranger.address }), /deployed epoch/);
  const altered = structuredClone(f.plan);
  altered.manifest.balances[0].amountWei = "1";
  assert.throws(() => verifyHolderRewards(altered, expected), /integrity/);
});

test("A reorg or unavailable historical state aborts snapshot collection", async t => {
  const f = await fixture(t, { holderRewards: true });
  const receipt = await f.rewardToken.deploymentTransaction().wait();
  await (await f.rewardToken.mint(f.alice.address, 100n)).wait();
  const block = await f.provider.getBlock("latest");
  for (let i = 0; i < 6; i++) await f.connection.provider.request({ method: "evm_mine", params: [] });
  const args = {
    holderToken: f.rewardToken.target, deploymentBlock: receipt.blockNumber,
    snapshotBlock: block.number, expectedCodeHash: keccak256(await f.provider.getCode(f.rewardToken.target)),
    expectedChainId: (await f.provider.getNetwork()).chainId,
  };
  let reads = 0;
  const reorgProvider = new Proxy(f.provider, {
    get(target, key) {
      if (key === "getBlock") return async tag => {
        const result = await target.getBlock(tag);
        return ++reads > 1 ? { ...result, hash: ZeroHash } : result;
      };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  await assert.rejects(() => readHolderSnapshot({ ...args, provider: reorgProvider }), /changed during collection/);
  const noArchive = new Proxy(f.provider, {
    get(target, key) {
      if (key === "getCode") return async () => { throw new Error("Historical state unavailable"); };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  await assert.rejects(() => readHolderSnapshot({ ...args, provider: noArchive }), /Historical state unavailable/);
});
