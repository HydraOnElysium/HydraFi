import { callHydraChainRpc } from "@workspace/api-client-react";
import { displayAmount, EXPLORER, QuoteBudgetError, type VaultReader, type sendVaultIntent } from "@workspace/hydra-relay/browser";
import { formatUnits } from "ethers";

export type Intent = Parameters<typeof sendVaultIntent>[1];
export const HYPE_DECIMALS = 18;
export const SHARE_DECIMALS = 24;

let rpcId = 0;

/** JSON RPC through the server relay. Throws on any error or missing result, never substitutes zero. */
export async function rpcCall(method: string, params: unknown[]): Promise<unknown> {
  const envelope = await callHydraChainRpc({ jsonrpc: "2.0", id: ++rpcId, method, params });
  if (!envelope || typeof envelope !== "object") throw new Error("The HYDRA RPC returned an invalid response.");
  if (envelope.error?.code === -32003) throw new QuoteBudgetError();
  if (envelope.error) throw new Error(envelope.error.message || "The HYDRA RPC returned an error.");
  if (envelope.result === undefined || envelope.result === null) throw new Error("The HYDRA RPC returned no result.");
  return envelope.result;
}

export const vaultReader: VaultReader = async (to, data, account, value) => {
  const result = await rpcCall("eth_call", [{ from: account, to, data, ...(value ? { value } : {}) }, "latest"]);
  if (typeof result !== "string" || !/^0x[0-9a-f]+$/i.test(result)) throw new Error("The vault returned invalid read data.");
  return result;
};

export function hydraRpcUrl(): string {
  return new URL(`${import.meta.env.BASE_URL.replace(/\/$/, "")}/api/hydra/chain/rpc`, window.location.origin).href;
}

export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (a: string) => `${EXPLORER}/address/${a}`;
export const sameAddress = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const shortHash = (h: string) => `${h.slice(0, 6)}…${h.slice(-4)}`;

export function fmtAmount(value: string, decimals: number) {
  const v = BigInt(value);
  return { short: displayAmount(v, decimals), exact: formatUnits(v, decimals) };
}

export function errorText(e: unknown): string {
  if (e && typeof e === "object") {
    const code = (e as { code?: unknown }).code;
    if (code === 4001 || code === "ACTION_REJECTED") return "You declined the request in your wallet. Nothing was sent.";
    if (code === -32002) return "Your wallet already has a request open. Check the wallet window.";
    const msg = (e as { message?: unknown }).message;
    if (typeof msg === "string" && msg) return msg;
  }
  return "Something went wrong. Please try again.";
}
