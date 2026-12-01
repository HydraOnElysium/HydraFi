import { Contract, Interface, ZeroAddress, concat, getAddress, getCreateAddress,
  isHexString, keccak256, toQuantity, toUtf8Bytes } from "ethers";
import { isDeepStrictEqual } from "node:util";

const definitions = [
  ["strategy", "src/MontraProportionalStrategy.sol", "MontraProportionalStrategy"],
  ["vault", "src/HydraProportionalVault.sol", "HydraProportionalVault"],
];
function wallet(value) {
  const address = getAddress(value);
  if (BigInt(address) <= 0xffffn) throw new Error("A controlled public address is required");
  return address;
}

/** Two creations, with holder fees sent to a reviewed wallet. No token dependency. */
export function buildManualVaultDraft({ compiled, owner, operator, platform, holderFeeRecipient,
  poolManager, registry, poolKeys, startingNonce, executionLossBps }) {
  const nonce = BigInt(startingNonce);
  if (nonce < 0n || nonce > (1n << 64n) - 3n) throw new Error("Invalid deployment nonce");
  if (!Number.isSafeInteger(executionLossBps) || executionLossBps < 0 || executionLossBps > 300) {
    throw new Error("Execution loss bound must be at most 300 basis points");
  }
  const inputs = { owner: wallet(owner), operator: wallet(operator), platform: wallet(platform),
    holderFeeRecipient: wallet(holderFeeRecipient), poolManager: wallet(poolManager), registry: wallet(registry),
    startingNonce: nonce.toString(), executionLossBps, poolKeys: [] };
  if (inputs.platform === inputs.holderFeeRecipient) throw new Error("Keep holder and platform allocations separate");
  if (!Array.isArray(poolKeys) || !poolKeys.length || poolKeys.length > 8) throw new Error("Review one to eight pools");
  for (const key of poolKeys) {
    if (!Array.isArray(key) || key.length !== 5) throw new Error("Invalid pool key");
    const normalized = [getAddress(key[0]), wallet(key[1]), Number(key[2]), Number(key[3]), wallet(key[4])];
    if (normalized[0] !== ZeroAddress || normalized[2] !== 0x800000 ||
      !Number.isInteger(normalized[3]) || normalized[3] <= 0 || normalized[3] > 32767 ||
      inputs.poolKeys.some(item => item[1] === normalized[1])) throw new Error("Use distinct native HYPE pools");
    inputs.poolKeys.push(normalized);
  }
  const addresses = Object.fromEntries(definitions.map(([role], index) =>
    [role, getCreateAddress({ from: inputs.owner, nonce: nonce + BigInt(index) })]));
  if (Object.values(addresses).some(address => [inputs.owner, inputs.operator, inputs.platform,
    inputs.holderFeeRecipient].includes(address))) throw new Error("Payout wallet conflicts with a deployment");
  const args = [
    [addresses.vault, inputs.poolManager, inputs.registry, inputs.poolKeys],
    [inputs.owner, inputs.operator, addresses.strategy, inputs.platform, inputs.holderFeeRecipient, inputs.executionLossBps],
  ];
  const steps = definitions.map(([role, file, name], index) => {
    const artifact = compiled?.[file]?.[name];
    const raw = artifact?.evm?.bytecode?.object;
    const code = typeof raw === "string" ? (raw.startsWith("0x") ? raw : `0x${raw}`) : "";
    if (!isHexString(code) || code === "0x") throw new Error(`Missing compiled ${name}`);
    const data = concat([code, new Interface(artifact.abi).encodeDeploy(args[index])]);
    return { role, contractAddress: addresses[role], calldataHash: keccak256(data),
      transaction: { from: inputs.owner, to: null, chainId: toQuantity(99901), nonce: toQuantity(nonce + BigInt(index)), value: "0x0", data } };
  });
  const id = keccak256(toUtf8Bytes(JSON.stringify({ chainId: 99901, inputs,
    steps: steps.map(({ role, contractAddress, calldataHash, transaction }) =>
      ({ role, contractAddress, calldataHash, nonce: transaction.nonce })) })));
  return { version: 2, mode: "manual", chainId: 99901, id, inputs, addresses, steps,
    depositsOpen: false, requiresOwnerApproval: true, broadcast: false };
}
export function assertManualVaultDraft(draft, compiled) {
  const canonical = buildManualVaultDraft({ ...draft.inputs, compiled });
  if (!isDeepStrictEqual(draft, canonical)) throw new Error("Manual vault draft changed");
  return canonical;
}
export async function readManualVaultProgress({ provider, compiled, draft, transactionHashes = [], confirmations = 6 }) {
  const plan = assertManualVaultDraft(draft, compiled);
  if ((await provider.getNetwork()).chainId !== 99901n) throw new Error("Wrong Elysium chain");
  if (!Number.isInteger(confirmations) || confirmations < 1 || !Array.isArray(transactionHashes) ||
    transactionHashes.length > 2 || transactionHashes.some(hash => !isHexString(hash, 32)) ||
    new Set(transactionHashes).size !== transactionHashes.length) throw new Error("Invalid deployment receipts");
  const head = await provider.getBlock("latest");
  if (!head?.hash) throw new Error("Canonical block is unavailable");
  const codeHashes = {};
  for (let index = 0; index < transactionHashes.length; index++) {
    const step = plan.steps[index];
    const [tx, receipt] = await Promise.all([provider.getTransaction(transactionHashes[index]),
      provider.getTransactionReceipt(transactionHashes[index])]);
    if (tx && (getAddress(tx.from) !== plan.inputs.owner || tx.to !== null || tx.chainId !== 99901n ||
      BigInt(tx.nonce) !== BigInt(step.transaction.nonce) || tx.value !== 0n ||
      tx.data.toLowerCase() !== step.transaction.data.toLowerCase())) throw new Error("Unexpected deployment transaction");
    if (!tx || !receipt || receipt.blockNumber > head.number || head.number - receipt.blockNumber + 1 < confirmations) {
      return { state: "awaiting_confirmation", completedSteps: index, nextStep: null };
    }
    if (receipt.status !== 1) return { state: "needs_rebuild", completedSteps: index, nextStep: null, reason: "Deployment reverted" };
    if (!receipt.contractAddress || getAddress(receipt.contractAddress) !== step.contractAddress ||
      (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash) throw new Error("Receipt identity changed");
    const code = await provider.getCode(step.contractAddress, head.number);
    if (code === "0x") throw new Error("Deployment has no runtime code");
    codeHashes[step.role] = keccak256(code);
  }
  const next = plan.steps[transactionHashes.length];
  if (next) {
    if (BigInt(await provider.getTransactionCount(plan.inputs.owner, "pending")) !== BigInt(next.transaction.nonce)) {
      return { state: "needs_rebuild", completedSteps: transactionHashes.length, nextStep: null, reason: "Owner nonce changed" };
    }
    if ((await provider.getBlock(head.number))?.hash !== head.hash) throw new Error("Deployment state changed");
    return { state: "awaiting_signature", completedSteps: transactionHashes.length, nextStep: next, codeHashes };
  }
  const vault = new Contract(plan.addresses.vault, [
    "function owner() view returns(address)", "function operator() view returns(address)",
    "function strategy() view returns(address)", "function platformFeeRecipient() view returns(address)",
    "function holderFeeRecipient() view returns(address)", "function depositsOpen() view returns(bool)",
    "function accountingModel() pure returns(bytes32)",
  ], provider);
  const strategy = new Contract(plan.addresses.strategy, ["function vault() view returns(address)"], provider);
  const tag = { blockTag: head.number };
  const actual = await Promise.all([vault.owner(tag), vault.operator(tag), vault.strategy(tag),
    vault.platformFeeRecipient(tag), vault.holderFeeRecipient(tag), vault.accountingModel(tag), strategy.vault(tag)]);
  const expected = [plan.inputs.owner, plan.inputs.operator, plan.addresses.strategy, plan.inputs.platform,
    plan.inputs.holderFeeRecipient, keccak256(toUtf8Bytes("HYDRA_PROPORTIONAL_V1")), plan.addresses.vault];
  // The operator is intentionally owner mutable. Its current authority is
  // checked by management readiness, not mistaken for a new deployment.
  if (actual.some((value, index) => index !== 1 && value !== expected[index]) ||
    getAddress(actual[1]) === ZeroAddress) throw new Error("Deployed payout or strategy bindings do not match");
  const depositsOpen = await vault.depositsOpen(tag);
  const receipt = await provider.getTransactionReceipt(transactionHashes[1]);
  if ((await provider.getBlock(head.number))?.hash !== head.hash) throw new Error("Deployment state changed");
  return { state: "deployed", completedSteps: 2, nextStep: null, codeHashes,
    deploymentBlock: receipt.blockNumber, block: { number: head.number, hash: head.hash }, depositsOpen, financialReady: false };
}
