import assert from "node:assert/strict";
import test from "node:test";
import { Interface, Wallet, id } from "ethers";
import {
  MONTRA_FACTORY, MONTRA_HOLDERS, MONTRA_LAUNCH_ABI,
  createMontraLaunchIntent, creatorFeeRecipients, prepareMontraLaunchConfiguration,
} from "../scripts/montra-launch-plan.mjs";

const creator = Wallet.createRandom().address;
const platform = Wallet.createRandom().address;
const buyAndBurn = Wallet.createRandom().address;
const treasury = Wallet.createRandom().address;
const allocations = creatorFeeRecipients({ platform, buyAndBurn, treasury });
const plan = {
  version: 1, chainId: 99901, factory: MONTRA_FACTORY, creator, allocations,
  firstBuyWei: "0", fees: { totalPips: "30000" }, configId: "2",
  salt: id("HYDRA_LOCAL_TEST"), launchFeeWei: "0",
};
const metadata = {
  name: "HYDRA", symbol: "HYDRA", description: "Local test only",
  metadataURI: "ipfs://local-test-metadata", logo: "ipfs://local-test-image",
  socials: { website: "https://example.com" },
};
test("Creator allocations retain separate 50/30/10/10 recipients and the actual holder sentinel", () => {
  assert.equal(allocations.reduce((sum, entry) => sum + entry.bps, 0), 10000);
  assert.equal(allocations.find(entry => entry.role === "holders").address, MONTRA_HOLDERS);
  assert.equal(allocations.find(entry => entry.role === "holders").bps, 3000);
  assert.equal(allocations.find(entry => entry.role === "platform").bps, 5000);
  for (let i = 1; i < allocations.length; i++) assert.ok(BigInt(allocations[i - 1].address) < BigInt(allocations[i].address));
});
test("A native HYPE budget cannot be routed to a burn address or merged with platform revenue", () => {
  assert.throws(() => creatorFeeRecipients({ platform, treasury, buyAndBurn: "0x000000000000000000000000000000000000dEaD" }), /controlled/);
  assert.throws(() => creatorFeeRecipients({ platform, treasury, buyAndBurn: platform }), /distinct/);
});
test("The unsigned launch intent makes no initial buy and preserves the final immutable metadata", () => {
  const intent = createMontraLaunchIntent(plan, metadata);
  const [params] = new Interface(MONTRA_LAUNCH_ABI).decodeFunctionData("launch", intent.data);
  assert.equal(intent.to, MONTRA_FACTORY);
  assert.equal(intent.from, creator);
  assert.equal(intent.broadcast, false);
  assert.equal(params.firstBuyAmount, 0n);
  assert.equal(params.profile.logo, metadata.logo);
  assert.equal(params.metadataURI, metadata.metadataURI);
  assert.deepEqual(Array.from(params.feeShares), allocations.map(entry => BigInt(entry.bps)));
});
test("Missing artwork, altered fees and changed recipient shares block intent creation", () => {
  assert.throws(() => createMontraLaunchIntent(plan, { ...metadata, logo: "" }), /Upload/);
  assert.throws(() => createMontraLaunchIntent({ ...plan, fees: { totalPips: "10000" } }, metadata), /Unsupported/);
  assert.throws(() => createMontraLaunchIntent({ ...plan, allocations: allocations.map(entry => ({ ...entry, bps: 2500 })) }, metadata), /modified/);
});
test("Launch preparation rejects the wrong network before any factory call", async () => {
  await assert.rejects(prepareMontraLaunchConfiguration({
    provider: { getNetwork: async () => ({ chainId: 999n }) },
    creator, platform, buyAndBurn, treasury, salt: plan.salt,
    expectedFactoryCodeHash: id("test"), expectedRegistryCodeHash: id("test"),
  }), /Elysium/);
});
test("Launch preparation fails on changed protocol code instead of silently trusting it", async () => {
  await assert.rejects(prepareMontraLaunchConfiguration({
    provider: {
      getNetwork: async () => ({ chainId: 99901n }), getBlock: async () => ({ number: 1, hash: id("block") }),
      getCode: async () => "0x6000",
    },
    creator, platform, buyAndBurn, treasury, salt: plan.salt,
    expectedFactoryCodeHash: id("different"), expectedRegistryCodeHash: id("different"),
  }), /deployment changed/);
});
