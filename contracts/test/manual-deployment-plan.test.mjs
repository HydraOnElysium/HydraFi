import assert from "node:assert/strict";
import test from "node:test";
import { AbiCoder, Interface, ZeroAddress, getCreateAddress, id } from "ethers";
import { buildManualVaultDraft, assertManualVaultDraft, readManualVaultProgress } from "../scripts/manual-vault-deployment-plan.mjs";

const address = n => `0x${n.toString(16).padStart(40, "0")}`;
const compiled = {};
for (const [name, constructor] of [
  ["MontraProportionalStrategy", "constructor(address,address,address,(address,address,uint24,int24,address)[])"],
  ["HydraProportionalVault", "constructor(address,address,address,address,address,uint256)"],
]) compiled[`src/${name}.sol`] = { [name]: { abi: [constructor], evm: { bytecode: { object: "6000" } } } };
const options = {
  compiled, owner: address(100000), operator: address(100001), platform: address(100002),
  holderFeeRecipient: address(100003), poolManager: address(100004), registry: address(100005),
  poolKeys: [[ZeroAddress, address(100006), 8388608, 200, address(100007)]],
  startingNonce: "7", executionLossBps: 300,
};
const build = changes => buildManualVaultDraft({ ...options, ...changes });

test("manual vault has two creations, exact fee wallet and no token or escrow dependency", () => {
  const draft = build();
  assert.equal(draft.steps.length, 2);
  assert.equal(draft.addresses.vault, getCreateAddress({ from: options.owner, nonce: 8 }));
  assert.deepEqual(Object.keys(draft.addresses), ["strategy", "vault"]);
  assert.ok(!("holderToken" in draft.inputs));
  assert.ok(!("publicationDelay" in draft.inputs));
  const args = AbiCoder.defaultAbiCoder().decode(
    ["address", "address", "address", "address", "address", "uint256"], `0x${draft.steps[1].transaction.data.slice(6)}`);
  assert.equal(args[2], draft.addresses.strategy);
  assert.equal(args[4], draft.inputs.holderFeeRecipient);
  assert.equal(args[5], 300n);
  for (const [index, step] of draft.steps.entries()) {
    assert.equal(step.transaction.to, null);
    assert.equal(step.transaction.value, "0x0");
    assert.equal(BigInt(step.transaction.nonce), 7n + BigInt(index));
  }
  assert.equal(draft.depositsOpen, false);
  assert.equal(draft.broadcast, false);
});
test("manual draft rejects payout substitution, calldata mutation and dangerous inputs", () => {
  const draft = build();
  const changed = structuredClone(draft);
  changed.inputs.holderFeeRecipient = options.platform;
  assert.throws(() => assertManualVaultDraft(changed, compiled));
  const changedData = structuredClone(draft);
  changedData.steps[1].transaction.data += "00";
  assert.throws(() => assertManualVaultDraft(changedData, compiled));
  assert.throws(() => build({ holderFeeRecipient: ZeroAddress }));
  assert.throws(() => build({ holderFeeRecipient: options.platform }));
  assert.throws(() => build({ executionLossBps: 301 }));
  assert.throws(() => build({ startingNonce: -1 }));
  assert.equal(assertManualVaultDraft(draft, compiled).id, draft.id);
});
const readAbi = new Interface([
  "function owner() view returns(address)", "function operator() view returns(address)",
  "function strategy() view returns(address)", "function platformFeeRecipient() view returns(address)",
  "function holderFeeRecipient() view returns(address)", "function accountingModel() view returns(bytes32)",
  "function vault() view returns(address)", "function depositsOpen() view returns(bool)",
]);
function providerFor(draft, overrides = {}) {
  const hashes = [id("manual strategy"), id("manual vault")];
  const values = {
    owner: draft.inputs.owner, operator: draft.inputs.operator, strategy: draft.addresses.strategy,
    platformFeeRecipient: draft.inputs.platform, holderFeeRecipient: draft.inputs.holderFeeRecipient,
    accountingModel: id("HYDRA_PROPORTIONAL_V1"), vault: draft.addresses.vault, depositsOpen: false,
    ...overrides,
  };
  return { hashes, provider: {
    getNetwork: async () => ({ chainId: 99901n }),
    getBlock: async n => ({ number: n === "latest" ? 100 : n, hash: id(String(n === "latest" ? 100 : n)) }),
    getCode: async () => "0x6000",
    getTransactionCount: async () => 8,
    getTransaction: async hash => {
      const step = draft.steps[hashes.indexOf(hash)];
      return { ...step.transaction, chainId: 99901n, value: 0n, nonce: Number(step.transaction.nonce) };
    },
    getTransactionReceipt: async hash => ({
      status: 1, blockNumber: 90, blockHash: id("90"), contractAddress: draft.steps[hashes.indexOf(hash)].contractAddress,
    }),
    call: async tx => {
      const parsed = readAbi.parseTransaction({ data: tx.data });
      return readAbi.encodeFunctionResult(parsed.name, [values[parsed.name]]);
    },
  } };
}
test("first confirmation unlocks only the second creation", async () => {
  const draft = build();
  const { provider, hashes } = providerFor(draft);
  const state = await readManualVaultProgress({ provider, compiled, draft, transactionHashes: [hashes[0]] });
  assert.equal(state.state, "awaiting_signature");
  assert.equal(state.nextStep.role, "vault");
});
test("both receipts verify the manual recipient and keep financial release separate", async () => {
  const draft = build();
  const { provider, hashes } = providerFor(draft);
  const state = await readManualVaultProgress({ provider, compiled, draft, transactionHashes: hashes });
  assert.equal(state.state, "deployed");
  assert.equal(state.completedSteps, 2);
  assert.equal(state.depositsOpen, false);
  assert.equal(state.financialReady, false);
  assert.equal(state.deploymentBlock, 90);
});
test("wrong deployed payout and wrong signatures cannot pass verification", async () => {
  const draft = build();
  const wrong = providerFor(draft, { holderFeeRecipient: options.owner });
  await assert.rejects(readManualVaultProgress({
    provider: wrong.provider, compiled, draft, transactionHashes: wrong.hashes,
  }), /bindings/);
  const altered = providerFor(draft);
  const original = altered.provider.getTransaction;
  altered.provider.getTransaction = async hash => ({ ...await original(hash), from: options.platform });
  await assert.rejects(readManualVaultProgress({
    provider: altered.provider, compiled, draft, transactionHashes: altered.hashes,
  }), /Unexpected deployment transaction/);
});
test("owner operator handoff preserves verified deployment identity", async () => {
  const draft = build();
  const changed = providerFor(draft, { operator: address(200000) });
  const state = await readManualVaultProgress({
    provider: changed.provider, compiled, draft, transactionHashes: changed.hashes,
  });
  assert.equal(state.state, "deployed");
  assert.equal(state.financialReady, false);
});
