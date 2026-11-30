import {
  Contract, Interface, ZeroAddress, concat, getAddress, getCreateAddress,
  isHexString, keccak256, toQuantity, toUtf8Bytes,
} from "ethers";
import { isDeepStrictEqual } from "node:util";

const definitions = [
  ["strategy", "src/MontraProportionalStrategy.sol", "MontraProportionalStrategy"],
  ["holderRewards", "src/HydraHolderRewards.sol", "HydraHolderRewards"],
  ["vault", "src/HydraProportionalVault.sol", "HydraProportionalVault"],
];

function wallet(value) {
  const address = getAddress(value);
  if (BigInt(address) <= 0xffffn) throw new Error("A controlled public address is required");
  return address;
}

/** A deterministic unsigned draft, not permission to deploy or open deposits.
 * All three contracts are bound to the same exact deployment nonce sequence.
 */
export function buildVaultDeploymentDraft({ compiled, owner, operator, platform, holderToken,
  poolManager, registry, poolKeys, startingNonce, publicationDelay, executionLossBps }) {
  const nonce = BigInt(startingNonce);
  if (nonce < 0n || nonce > (1n << 64n) - 4n) throw new Error("Invalid deployment nonce");
  if (!Number.isSafeInteger(publicationDelay) || publicationDelay < 3600 || publicationDelay > 604800) {
    throw new Error("Holder publication delay must be between one hour and seven days");
  }
  if (!Number.isSafeInteger(executionLossBps) || executionLossBps < 0 || executionLossBps > 300) {
    throw new Error("Execution loss bound must be between zero and 300 basis points");
  }
  const inputs = {
    owner: wallet(owner), operator: wallet(operator), platform: wallet(platform),
    holderToken: wallet(holderToken), poolManager: wallet(poolManager), registry: wallet(registry),
    startingNonce: nonce.toString(), publicationDelay, executionLossBps,
    poolKeys: [],
  };
  if ([inputs.owner, inputs.operator, inputs.platform].includes(inputs.holderToken)) {
    throw new Error("The holder token cannot be a role wallet");
  }
  if (!Array.isArray(poolKeys) || !poolKeys.length || poolKeys.length > 8) throw new Error("Review one to eight pool keys");
  for (const key of poolKeys) {
    if (!Array.isArray(key) || key.length !== 5) throw new Error("Invalid pool key");
    const normalized = [getAddress(key[0]), wallet(key[1]), Number(key[2]), Number(key[3]), wallet(key[4])];
    if (
      normalized[0] !== ZeroAddress || normalized[1] === inputs.holderToken ||
      !Number.isInteger(normalized[2]) || normalized[2] < 0 || normalized[2] > 0xffffff ||
      !Number.isInteger(normalized[3]) || normalized[3] <= 0 || normalized[3] > 32767 ||
      inputs.poolKeys.some(existing => existing[1] === normalized[1])
    ) throw new Error("Use distinct native HYPE pools without the HYDRA token");
    inputs.poolKeys.push(normalized);
  }
  const addresses = Object.fromEntries(definitions.map(([role], index) =>
    [role, getCreateAddress({ from: inputs.owner, nonce: nonce + BigInt(index) })]));
  if (Object.values(addresses).includes(inputs.holderToken)) throw new Error("Holder token conflicts with the deployment");
  const args = [
    [addresses.vault, inputs.poolManager, inputs.registry, inputs.poolKeys],
    [inputs.owner, addresses.vault, inputs.holderToken, inputs.publicationDelay],
    [inputs.owner, inputs.operator, addresses.strategy, inputs.platform, addresses.holderRewards, inputs.executionLossBps],
  ];
  const steps = definitions.map(([role, file, name], index) => {
    const artifact = compiled?.[file]?.[name];
    const rawCode = artifact?.evm?.bytecode?.object;
    const bytecode = typeof rawCode === "string" ? (rawCode.startsWith("0x") ? rawCode : `0x${rawCode}`) : null;
    if (!bytecode || bytecode === "0x" || !isHexString(bytecode)) throw new Error(`Missing compiled ${name} bytecode`);
    const data = concat([bytecode, new Interface(artifact.abi).encodeDeploy(args[index])]);
    return {
      role, contractAddress: addresses[role], calldataHash: keccak256(data),
      transaction: { from: inputs.owner, to: null, chainId: toQuantity(99901),
        nonce: toQuantity(nonce + BigInt(index)), value: "0x0", data },
    };
  });
  const id = keccak256(toUtf8Bytes(JSON.stringify({
    chainId: 99901, inputs, steps: steps.map(({ role, contractAddress, calldataHash, transaction }) =>
      ({ role, contractAddress, calldataHash, nonce: transaction.nonce })),
  })));
  return { version: 1, chainId: 99901, id, inputs, addresses, steps,
    depositsOpen: false, requiresOwnerApproval: true, broadcast: false };
}

/** Validate saved data against this build, rather than trusting editable summaries. */
export function assertVaultDeploymentDraft(draft, compiled) {
  const canonical = buildVaultDeploymentDraft({ ...draft.inputs, compiled });
  if (!isDeepStrictEqual(draft, canonical)) throw new Error("Deployment draft changed; rebuild and review it");
  return canonical;
}

/** Read only. Receipt, transaction identity and canonical state are all required.
 * A consumed or failed nonce requires a new complete plan, never a skipped step.
 */
export async function readVaultDeploymentProgress({ provider, compiled, draft, transactionHashes = [], confirmations = 6 }) {
  const plan = assertVaultDeploymentDraft(draft, compiled);
  if ((await provider.getNetwork()).chainId !== 99901n) throw new Error("Expected Elysium chain 99901");
  if (!Number.isInteger(confirmations) || confirmations < 1) throw new Error("Invalid confirmation count");
  if (!Array.isArray(transactionHashes) || transactionHashes.length > 3 ||
    transactionHashes.some(hash => !isHexString(hash, 32)) ||
    new Set(transactionHashes).size !== transactionHashes.length) throw new Error("Invalid ordered deployment receipts");
  const head = await provider.getBlock("latest");
  if (!head?.hash) throw new Error("Canonical deployment state unavailable");
  const codeHashes = {};
  for (let index = 0; index < transactionHashes.length; index++) {
    const step = plan.steps[index];
    const [tx, receipt] = await Promise.all([
      provider.getTransaction(transactionHashes[index]), provider.getTransactionReceipt(transactionHashes[index]),
    ]);
    if (tx && (
      getAddress(tx.from) !== plan.inputs.owner || tx.to !== null || tx.chainId !== 99901n ||
      BigInt(tx.nonce) !== BigInt(step.transaction.nonce) || tx.value !== 0n ||
      tx.data.toLowerCase() !== step.transaction.data.toLowerCase()
    )) throw new Error("Deployment transaction does not match the approved step");
    if (!tx || !receipt || receipt.blockNumber > head.number ||
      head.number - receipt.blockNumber + 1 < confirmations) {
      return { state: "awaiting_confirmation", completedSteps: index, nextStep: null };
    }
    if (receipt.status !== 1) return { state: "needs_rebuild", completedSteps: index, nextStep: null, reason: "Deployment reverted" };
    if (getAddress(receipt.contractAddress) !== step.contractAddress ||
      (await provider.getBlock(receipt.blockNumber))?.hash !== receipt.blockHash) {
      throw new Error("Deployment receipt identity or canonical block changed");
    }
    const code = await provider.getCode(step.contractAddress, head.number);
    if (code === "0x") throw new Error("Confirmed deployment has no runtime code");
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
  const rewards = new Contract(plan.addresses.holderRewards, [
    "function owner() view returns(address)", "function vault() view returns(address)",
    "function holderToken() view returns(address)", "function publicationDelay() view returns(uint256)",
  ], provider);
  const tag = { blockTag: head.number };
  const actual = await Promise.all([
    vault.owner(tag), vault.operator(tag), vault.strategy(tag), vault.platformFeeRecipient(tag),
    vault.holderFeeRecipient(tag), vault.depositsOpen(tag), vault.accountingModel(tag),
    rewards.owner(tag), rewards.vault(tag), rewards.holderToken(tag), rewards.publicationDelay(tag),
  ]);
  const expected = [
    plan.inputs.owner, plan.inputs.operator, plan.addresses.strategy, plan.inputs.platform,
    plan.addresses.holderRewards, false, keccak256(toUtf8Bytes("HYDRA_PROPORTIONAL_V1")),
    plan.inputs.owner, plan.addresses.vault, plan.inputs.holderToken, BigInt(plan.inputs.publicationDelay),
  ];
  if (actual.some((value, index) => value !== expected[index])) throw new Error("Deployed vault or escrow bindings do not match the reviewed plan");
  if ((await provider.getBlock(head.number))?.hash !== head.hash) throw new Error("Deployment state changed");
  return { state: "deployed", completedSteps: 3, nextStep: null, codeHashes, block: { number: head.number, hash: head.hash },
    financialReady: false, depositsOpen: false };
}
