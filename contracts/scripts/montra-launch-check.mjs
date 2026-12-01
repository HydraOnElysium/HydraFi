import { network } from "hardhat";
import { BrowserProvider } from "ethers";
import config from "../hardhat.config.js";
import { verifyMontraLaunchOnFork } from "./montra-launch-fork.mjs";

if (
  !process.argv.includes("--read-only-fork") ||
  config.networks.montraFork.type !== "edr-simulated" ||
  config.networks.montraFork.chainId !== 99901
) throw new Error("Only an explicit local read only fork is allowed");
const connection = await network.create("montraFork");
const provider = new BrowserProvider(connection.provider, undefined, { cacheTimeout: -1 });
provider.pollingInterval = 10;
try {
  await provider.send("evm_snapshot", []);
  await provider.send("evm_mine", []);
  const response = await fetch("https://montramarkets.xyz/docs/abis.json");
  if (!response.ok) throw new Error("Official Montra ABI unavailable");
  const { contracts: abis } = await response.json();
  const result = await verifyMontraLaunchOnFork({
    provider, abis, owner: await provider.getSigner(0), platform: await provider.getSigner(4),
    buyAndBurn: await provider.getSigner(6), treasury: await provider.getSigner(7),
  });
  console.log(JSON.stringify({ passed: true, network: "local EDR fork", ...result }));
} finally {
  provider.destroy();
  await connection.close();
}
