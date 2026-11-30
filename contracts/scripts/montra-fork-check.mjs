import assert from "node:assert/strict";
import { network } from "hardhat";
import { BrowserProvider, Contract, id, keccak256, parseEther } from "ethers";
import config from "../hardhat.config.js";
import { compileContracts } from "./compile.mjs";
import { readVaultPortfolio } from "./portfolio.mjs";
import { buildManualVaultDraft, readManualVaultProgress } from "./manual-vault-deployment-plan.mjs";

// Public RPC is only a state source. All signing and writes use a local EDR VM.
if (
  !process.argv.includes("--read-only-fork") ||
  config.networks.montraFork.type !== "edr-simulated" ||
  config.networks.montraFork.chainId !== 99901
) throw new Error("This check requires an explicitly selected local read only fork");

const registry = "0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7";
const manager = "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1";
const hookAddress = "0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC";
const abisResponse = await fetch("https://montramarkets.xyz/docs/abis.json");
if (!abisResponse.ok) throw new Error("Official Montra interfaces are unavailable");
const { contracts: abis } = await abisResponse.json();
// Match the four approved pools in the signed replacement, not a changing top ten.
const poolIds = [
  "0x8c65891055889aca0ae91d5c6a6a0ed0c6f5608c6e021b925543e84d0402e6cf",
  "0xee608adaff92fff7334dcdabbcfbd0218f617b6a84046f7f48ca6ce2fce385d5",
  "0xc405f5a1878e005804ee20b3b0007860aefb552f58cb54b056ecbb8c39ca6d89",
  "0xf8fd4b7062bba1c01d8d981e982cc80a8598a787280ce0c4ef08fee659a5217a",
];
const compiled = compileContracts();
const connection = await network.create("montraFork");
const provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 });
provider.pollingInterval = 10;
try {
  await connection.provider.request({ method: "evm_snapshot", params: [] });
  assert.equal((await provider.getNetwork()).chainId, 99901n);
  const forkBlock = await provider.getBlock("latest");
  // Execute under this VM's explicit Cancun rules, not an unknown chain's
  // historical hardfork table at the imported block itself.
  await connection.provider.request({ method: "evm_mine", params: [] });
  const [owner, alice, bob, operator, platform, holders] =
    await Promise.all(Array.from({ length: 6 }, (_, i) => provider.getSigner(i)));
  // These are EDR's well known disposable test accounts, never user wallets.
  assert.equal(owner.address.toLowerCase(), "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266");
  const hook = new Contract(hookAddress, abis.LaunchHook, provider);
  const keys = [];
  for (const poolId of poolIds) {
    const state = await hook.poolConfig(poolId);
    const key = await hook.poolKey(poolId);
    assert.ok(
      state.stage === 4n && !state.liquiditySealed && state.liquidityPolicy === "0x0000000000000000000000000000000000000000" &&
      state.totalFeeMaxPips <= 30000n && key.currency0 === "0x0000000000000000000000000000000000000000",
      `Approved pool is no longer eligible: ${poolId}`);
    keys.push(Array.from(key));
  }
  const draft = buildManualVaultDraft({
    compiled, owner: owner.address, operator: operator.address, platform: platform.address,
    holderFeeRecipient: holders.address, poolManager: manager, registry, poolKeys: keys,
    startingNonce: await owner.getNonce("pending"), executionLossBps: 300,
  });
  const cleanFork = await connection.provider.request({ method: "evm_snapshot", params: [] });
  const deploymentHashes = [];
  for (const step of draft.steps) {
    const tx = await owner.sendTransaction(step.transaction);
    const receipt = await tx.wait();
    assert.equal(receipt.contractAddress, step.contractAddress);
    deploymentHashes.push(tx.hash);
  }
  const deployment = await readManualVaultProgress({
    provider, compiled, draft, transactionHashes: deploymentHashes, confirmations: 1,
  });
  assert.equal(deployment.state, "deployed");
  assert.equal(deployment.financialReady, false);
  const strategy = new Contract(draft.addresses.strategy,
    compiled["src/MontraProportionalStrategy.sol"].MontraProportionalStrategy.abi, owner);
  const vault = new Contract(draft.addresses.vault,
    compiled["src/HydraProportionalVault.sol"].HydraProportionalVault.abi, owner);
  assert.equal(await vault.depositsOpen(), false);
  await (await vault.setDepositsOpen(true)).wait();
  await (await vault.connect(alice).deposit(parseEther("100") * 1_000_000n, { value: parseEther("100") })).wait();
  console.log(JSON.stringify({ step: "Local fork funded", publicTransactionsSent: 0, forkBlock: forkBlock.number, forkHash: forkBlock.hash }));
  const investment = await (await vault.connect(operator).invest(parseEther("0.004"), 0, { gasLimit: 20_000_000 })).wait();
  const [idsBefore, unitsBefore] = await strategy.components();
  assert.ok(unitsBefore.some(value => value > 0n));
  console.log(JSON.stringify({ step: "Real pool swaps and LP adds simulated", poolCount: keys.length, components: idsBefore.length }));
  const target = await vault.totalShares() / 100n;
  const cashCost = ((await vault.availableLiquidity() + 1n) * target + await vault.totalShares() + 999999n) / (await vault.totalShares() + 1_000_000n);
  await assert.rejects(vault.connect(bob).deposit.staticCall(target, { value: cashCost, gasLimit: 20_000_000 }),
    error => error.data === strategy.interface.getError("BudgetExceeded").selector);
  const quote = await vault.connect(bob).deposit.staticCall(target, { value: parseEther("2"), gasLimit: 20_000_000 });
  const deposit = await (await vault.connect(bob).deposit(target, { value: parseEther("2"), gasLimit: 20_000_000 })).wait();
  assert.equal(await vault.sharesOf(bob.address), target);
  assert.equal(await vault.feeBasisHype(bob.address), quote[1]);
  const [idsAfter, unitsAfter] = await strategy.components();
  assert.deepEqual(Array.from(idsBefore), Array.from(idsAfter));
  for (let i = 0; i < unitsBefore.length; i++) assert.ok(unitsAfter[i] >= unitsBefore[i]);
  assert.equal(await vault.platformFees(), 0n);
  assert.equal(await vault.holderFees(), 0n);
  // Synthetic gain only inside the local VM, never actual or forecast returns.
  await (await owner.sendTransaction({ to: vault.target, value: parseEther("1") })).wait();
  const net = await vault.connect(bob).redeem.staticCall(target, 0, { gasLimit: 20_000_000 });
  assert.ok(net > 0n);
  const exit = await vault.quoteWithdrawal.staticCall(bob.address, target, { gasLimit: 20_000_000 });
  assert.equal(exit.net, net);
  const portfolio = await readVaultPortfolio({
    provider, vaultAddress: vault.target, account: bob.address, abi: vault.interface,
    expectedCodeHash: keccak256(await provider.getCode(vault.target)),
    expectedAccountingModel: id("HYDRA_PROPORTIONAL_V1"),
  });
  assert.equal(portfolio.availableShares, target.toString());
  assert.equal(portfolio.currentNetHype, net.toString());
  await (await vault.quoteWithdrawal(bob.address, target, { gasLimit: 20_000_000 })).wait();
  assert.deepEqual(Array.from((await strategy.components())[1]), Array.from(unitsAfter));
  await (await vault.connect(bob).requestRedeem(target, net * 99n / 100n)).wait();
  assert.equal((await vault.quotePendingWithdrawal.staticCall(1)).net, net);
  const settlement = await (await vault.connect(owner).claimRedeem(1, { gasLimit: 20_000_000 })).wait();
  assert.equal((await vault.requests(1)).state, 2n);
  assert.equal(await vault.sharesOf(bob.address), 0n);
  assert.equal(await provider.getBalance(strategy.target), 0n);
  const platformFee = await vault.platformFees();
  const holderFee = await vault.holderFees();
  assert.ok(exit.fee > 0n);
  assert.equal(platformFee + holderFee, exit.fee);
  assert.equal(platformFee, exit.fee * 7000n / 10000n);
  const [platformBefore, holderBefore, liquidBefore] = await Promise.all([
    provider.getBalance(platform.address), provider.getBalance(holders.address), vault.availableLiquidity(),
  ]);
  await (await vault.claimFees(false)).wait();
  await (await vault.claimFees(true)).wait();
  assert.equal(await provider.getBalance(platform.address) - platformBefore, platformFee);
  assert.equal(await provider.getBalance(holders.address) - holderBefore, holderFee);
  assert.equal(await vault.availableLiquidity(), liquidBefore);
  assert.equal(await vault.platformFees(), 0n);
  assert.equal(await vault.holderFees(), 0n);
  await connection.provider.request({ method: "evm_revert", params: [cleanFork] });
  const smallDraft = buildManualVaultDraft({
    compiled, owner: owner.address, operator: owner.address, platform: platform.address,
    holderFeeRecipient: holders.address, poolManager: manager, registry, poolKeys: keys,
    startingNonce: await owner.getNonce("pending"), executionLossBps: 300,
  });
  for (const step of smallDraft.steps) await (await owner.sendTransaction(step.transaction)).wait();
  const smallVault = new Contract(smallDraft.addresses.vault,
    compiled["src/HydraProportionalVault.sol"].HydraProportionalVault.abi, owner);
  const smallValue = parseEther("0.001"), smallShares = smallValue * 1_000_000n;
  await (await smallVault.setDepositsOpen(true)).wait();
  await (await smallVault.deposit(smallShares, { value: smallValue })).wait();
  await (await smallVault.invest(parseEther("0.0001"), parseEther("0.000097"), { gasLimit: 10_000_000 })).wait();
  const smallQuote = await smallVault.quoteWithdrawal.staticCall(owner.address, smallShares, { gasLimit: 10_000_000 });
  const smallMinimum = smallQuote.net * 99n / 100n / 100_000_000_000n * 100_000_000_000n;
  assert.ok(smallMinimum > 0n);
  await (await smallVault.redeem(smallShares, smallMinimum, { gasLimit: 10_000_000 })).wait();
  await (await smallVault.setDepositsOpen(false)).wait();
  assert.equal(await smallVault.sharesOf(owner.address), 0n);
  assert.equal(await smallVault.totalShares(), 0n);
  assert.equal(await smallVault.depositsOpen(), false);
  console.log(JSON.stringify({ step: "Exact 0.001 HYPE owner sequence verified locally",
    investmentWei: "100000000000000", minimumInvestmentValueWei: "97000000000000",
    minimumWithdrawalWei: smallMinimum.toString(), publicTransactionsSent: 0 }));
  console.log(JSON.stringify({
    passed: true, network: "local EDR fork", publicTransactionsSent: 0,
    sourceChainId: 99901, poolCount: keys.length, depositSpentWei: quote[1].toString(),
    withdrawalQuoteWei: net.toString(), realContractsDeployed: false,
    gas: { investment: investment.gasUsed.toString(), deposit: deposit.gasUsed.toString(), settlement: settlement.gasUsed.toString() },
    deployment: { verified: true, manualHolderFeeRecipient: holders.address, initialDepositsClosed: true, tokenRequired: false },
    fees: { syntheticGainOnly: true, exactRecipientTransfersVerified: true, split: "70/30", depositPrincipalNotCharged: true },
  }));
} finally {
  provider.destroy();
  await connection.close();
}
