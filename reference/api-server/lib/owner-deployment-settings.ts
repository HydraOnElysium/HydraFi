import { Contract, getAddress, id, keccak256, type JsonRpcProvider } from "ethers";
import { RelayError } from "@workspace/hydra-relay";

export const protocol = {
  factory: getAddress("0x38d3ef3a06d18fa3286fb5deafe611be725fcd15"),
  registry: getAddress("0xf1e2fa75422f889e565f3142bdbf60b28dce2aa7"),
  manager: getAddress("0xe2e105d3f7209a9da11f83ccf3e7398a753823f1"),
  hook: getAddress("0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec"),
};
export const launchSalt = id("HYDRA_ON_ELYSIUM_LAUNCH_V1");
export const configId = 2;
// Confirmed by the user for manual distribution of the holder performance fee share.
export const manualHolderFeeRecipient = getAddress("0x00439157ca8a6948ab5cca4512c9591a1109bc91");
export const approvedPools = [
  { symbol: "ATH", poolId: "0x8c65891055889aca0ae91d5c6a6a0ed0c6f5608c6e021b925543e84d0402e6cf", token: getAddress("0x0bac12a9e7ff67ab697b14c546a54e2f8624272b") },
  { symbol: "YTR", poolId: "0xee608adaff92fff7334dcdabbcfbd0218f617b6a84046f7f48ca6ce2fce385d5", token: getAddress("0x5ebd8efb0ff0387702365ec0baccda20621f54eb") },
  { symbol: "UNSEEN", poolId: "0xc405f5a1878e005804ee20b3b0007860aefb552f58cb54b056ecbb8c39ca6d89", token: getAddress("0x6d1523348ad84210ee51d08676618ff5dd2b2819") },
  { symbol: "LiquidV", poolId: "0xf8fd4b7062bba1c01d8d981e982cc80a8598a787280ce0c4ef08fee659a5217a", token: getAddress("0xd12609ddb1cd18280c7c14fb2cb5091cfea37f2d") },
];
export function deploymentRoles() {
  const read = (key: string) => {
    const value = process.env[key];
    if (!value) throw new RelayError(`Public setting ${key} is missing`, "deployment_settings");
    return getAddress(value);
  };
  return {
    owner: read("HYDRA_VAULT_OWNER_ADDRESS"), creator: read("HYDRA_TOKEN_CREATOR_ADDRESS"),
    platform: read("HYDRA_PLATFORM_PAYOUT_ADDRESS"), gas: read("HYDRA_RELAY_GAS_ADDRESS"),
  };
}
export async function predictedToken(provider: JsonRpcProvider, creator: string, blockTag?: number) {
  const factory = new Contract(protocol.factory, [
    "function predictTokenAddress(address,bytes32,uint256) view returns(address)",
  ], provider);
  return getAddress(await factory.getFunction("predictTokenAddress")(creator, launchSalt, configId, { blockTag: blockTag ?? "latest" }) as string);
}
export async function protocolFingerprints(provider: JsonRpcProvider, blockTag: number) {
  if ((await provider.getNetwork()).chainId !== 99901n) throw new RelayError("Wrong Elysium chain", "chain_mismatch");
  const values = await Promise.all(Object.values(protocol).map(async address => {
    const code = await provider.getCode(address, blockTag);
    if (code === "0x") throw new RelayError("A Montra protocol contract is missing", "protocol_code");
    return keccak256(code);
  }));
  return Object.fromEntries(Object.keys(protocol).map((key, index) => [key, values[index]!]));
}
