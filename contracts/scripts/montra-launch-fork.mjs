import assert from "node:assert/strict";
import { Contract, Interface, id, keccak256, parseEther } from "ethers";
import {
  MONTRA_FACTORY, MONTRA_REGISTRY, MONTRA_HOLDERS, MONTRA_LAUNCH_ABI,
  createMontraLaunchIntent, prepareMontraLaunchConfiguration, simulateMontraLaunchIntent,
} from "./montra-launch-plan.mjs";

/** Called only with the explicitly guarded local VM from montra-fork-check. */
export async function verifyMontraLaunchOnFork({ provider, abis, owner, platform, buyAndBurn, treasury }) {
  if (
    owner.provider !== provider ||
    owner.address.toLowerCase() !== "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266" ||
    (await provider.getNetwork()).chainId !== 99901n
  ) throw new Error("Launch checks require the disposable local fork owner");
  // A public RPC must reject this before any test transaction can be sent.
  await provider.send("evm_snapshot", []);
  const plan = await prepareMontraLaunchConfiguration({
    provider, creator: owner.address, platform: platform.address,
    buyAndBurn: buyAndBurn.address, treasury: treasury.address,
    salt: id("HYDRA_LOCAL_FORK_TEST_ONLY"),
    expectedFactoryCodeHash: keccak256(await provider.getCode(MONTRA_FACTORY)),
    expectedRegistryCodeHash: keccak256(await provider.getCode(MONTRA_REGISTRY)),
  });
  const intent = createMontraLaunchIntent(plan, {
    name: "HYDRA local fork only", symbol: "HYDRATEST",
    metadataURI: "ipfs://local-fork-only-metadata", logo: "ipfs://local-fork-only-image",
    description: "Disposable local VM test, never submitted to Elysium",
    socials: { website: "https://example.com" },
  });
  const params = new Interface(MONTRA_LAUNCH_ABI).decodeFunctionData("launch", intent.data)[0].toObject(true);
  assert.equal(params.firstBuyAmount, 0n);
  const simulation = await simulateMontraLaunchIntent({ provider, plan, intent });
  assert.equal(simulation.simulation.token, plan.predictedToken);
  assert.equal(await provider.getCode(plan.predictedToken), "0x");
  // This purchase is fake local VM HYPE, not part of the no buy launch draft.
  params.firstBuyAmount = parseEther("0.1");
  const value = BigInt(intent.value) + params.firstBuyAmount;
  const factory = new Contract(MONTRA_FACTORY, abis.LaunchFactory, owner);
  const prediction = await factory.launch.staticCall(params, { value, gasLimit: 20_000_000 });
  assert.equal(prediction.token, plan.predictedToken);
  await (await factory.launch(params, { value, gasLimit: 20_000_000 })).wait();
  const token = new Contract(plan.predictedToken, abis.LaunchToken, owner);
  const hook = new Contract(await token.hook(), abis.LaunchHook, owner);
  const pool = await hook.poolConfig(prediction.poolId);
  assert.equal(pool.totalFeePips, 30000n);
  assert.equal(pool.totalFeeMaxPips, 30000n);
  assert.equal(pool.feeLocked, true);
  const splitter = new Contract(await hook.recipientOf(prediction.poolId), abis.FeeSplitter, owner);
  const normalize = address => address.toLowerCase() === MONTRA_HOLDERS.toLowerCase() ? plan.predictedToken : address;
  assert.deepEqual(Array.from(await splitter.recipients()).map(normalize), plan.allocations.map(entry => normalize(entry.address)));
  assert.deepEqual(Array.from(await splitter.shares()), plan.allocations.map(entry => BigInt(entry.bps)));
  await (await splitter.distribute()).wait();
  // Splitting credits the token's slot. Its separate permissionless distribute
  // call pulls that credit into the timed holder reward stream.
  await (await token.distribute()).wait();
  const platformOwed = await splitter.owed(platform.address);
  const burnOwed = await splitter.owed(buyAndBurn.address);
  const treasuryOwed = await splitter.owed(treasury.address);
  assert.ok(platformOwed > 0n && burnOwed > 0n && treasuryOwed > 0n);
  const holderFunded = await token.totalRewardsReceived();
  assert.ok(holderFunded > 0n);
  assert.ok(platformOwed >= burnOwed * 5n && platformOwed - burnOwed * 5n < 5n);
  assert.equal(burnOwed, treasuryOwed);
  assert.ok(holderFunded >= burnOwed * 3n && holderFunded - burnOwed * 3n < 10n);
  await (await splitter.connect(platform).collect(platform.address, platformOwed)).wait();
  assert.equal(await splitter.owed(platform.address), 0n);
  await provider.send("evm_increaseTime", [3601]);
  await provider.send("evm_mine", []);
  assert.ok(await token.earned(owner.address) > 0n);
  await (await token["claimRewards()"]()).wait();
  assert.ok(await token.totalRewardsClaimed() > 0n);
  return {
    tokenAddressPrediction: true, tradingTaxPips: pool.totalFeePips.toString(),
    fixedTax: true, creatorSharesBps: plan.allocations.map(entry => entry.bps),
    holderHypeFundedWei: holderFunded.toString(), holderClaimSucceeded: true,
    publicTransactionsSent: 0,
  };
}
