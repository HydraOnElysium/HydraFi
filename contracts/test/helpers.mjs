import assert from "node:assert/strict";
import { network } from "hardhat";
import { BrowserProvider, ContractFactory, getCreateAddress, parseEther } from "ethers";
import { compileContracts } from "../scripts/compile.mjs";

const compiled = compileContracts();
export const hype = parseEther;

export async function fixture(t, { open = true, holderRewards = false, proportional = false } = {}) {
  const connection = await network.create("local");
  const provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 });
  provider.pollingInterval = 10;
  t.after(async () => { provider.destroy(); await connection.close(); });
  const [owner, alice, bob, operator, platform, holders, stranger] =
    await Promise.all(Array.from({ length: 7 }, (_, i) => provider.getSigner(i)));

  async function deploy(file, name, args = []) {
    const artifact = compiled[file][name];
    const contract = await new ContractFactory(artifact.abi, artifact.evm.bytecode.object, owner).deploy(...args);
    await contract.waitForDeployment();
    return contract;
  }
  const rewardToken = holderRewards ? await deploy("test/fixtures/MockStrategy.sol", "MockHolderToken") : null;
  const nonce = await owner.getNonce("pending");
  const expectedVault = getCreateAddress({ from: await owner.getAddress(), nonce: nonce + (holderRewards ? 2 : 1) });
  const strategy = proportional
    ? await deploy("test/fixtures/MockProportionalStrategy.sol", "MockProportionalStrategy", [expectedVault])
    : await deploy("test/fixtures/MockStrategy.sol", "MockStrategy", [expectedVault]);
  const rewards = holderRewards ? await deploy("src/HydraHolderRewards.sol", "HydraHolderRewards", [
    await owner.getAddress(), expectedVault, await rewardToken.getAddress(), 3600,
  ]) : null;
  const args = [
    await owner.getAddress(), await operator.getAddress(), await strategy.getAddress(),
    await platform.getAddress(), rewards ? await rewards.getAddress() : await holders.getAddress(),
    ...(proportional ? [200] : [300, 200]),
  ];
  const vault = proportional
    ? await deploy("src/HydraProportionalVault.sol", "HydraProportionalVault", args)
    : await deploy("src/HydraVault.sol", "HydraVault", args);
  assert.equal(await vault.getAddress(), expectedVault);
  if (open) await (await vault.setDepositsOpen(true)).wait();
  const deposit = async (signer, amount, minimum = 0n) =>
    (await vault.connect(signer).deposit(proportional && minimum === 0n ? amount * 1_000_000n : minimum, { value: amount })).wait();
  const donate = async amount => (await owner.sendTransaction({ to: expectedVault, value: amount })).wait();
  return { connection, provider, owner, alice, bob, operator, platform, holders, stranger, strategy, vault, deploy, deposit, donate, rewards, rewardToken };
}

export async function reverted(action, contract, expected) {
  await assert.rejects(action, error => {
    const possibilities = [error.data, error.info?.error?.data?.data, error.info?.error?.data];
    for (const data of possibilities) {
      if (typeof data !== "string" || !data.startsWith("0x")) continue;
      try {
        if (contract.interface.parseError(data)?.name === expected) return true;
      } catch {}
    }
    throw error;
  });
}

export function near(actual, expected, tolerance = 3n) {
  assert.ok(actual >= expected - tolerance && actual <= expected + tolerance, `${actual} differs from ${expected}`);
}
