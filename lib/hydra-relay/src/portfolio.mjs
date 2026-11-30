import { Contract, getAddress, isHexString, keccak256 } from "ethers";

/** Read one block of verified contract state, never illustrative balances. */
export async function readVaultPortfolio({
  provider, vaultAddress, account, abi, expectedCodeHash, expectedChainId = 99901n, expectedAccountingModel,
}) {
  if (!isHexString(expectedCodeHash, 32)) throw new Error("A reviewed deployment fingerprint is required");
  const address = getAddress(vaultAddress);
  const owner = getAddress(account);
  const network = await provider.getNetwork();
  if (network.chainId !== BigInt(expectedChainId)) throw new Error("Wrong network for the configured vault");
  const block = await provider.getBlock("latest");
  if (!block?.hash) throw new Error("The current block is unavailable");
  const code = await provider.getCode(address, block.number);
  if (code === "0x") throw new Error("No vault is deployed at the configured address");
  if (keccak256(code).toLowerCase() !== expectedCodeHash.toLowerCase()) throw new Error("Vault bytecode does not match the reviewed deployment");
  const vault = new Contract(address, abi, provider);
  const tag = { blockTag: block.number };
  const proportional = expectedAccountingModel !== undefined;
  if (proportional && await vault.accountingModel(tag) !== expectedAccountingModel) {
    throw new Error("Vault accounting does not match the approved proportional model");
  }
  const [shares, basis, pendingId, assets, supply, liquid, platformFees, holderFees, depositsOpen] =
    await Promise.all([
      vault.sharesOf(owner, tag), vault.feeBasisHype(owner, tag), vault.pendingRequestOf(owner, tag),
      proportional ? vault.quotePortfolio.staticCall(tag) : vault.totalAssets(tag),
      vault.totalShares(tag), vault.availableLiquidity(tag),
      vault.platformFees(tag), vault.holderFees(tag), vault.depositsOpen(tag),
    ]);
  const [activeGross, activeNet, activeFee] = shares === 0n ? [0n, 0n, 0n] : proportional
    ? await vault.quoteWithdrawal.staticCall(owner, shares, tag)
    : await vault.previewRedeem(shares, basis, tag);
  let pending = null;
  let pendingGross = 0n;
  let pendingNet = 0n;
  let pendingFee = 0n;
  let pendingBasis = 0n;
  let pendingShares = 0n;
  if (pendingId !== 0n) {
    const request = await vault.requests(pendingId, tag);
    if (getAddress(request.account) !== owner || request.state !== 1n) throw new Error("Invalid pending request state");
    [pendingGross, pendingNet, pendingFee] = proportional
      ? await vault.quotePendingWithdrawal.staticCall(pendingId, tag)
      : await vault.previewRedeem(request.shares, request.basisHype, tag);
    pendingBasis = request.basisHype;
    pendingShares = request.shares;
    pending = {
      id: pendingId.toString(), shares: pendingShares.toString(), minHype: request.minHype.toString(),
      currentNetHype: pendingNet.toString(), hasLiquidity: proportional || pendingGross <= liquid, minimumMet: pendingNet >= request.minHype,
    };
  }
  const canonical = await provider.getBlock(block.number);
  if (!canonical || canonical.hash !== block.hash) throw new Error("The portfolio block changed during collection");
  return {
    vault: address, account: owner, chainId: network.chainId.toString(),
    block: { number: block.number, hash: block.hash, timestamp: block.timestamp, finality: "latest" },
    units: { hypeDecimals: 18, shareDecimals: 24 },
    availableShares: shares.toString(), pendingShares: pendingShares.toString(),
    feeBasisHype: (basis + pendingBasis).toString(), currentGrossHype: (activeGross + pendingGross).toString(),
    currentNetHype: (activeNet + pendingNet).toString(), estimatedPerformanceFeeHype: (activeFee + pendingFee).toString(),
    netResultHype: (activeNet + pendingNet - basis - pendingBasis).toString(), pending,
    vaultState: {
      depositsOpen, totalAssetsHype: assets.toString(), totalShares: supply.toString(),
      availableLiquidityHype: liquid.toString(), accruedPlatformFeesHype: platformFees.toString(),
      accruedHolderFundingHype: holderFees.toString(),
    },
  };
}
