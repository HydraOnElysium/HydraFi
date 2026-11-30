import { id } from "ethers";

// A transport-only, read-only probe, not an on-chain contract or release approval.
// Injected wallets may reject custom RPC namespaces before forwarding them.
export const GATEWAY_PROBE_ADDRESS = "0x0000000000000000000000000000000048594452";
export const GATEWAY_PROBE_DATA = id("hydraRelayIdentity()").slice(0, 10);
export const GATEWAY_PROBE_RESULT = id("HYDRA_ELYSIUM_GATEWAY_99901_V1");
export function isGatewayProbe(params: unknown[]): boolean {
  const call = params[0] as Record<string, unknown> | undefined;
  // MetaMask rewrites "latest" to its tracked block number before forwarding.
  const block = params[1] ?? "latest";
  const validBlock = block === "latest" ||
    (typeof block === "string" && /^0x[0-9a-f]{1,16}$/i.test(block));
  return params.length >= 1 && params.length <= 2 && validBlock &&
    !!call && typeof call === "object" && !Array.isArray(call) &&
    typeof call.to === "string" && call.to.toLowerCase() === GATEWAY_PROBE_ADDRESS &&
    (call.data ?? call.input) === GATEWAY_PROBE_DATA &&
    (call.data === undefined || call.input === undefined || call.data === call.input) &&
    (call.value === undefined || (typeof call.value === "string" && /^0x0+$/.test(call.value)));
}
