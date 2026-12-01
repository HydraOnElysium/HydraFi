import {
  AbiCoder, Contract, Interface, ZeroAddress, ZeroHash, getAddress,
  isHexString, keccak256, toQuantity,
} from "ethers";
import { isDeepStrictEqual } from "node:util";

export const MONTRA_FACTORY = getAddress("0x38d3ef3a06d18fa3286fb5deafe611be725fcd15");
export const MONTRA_REGISTRY = getAddress("0xf1e2fa75422f889e565f3142bdbf60b28dce2aa7");
export const MONTRA_HOLDERS = "0x0000000000000000000000000000000000000001";
const configTuple = "(uint256 moduleSetId,address quote,uint256 baseSupply,int24 tickSpacing,int24 startTick,uint24 graduationTicks,uint24 lpLineTicks,uint24 totalFeePips,uint24 totalFeeMinPips,uint24 protocolFeePips,uint24 lpFeePips,uint24 earlyBuyFeeStartPips,uint32 earlyBuyFeeWindow,address liquidityPolicy,bool liquiditySealed,uint32 streamDuration,uint16 pushBountyBps,uint128 pushFloor,bool enabled,bool exists)";
const profileTuple = "(string logo,string description,(string telegram,string twitter,string discord,string website,string extra) socials)";
const paramsTuple = `(string name,string symbol,string metadataURI,${profileTuple} profile,uint256 configId,uint256 supply,bytes32 salt,address[] feeRecipients,uint16[] feeShares,uint256 firstBuyAmount,uint256 firstBuyMinOut,(uint256 deadline,uint8 v,bytes32 r,bytes32 s) permit)`;
export const MONTRA_LAUNCH_ABI = [
  "function launchEnabled() view returns(bool)",
  "function launchFee() view returns(uint256)",
  `function getConfig(uint256 id) view returns(${configTuple} cfg)`,
  "function predictTokenAddress(address sender,bytes32 salt,uint256 configId) view returns(address)",
  `function launch(${paramsTuple} p) payable returns(address token,bytes32 poolId)`,
];
const launchInterface = new Interface(MONTRA_LAUNCH_ABI);
const coder = AbiCoder.defaultAbiCoder();

/** Fixed creator revenue shares, never percentages of the full trading tax. */
export function creatorFeeRecipients({ platform, buyAndBurn, treasury }) {
  const entries = [
    { role: "platform", address: getAddress(platform), bps: 5000 },
    { role: "holders", address: MONTRA_HOLDERS, bps: 3000 },
    { role: "buyAndBurnFunding", address: getAddress(buyAndBurn), bps: 1000 },
    { role: "treasury", address: getAddress(treasury), bps: 1000 },
  ];
  for (const entry of entries) {
    if (entry.role !== "holders" && BigInt(entry.address) <= 0xffffn) {
      throw new Error("HYPE allocations require controlled receiving wallets, not zero, burn or system addresses");
    }
  }
  if (new Set(entries.map(entry => entry.address.toLowerCase())).size !== entries.length) {
    throw new Error("Use distinct recipients so the four allocations remain separately verifiable");
  }
  entries.sort((a, b) => BigInt(a.address) < BigInt(b.address) ? -1 : 1);
  return entries;
}

/** Read only. Can calculate the token address without launching or funding it. */
export async function prepareMontraLaunchConfiguration({
  provider, creator, platform, buyAndBurn, treasury, salt, configId = 2n,
  expectedFactoryCodeHash, expectedRegistryCodeHash,
}) {
  if (!isHexString(salt, 32) || salt === ZeroHash) throw new Error("An explicit nonzero public launch salt is required");
  if (!isHexString(expectedFactoryCodeHash, 32) || !isHexString(expectedRegistryCodeHash, 32)) {
    throw new Error("Reviewed Montra deployment fingerprints are required");
  }
  const account = getAddress(creator);
  const allocations = creatorFeeRecipients({ platform, buyAndBurn, treasury });
  if ((await provider.getNetwork()).chainId !== 99901n) throw new Error("Expected Elysium chain 99901");
  const block = await provider.getBlock("latest");
  if (!block?.hash) throw new Error("A canonical configuration block is required");
  const tag = { blockTag: block.number };
  const [factoryCode, registryCode] = await Promise.all([
    provider.getCode(MONTRA_FACTORY, block.number), provider.getCode(MONTRA_REGISTRY, block.number),
  ]);
  if (
    factoryCode === "0x" || registryCode === "0x" ||
    keccak256(factoryCode).toLowerCase() !== expectedFactoryCodeHash.toLowerCase() ||
    keccak256(registryCode).toLowerCase() !== expectedRegistryCodeHash.toLowerCase()
  ) throw new Error("Montra deployment changed; review it before preparing a launch");
  const registry = new Contract(MONTRA_REGISTRY, [
    "function FACTORY() view returns(bytes32)", "function get(bytes32) view returns(address)",
  ], provider);
  if (getAddress(await registry.get(await registry.FACTORY(tag), tag)) !== MONTRA_FACTORY) {
    throw new Error("Registry does not identify the reviewed launch factory");
  }
  const factory = new Contract(MONTRA_FACTORY, MONTRA_LAUNCH_ABI, provider);
  const [enabled, launchFee, config, token] = await Promise.all([
    factory.launchEnabled(tag), factory.launchFee(tag), factory.getConfig(configId, tag),
    factory.predictTokenAddress(account, salt, configId, tag),
  ]);
  if (
    !enabled || !config.exists || !config.enabled || config.quote !== ZeroAddress ||
    config.totalFeePips !== 30000n || config.earlyBuyFeeStartPips !== 0n ||
    config.earlyBuyFeeWindow !== 0n || config.liquiditySealed ||
    config.liquidityPolicy !== ZeroAddress || config.lpFeePips !== 5000n ||
    config.protocolFeePips !== 4000n || config.tickSpacing !== 200n ||
    config.baseSupply !== 10n ** 27n
  ) throw new Error("Selected configuration is not the reviewed native HYPE 3% tier without an early buy premium");
  if (await provider.getCode(token, block.number) !== "0x" || await provider.getTransactionCount(token, block.number) !== 0) {
    throw new Error("The predicted token address is already used; do not silently change the launch salt");
  }
  if ((await provider.getBlock(block.number))?.hash !== block.hash) throw new Error("Configuration block changed during collection");
  return {
    version: 1, chainId: 99901, creator: account, factory: MONTRA_FACTORY,
    factoryCodeHash: keccak256(factoryCode), registryCodeHash: keccak256(registryCode),
    block: { number: block.number, hash: block.hash },
    configId: BigInt(configId).toString(), configHash: keccak256(coder.encode([configTuple], [config])),
    salt, predictedToken: getAddress(token), allocations, launchFeeWei: launchFee.toString(),
    supplyFromConfiguration: config.baseSupply.toString(),
    fees: { totalPips: "30000", protocolPips: config.protocolFeePips.toString(), lpPips: config.lpFeePips.toString(), earlyBuyPremiumPips: "0" },
    firstBuyWei: "0", requiresOwnerApproval: true, broadcast: false,
  };
}

/** Encode final asset URIs. Syntax checks are not proof of asset availability.
 * Fresh chain simulation and explicit owner review are still required.
 */
export function createMontraLaunchIntent(plan, { name, symbol, metadataURI, logo, description, socials }) {
  if (
    plan.version !== 1 || plan.chainId !== 99901 || plan.factory !== MONTRA_FACTORY ||
    plan.firstBuyWei !== "0" || plan.fees.totalPips !== "30000"
  ) throw new Error("Unsupported launch configuration");
  for (const [value, limit] of [[name, 64], [symbol, 16], [description, 1000]]) {
    if (typeof value !== "string" || !value.trim() || value.length > limit) throw new Error("Complete the final token name, symbol and description");
  }
  for (const uri of [metadataURI, logo]) {
    if (typeof uri !== "string" || uri.length > 2048 || !/^(https:\/\/|ipfs:\/\/)\S+$/.test(uri)) {
      throw new Error("Upload the final token image and metadata before encoding its immutable launch details");
    }
  }
  const links = Object.fromEntries(["telegram", "twitter", "discord", "website", "extra"].map(key => {
    const value = socials?.[key] ?? "";
    if (typeof value !== "string" || value.length > 512 || value && !/^https:\/\/\S+$/.test(value)) throw new Error("Invalid public token link");
    return [key, value];
  }));
  const settings = Object.fromEntries(plan.allocations.map(entry => [entry.role, entry.address]));
  const allocations = creatorFeeRecipients({ platform: settings.platform, buyAndBurn: settings.buyAndBurnFunding, treasury: settings.treasury });
  if (!isDeepStrictEqual(allocations, plan.allocations)) throw new Error("Creator fee allocations were modified");
  const params = {
    name, symbol, metadataURI, profile: { logo, description, socials: links },
    configId: BigInt(plan.configId), supply: 0n, salt: plan.salt,
    feeRecipients: allocations.map(entry => entry.address), feeShares: allocations.map(entry => entry.bps),
    firstBuyAmount: 0n, firstBuyMinOut: 0n, permit: { deadline: 0n, v: 0, r: ZeroHash, s: ZeroHash },
  };
  return {
    from: getAddress(plan.creator), to: MONTRA_FACTORY, chainId: 99901,
    data: launchInterface.encodeFunctionData("launch", [params]), value: toQuantity(BigInt(plan.launchFeeWei)),
    requiresOwnerApproval: true, broadcast: false,
  };
}

/** Rebuild reviewed state and simulate the exact unsigned transaction.
 * This provides no signing authority and never broadcasts it.
 */
export async function simulateMontraLaunchIntent({ provider, plan, intent }) {
  const roles = Object.fromEntries(plan.allocations.map(entry => [entry.role, entry.address]));
  const fresh = await prepareMontraLaunchConfiguration({
    provider, creator: plan.creator, platform: roles.platform,
    buyAndBurn: roles.buyAndBurnFunding, treasury: roles.treasury,
    salt: plan.salt, configId: BigInt(plan.configId),
    expectedFactoryCodeHash: plan.factoryCodeHash, expectedRegistryCodeHash: plan.registryCodeHash,
  });
  for (const key of ["configHash", "predictedToken", "launchFeeWei", "supplyFromConfiguration"]) {
    if (fresh[key] !== plan[key]) throw new Error("Launch configuration changed; rebuild it before requesting wallet approval");
  }
  const decoded = launchInterface.decodeFunctionData("launch", intent.data)[0];
  const canonical = createMontraLaunchIntent(fresh, {
    name: decoded.name, symbol: decoded.symbol, metadataURI: decoded.metadataURI,
    logo: decoded.profile.logo, description: decoded.profile.description, socials: decoded.profile.socials,
  });
  if (
    intent.chainId !== canonical.chainId || getAddress(intent.from) !== canonical.from ||
    getAddress(intent.to) !== canonical.to || BigInt(intent.value) !== BigInt(canonical.value) ||
    intent.data.toLowerCase() !== canonical.data.toLowerCase()
  ) throw new Error("Unsigned launch transaction does not match its reviewed configuration");
  const result = await provider.call({
    from: canonical.from, to: canonical.to, data: canonical.data, value: BigInt(canonical.value),
    gasLimit: 10_000_000n, blockTag: fresh.block.number,
  });
  const [token, poolId] = launchInterface.decodeFunctionResult("launch", result);
  if (getAddress(token) !== fresh.predictedToken) throw new Error("Factory simulation produced an unexpected token address");
  if ((await provider.getBlock(fresh.block.number))?.hash !== fresh.block.hash) throw new Error("Simulation block changed");
  return {
    ...canonical, simulation: { block: fresh.block, token: getAddress(token), poolId },
    assetAvailabilityVerified: false, requiresOwnerApproval: true, broadcast: false,
  };
}
