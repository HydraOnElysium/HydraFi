import assert from "node:assert/strict";
import test from "node:test";
import { AbiCoder, ZeroAddress, getCreateAddress, id } from "ethers";
import {
  buildVaultDeploymentDraft, assertVaultDeploymentDraft, readVaultDeploymentProgress,
} from "../scripts/vault-deployment-plan.mjs";

const address = n => `0x${n.toString(16).padStart(40, "0")}`;
const compiled = {};
for (const [name, constructor] of [
  ["MontraProportionalStrategy", "constructor(address,address,address,(address,address,uint24,int24,address)[])"],
  ["HydraHolderRewards", "constructor(address,address,address,uint256)"],
  ["HydraProportionalVault", "constructor(address,address,address,address,address,uint256)"],
]) compiled[`src/${name}.sol`] = { [name]: { abi: [constructor], evm: { bytecode: { object: "6000" } } } };
const options = {
  compiled, owner: address(100000), operator: address(100001), platform: address(100002),
  holderToken: address(100003), poolManager: address(100004), registry: address(100005),
  poolKeys: [[ZeroAddress, address(100006), 8388608, 200, address(100007)]],
  startingNonce: "7", publicationDelay: 86400, executionLossBps: 300,
};
const build = changes => buildVaultDeploymentDraft({ ...options, ...changes });

test("Three unsigned deployments bind strategy and escrow to the exact future vault", () => {
  const draft = build();
  assert.equal(draft.addresses.vault, getCreateAddress({ from: options.owner, nonce: 9 }));
  for (const [index, step] of draft.steps.entries()) {
    assert.equal(step.transaction.to, null);
    assert.equal(step.transaction.value, "0x0");
    assert.equal(BigInt(step.transaction.nonce), 7n + BigInt(index));
  }
  const escrowArgs = AbiCoder.defaultAbiCoder().decode(
    ["address", "address", "address", "uint256"], `0x${draft.steps[1].transaction.data.slice(6)}`,
  );
  assert.equal(escrowArgs[0], draft.inputs.owner);
  assert.equal(escrowArgs[1], draft.addresses.vault);
  assert.equal(escrowArgs[2], draft.inputs.holderToken);
  assert.equal(escrowArgs[3], 86400n);
  assert.equal(draft.depositsOpen, false);
  assert.equal(draft.requiresOwnerApproval, true);
  assert.equal(draft.broadcast, false);
  assert.equal(assertVaultDeploymentDraft(draft, compiled).id, draft.id);
});

test("Changes to displayed roles, addresses, nonce, bytecode or funding invalidate a saved draft", () => {
  const original = build();
  for (const mutate of [
    p => { p.inputs.platform = address(200000); },
    p => { p.addresses.vault = address(200001); },
    p => { p.steps[0].transaction.nonce = "0x8"; },
    p => { p.steps[1].transaction.data += "00"; },
    p => { p.steps[2].transaction.value = "0x1"; },
    p => { p.requiresOwnerApproval = false; },
  ]) {
    const changed = structuredClone(original);
    mutate(changed);
    assert.throws(() => assertVaultDeploymentDraft(changed, compiled), /changed/);
  }
});

test("Saving a draft with reordered JSON object keys does not invalidate it", () => {
  const reorder = value => Array.isArray(value) ? value.map(reorder) :
    value && typeof value === "object" ? Object.fromEntries(
      Object.entries(value).reverse().map(([key, item]) => [key, reorder(item)]),
    ) : value;
  const draft = build();
  assert.equal(assertVaultDeploymentDraft(reorder(draft), compiled).id, draft.id);
});

test("Unsafe deployment settings and investing customer funds in HYDRA are rejected", () => {
  for (const change of [
    { publicationDelay: 3599 }, { executionLossBps: 301 }, { startingNonce: -1 },
    { poolKeys: [] }, { poolKeys: [options.poolKeys[0], options.poolKeys[0]] },
    { poolKeys: [[ZeroAddress, options.holderToken, 8388608, 200, address(100007)]] },
  ]) assert.throws(() => build(change));
});

test("A changed owner nonce stops deployment instead of rebinding remaining contracts", async () => {
  const provider = {
    getNetwork: async () => ({ chainId: 99901n }),
    getBlock: async () => ({ number: 100, hash: id("head") }),
    getTransactionCount: async () => 8,
  };
  const progress = await readVaultDeploymentProgress({ provider, compiled, draft: build() });
  assert.equal(progress.state, "needs_rebuild");
  assert.equal(progress.nextStep, null);
});
