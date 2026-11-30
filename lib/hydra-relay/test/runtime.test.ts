import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import type { JsonRpcProvider } from "ethers";
import { Interface, id, keccak256 } from "ethers";
import { readRelayConfig, VAULT_ABI } from "../src/networks";
import { RelayRuntime } from "../src/runtime";
import { forwardReadRpc } from "../src/rpc-reads";
import { RelayError } from "../src/preflight";

const config = readRelayConfig({});
const noNetwork = {} as JsonRpcProvider;
test("summary shares one verified block snapshot without pricing a zero account portfolio", async () => {
  const address = (n: string) => "0x" + n.repeat(40);
  const selected = { ...readRelayConfig({}), vaultAddress: address("4"), vaultCodeHash: keccak256("0x6000"),
    ownerAddress: address("1"), platformPayoutAddress: address("2") };
  const abi = new Interface([...VAULT_ABI, "function holderFeeRecipient() view returns(address)", "function operator() view returns(address)"]);
  const values: Record<string, unknown> = {
    accountingModel: id("HYDRA_PROPORTIONAL_V1"), owner: address("1"), platformFeeRecipient: address("2"),
    depositsOpen: false, quotePortfolio: 1000n, totalShares: 2000n, availableLiquidity: 900n,
    platformFees: 7n, holderFees: 3n, holderFeeRecipient: address("3"), operator: address("1"),
  };
  let calls = 0;
  const provider = { getNetwork: async () => ({ chainId: 99901n }),
    send: async (method: string, params: unknown[]) => {
      if (method === "eth_getBlockByNumber") return { number: "0x7b", timestamp: "0x64", hash: id("block123") };
      if (method === "eth_getCode") return "0x6000";
      assert.equal(method, "eth_call"); assert.equal(params[1], "0x7b"); calls++;
      const name = abi.parseTransaction(params[0] as { data: string })!.name;
      return abi.encodeFunctionResult(name, [values[name]]);
    },
  } as unknown as JsonRpcProvider;
  const runtime = new RelayRuntime({ config: selected, pool: { query: async () => ({ rows: [{ indexed: "120", platform: "70", holders: "30" }] }) } as unknown as Pool, elysium: provider, hyper: noNetwork });
  const [a, b] = await Promise.all([runtime.summary(), runtime.summary()]);
  assert.deepEqual(a, b); assert.equal(calls, 11);
  assert.equal(a.block.number, 123); assert.equal(a.totalAssetsHype, "1000");
  assert.equal(a.accruedHolderFundingHype, "3"); assert.equal(a.holderFeeRecipient, address("3"));
  assert.equal(a.collectedPlatformFeesHype, "70"); assert.equal(a.collectedHolderFundingHype, "30");
  await runtime.summary(); assert.equal(calls, 11);
  const wrongOwner = new RelayRuntime({ config: { ...selected, ownerAddress: address("9") },
    pool: {} as Pool, elysium: provider, hyper: noNetwork });
  await assert.rejects(wrongOwner.summary(), error => error instanceof RelayError && error.reason === "owner_mismatch");
});
test("confirmed deployment registration enables reads, never financial release", async () => {
  const selected = readRelayConfig({});
  const abi = new Interface(["function accountingModel() view returns(bytes32)"]);
  const provider = {
    getNetwork: async () => ({ chainId: 99901n }),
    getCode: async () => "0x6000",
    call: async () => abi.encodeFunctionResult("accountingModel", [id("HYDRA_PROPORTIONAL_V1")]),
  } as unknown as JsonRpcProvider;
  const runtime = new RelayRuntime({ config: selected, pool: {} as Pool, elysium: provider, hyper: noNetwork });
  await runtime.registerReviewedDeployment("0x" + "1".repeat(40), keccak256("0x6000"), 123);
  assert.equal(selected.vaultAddress, "0x" + "1".repeat(40));
  assert.equal(selected.vaultDeploymentBlock, 123);
  assert.equal(selected.enabled, false);
  assert.equal(selected.releaseApproved, false);
  await assert.rejects(runtime.submit("0x"), error => error instanceof RelayError && error.reason === "relay_disabled");
});
test("disabled delivery refuses signed transaction requests without contacting a network", async () => {
  const runtime = new RelayRuntime({ config, pool: {} as Pool, elysium: noNetwork, hyper: noNetwork });
  await assert.rejects(runtime.submit("0x"), error => error instanceof RelayError && error.reason === "relay_disabled");
  await runtime.tick();
});
test("an invalid signer cannot leak through runtime serialization", async () => {
  const invalid = "not a real key";
  const runtime = new RelayRuntime({
    config, pool: { query: async () => ({ rows: [{ day: "2026-11-29", spent: "0", reserved: "0" }] }) } as unknown as Pool,
    elysium: noNetwork, hyper: noNetwork, privateKey: invalid,
  });
  const status = await runtime.status();
  assert.equal(status.ready, false);
  assert.equal(status.gasBalanceHype, null);
  assert.ok(status.blockers.includes("Dedicated gas signer is not connected"));
  assert.ok(!JSON.stringify(runtime).includes(invalid));
});
test("the public RPC refuses signing, arbitrary sending, debugging and oversized calls", async () => {
  for (const method of ["eth_sendTransaction", "eth_sign", "eth_signTransaction", "personal_unlockAccount", "debug_traceTransaction"]) {
    await assert.rejects(forwardReadRpc(noNetwork, config, method, []), error => error instanceof RelayError && error.rpcCode === -32601);
  }
  await assert.rejects(forwardReadRpc(noNetwork, config, "eth_call", [{ gas: "0xffffffff" }]), /limit/);
  await assert.rejects(forwardReadRpc(noNetwork, config, "eth_feeHistory", ["0xffff"]), /large/);
  await assert.rejects(forwardReadRpc(noNetwork, config, "eth_getLogs", [{}]), /explicit/);
});
test("the gateway identifies Elysium without claiming deployments or accepting funds", async () => {
  assert.equal(await forwardReadRpc(noNetwork, config, "eth_chainId", []), "0x1863d");
  const runtime = new RelayRuntime({ config, pool: {} as Pool, elysium: noNetwork, hyper: noNetwork });
  assert.deepEqual(await runtime.rpc("hydra_relayIdentity", []), { name: "HYDRA", chainId: 99901, version: 1 });
});
test("upstream read failures are explicit and do not become fabricated balances", async () => {
  const provider = { send: async () => { throw new Error("Private provider diagnostics"); } } as unknown as JsonRpcProvider;
  await assert.rejects(forwardReadRpc(provider, config, "eth_getBalance", ["0x" + "1".repeat(40), "latest"]), error =>
    error instanceof RelayError && error.reason === "upstream_rpc" && !error.message.includes("Private provider"));
});
test("only recognized deposit budget failures are mapped for bounded executable quoting", async () => {
  const vault = "0x" + "1".repeat(40);
  const provider = { send: async () => { throw { data: id("BudgetExceeded()").slice(0, 10) }; } } as unknown as JsonRpcProvider;
  const selected = { ...config, vaultAddress: vault };
  const abi = new Interface(["function deposit(uint256) payable", "function redeem(uint256,uint256)"]);
  await assert.rejects(forwardReadRpc(provider, selected, "eth_call", [{ to: vault, data: abi.encodeFunctionData("deposit", [1]) }, "latest"]),
    error => error instanceof RelayError && error.reason === "quote_budget" && error.rpcCode === -32003);
  await assert.rejects(forwardReadRpc(provider, selected, "eth_call", [{ to: vault, data: abi.encodeFunctionData("redeem", [1, 0]) }, "latest"]),
    error => error instanceof RelayError && error.reason === "upstream_rpc");
});
