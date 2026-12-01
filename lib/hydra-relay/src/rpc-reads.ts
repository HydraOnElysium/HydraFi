import { getAddress, id, type JsonRpcProvider } from "ethers";
import type { RelayConfig } from "./networks";
import { RelayError } from "./preflight";

const READS = new Set([
  "eth_blockNumber", "eth_gasPrice", "eth_feeHistory", "eth_getBalance", "eth_getCode",
  "eth_getBlockByNumber", "eth_getBlockByHash", "eth_getTransactionByHash",
  "eth_getTransactionReceipt", "eth_getTransactionCount", "eth_call", "eth_estimateGas",
  "eth_getStorageAt", "eth_getLogs",
]);

export async function forwardReadRpc(
  provider: JsonRpcProvider, config: RelayConfig, method: string, params: unknown[],
): Promise<unknown> {
  if (!Array.isArray(params) || params.length > 4 || JSON.stringify(params).length > 20_000) {
    throw new RelayError("RPC parameters exceed the supported bounds", "invalid_params", -32602);
  }
  if (method === "eth_chainId") return "0x1863d";
  if (method === "net_version") return "99901";
  if (method === "web3_clientVersion") return "HYDRA Elysium Gateway";
  if (method === "eth_maxPriorityFeePerGas") return "0x0";
  if (method === "eth_accounts") return [];
  if (method === "eth_syncing") return false;
  if (!READS.has(method)) throw new RelayError("RPC method is not supported by this gateway", "method_not_allowed", -32601);
  if (method === "eth_call" || method === "eth_estimateGas") {
    if (params.length > 2 || !params[0] || typeof params[0] !== "object" || Array.isArray(params[0])) {
      throw new RelayError("Only a normal transaction call is accepted", "invalid_params", -32602);
    }
    const call = params[0] as Record<string, unknown>;
    if (call.to !== undefined && (typeof call.to !== "string" || !/^0x[0-9a-f]{40}$/i.test(call.to))) {
      throw new RelayError("Invalid call address", "invalid_params", -32602);
    }
    if (call.gas !== undefined && (typeof call.gas !== "string" || !/^0x[0-9a-f]{1,8}$/i.test(call.gas) || BigInt(call.gas) > 10_000_000n)) {
      throw new RelayError("Read simulation gas exceeds the supported limit", "invalid_params", -32602);
    }
    params = [{ ...call, gas: call.gas ?? "0x989680" }, ...params.slice(1)];
  }
  if (method === "eth_feeHistory") {
    if (typeof params[0] !== "string" || !/^0x[0-9a-f]{1,3}$/i.test(params[0]) || BigInt(params[0]) > 1024n) {
      throw new RelayError("Fee history request is too large", "invalid_params", -32602);
    }
  }
  if (method === "eth_getLogs") {
    const filter = params[0] as Record<string, unknown> | undefined;
    if (!filter || Array.isArray(filter) || !config.vaultAddress || typeof filter.address !== "string" ||
        getAddress(filter.address) !== config.vaultAddress ||
        typeof filter.fromBlock !== "string" || typeof filter.toBlock !== "string" ||
        !/^0x[0-9a-f]{1,16}$/i.test(filter.fromBlock) || !/^0x[0-9a-f]{1,16}$/i.test(filter.toBlock)) {
      throw new RelayError("Log requests must name this vault and an explicit block range", "invalid_params", -32602);
    }
    const from = BigInt(filter.fromBlock);
    const to = BigInt(filter.toBlock);
    if (to < from || to - from > 2000n) throw new RelayError("Log range exceeds 2000 blocks", "invalid_params", -32602);
  }
  try { return await provider.send(method, params); }
  catch (error) {
    const call = params[0] as Record<string, unknown> | undefined;
    const detail = error as { data?: unknown; info?: { error?: { data?: unknown } } };
    const data = typeof detail?.data === "string" ? detail.data : detail?.info?.error?.data;
    if (
      method === "eth_call" && config.vaultAddress &&
      typeof call?.to === "string" && getAddress(call.to) === getAddress(config.vaultAddress) &&
      typeof call.data === "string" && call.data.startsWith(id("deposit(uint256)").slice(0, 10)) &&
      typeof data === "string" && [id("BudgetExceeded()").slice(0, 10), id("Slippage()").slice(0, 10)].includes(data)
    ) throw new RelayError("Deposit simulation exceeded its HYPE budget", "quote_budget", -32003);
    throw new RelayError("The upstream Elysium RPC could not complete this request", "upstream_rpc");
  }
}
