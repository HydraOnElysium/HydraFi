import { FetchRequest, JsonRpcProvider, getAddress } from "ethers";

export const ELYSIUM_CHAIN_ID = 99901;
export const HYPEREVM_CHAIN_ID = 999;
export const ELYSIUM_RPC = "https://rpc.montramarkets.xyz";
export const HYPEREVM_RPC = "https://rpc.hyperliquid.xyz/evm";
export const INBOX_ADDRESS = "0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff";
export const POSTING_CONFIRMATIONS = 12;
export const ELYSIUM_CONFIRMATIONS = 6;

export { VAULT_ABI, PROPORTIONAL_ACCOUNTING_MODEL } from "./vault-protocol";

export interface RelayConfig {
  enabled: boolean;
  releaseApproved: boolean;
  gasAddress: string | null;
  vaultAddress: string | null;
  vaultCodeHash: string | null;
  vaultDeploymentBlock: number | null;
  ownerAddress?: string | null;
  platformPayoutAddress?: string | null;
}
export function readRelayConfig(env: Record<string, string | undefined>): RelayConfig {
  const address = (key: string): string | null => {
    if (!env[key]) return null;
    try { return getAddress(env[key]!); } catch { throw new Error(`Invalid public address setting ${key}`); }
  };
  const hash = env.HYDRA_VAULT_CODE_HASH || null;
  if (hash && !/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error("Invalid vault deployment fingerprint");
  const block = env.HYDRA_VAULT_DEPLOYMENT_BLOCK ? Number(env.HYDRA_VAULT_DEPLOYMENT_BLOCK) : null;
  if (block !== null && (!Number.isSafeInteger(block) || block < 0)) throw new Error("Invalid vault deployment block");
  return {
    enabled: env.HYDRA_RELAY_ENABLED === "true",
    releaseApproved: env.HYDRA_RELEASE_APPROVED === "true",
    gasAddress: address("HYDRA_RELAY_GAS_ADDRESS"),
    vaultAddress: address("HYDRA_VAULT_ADDRESS"),
    vaultCodeHash: hash,
    vaultDeploymentBlock: block,
    ownerAddress: address("HYDRA_VAULT_OWNER_ADDRESS"),
    platformPayoutAddress: address("HYDRA_PLATFORM_PAYOUT_ADDRESS"),
  };
}
export function makeChainProvider(url: string): JsonRpcProvider {
  const request = new FetchRequest(url);
  request.timeout = 15_000;
  return new JsonRpcProvider(request, undefined, { batchMaxCount: 1, cacheTimeout: -1 });
}
