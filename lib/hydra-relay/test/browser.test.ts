import assert from "node:assert/strict";
import test from "node:test";
import { Interface, Wallet, formatUnits } from "ethers";
import {
  GatewaySetupError, QuoteBudgetError, displayAmount, minimumAfterSlippage, parseAmount,
  quoteDeposit, quoteWithdrawal, quoteWithdrawalAmount, prepareUnquotedWithdrawal, readPendingRequest, requestIntent,
  sendVaultIntent, setupElysium, type WalletProvider,
} from "../src/browser";
import { VAULT_ABI, PROPORTIONAL_ACCOUNTING_MODEL } from "../src/vault-protocol";
import { GATEWAY_PROBE_RESULT } from "../src/gateway-identity";

const account = Wallet.createRandom().address;
const other = Wallet.createRandom().address;
const vault = Wallet.createRandom().address;
const rpc = "https://example.com/api/hydra/chain/rpc";
const abi = new Interface(VAULT_ABI);
const e18 = 10n ** 18n;
const e24 = 10n ** 24n;
test("amount input uses exact integer units and rejects unsafe numeric forms", () => {
  assert.equal(parseAmount("0.123456789012345678"), 123456789012345678n);
  for (const value of ["1e18", "-1", "0", " 1", "1,000", "01", "1.0000000000000000001"]) assert.throws(() => parseAmount(value));
  assert.equal(parseAmount("0", 18, true), 0n);
  assert.equal(formatUnits(parseAmount("1.000000000000000000000001", 24), 24), "1.000000000000000000000001");
});
test("slippage is bounded and never produces an unprotected zero minimum", () => {
  assert.equal(minimumAfterSlippage(10000n), 9950n);
  for (const bps of [-1, 501, 0.1]) assert.throws(() => minimumAfterSlippage(100n, bps));
  assert.throws(() => minimumAfterSlippage(1n));
  assert.equal(displayAmount(12034000000000000000n), "12.034");
});
test("a native HYPE deposit quote pins the destination, sender, value and minimum shares", async () => {
  let attempts = 0;
  const result = await quoteDeposit(async (_to, data, _account, value) => {
    const call = abi.parseTransaction({ data })!;
    if (call.name === "accountingModel") return abi.encodeFunctionResult(call.name, [PROPORTIONAL_ACCOUNTING_MODEL]);
    if (call.name === "totalShares") return abi.encodeFunctionResult(call.name, [100n * e24]);
    if (call.name === "availableLiquidity") return abi.encodeFunctionResult(call.name, [50n * e18]);
    assert.equal(call.name, "deposit");
    attempts++;
    const target = call.args[0] as bigint;
    const spent = (target + 999999n) / 1_000_000n;
    assert.equal(BigInt(value!), 2n * e18);
    if (spent > 2n * e18) throw new QuoteBudgetError();
    return abi.encodeFunctionResult(call.name, [target, spent]);
  }, vault, account, "2");
  assert.equal(result.intent.to, vault);
  assert.equal(result.intent.from, account);
  assert.equal(BigInt(result.intent.value), 2n * e18);
  assert.equal(abi.parseTransaction(result.intent)?.name, "deposit");
  assert.equal(abi.parseTransaction(result.intent)?.args[0], BigInt(result.expectedShares) * 995n / 1000n);
  assert.ok(attempts <= 19);
  assert.equal(BigInt(result.estimatedSpentHype) + BigInt(result.estimatedRefundHype), 2n * e18);
});
test("withdrawal quotes use proportional basis, net HYPE and exact share precision", async () => {
  const read = async (_to: string, data: string) => {
    const call = abi.parseTransaction({ data })!;
    if (call.name === "accountingModel") return abi.encodeFunctionResult(call.name, [PROPORTIONAL_ACCOUNTING_MODEL]);
    if (call.name === "sharesOf") return abi.encodeFunctionResult(call.name, [100n * e24]);
    assert.equal(call.name, "quoteWithdrawal");
    assert.equal(call.args[0], account);
    assert.equal(call.args[1], 10n * e24);
    return abi.encodeFunctionResult(call.name, [12n * e18, 118n * e18 / 10n, 2n * e18 / 10n]);
  };
  const quote = await quoteWithdrawal(read, vault, account, "10");
  assert.equal(quote.netHype, String(118n * e18 / 10n));
  assert.equal(quote.feeHype, String(e18 / 5n));
  assert.equal(BigInt(quote.redeemIntent.value), 0n);
  assert.equal(abi.parseTransaction(quote.requestIntent)?.name, "requestRedeem");
  await assert.rejects(quoteWithdrawal(read, vault, account, "101"), /exceeds/);
});
test("deposit quoting rejects unsupported models and never treats pool failures as cheap shares", async () => {
  await assert.rejects(quoteDeposit(async () => abi.encodeFunctionResult("accountingModel", ["0x" + "0".repeat(64)]), vault, account, "1"), /proportional/);
  await assert.rejects(quoteDeposit(async (_to, data) => {
    const call = abi.parseTransaction({ data })!;
    if (call.name === "accountingModel") return abi.encodeFunctionResult(call.name, [PROPORTIONAL_ACCOUNTING_MODEL]);
    if (call.name === "totalShares") return abi.encodeFunctionResult(call.name, [100n * e24]);
    if (call.name === "availableLiquidity") return abi.encodeFunctionResult(call.name, [50n * e18]);
    throw new Error("Pool unavailable");
  }, vault, account, "1"), /Pool unavailable/);
});
test("HYPE amount, full exit and gains use fresh available shares and exclude pending basis", async () => {
  let basis = 100n * e18;
  const reader = async (_to: string, data: string) => {
    const call = abi.parseTransaction({ data })!;
    if (call.name === "accountingModel") return abi.encodeFunctionResult(call.name, [PROPORTIONAL_ACCOUNTING_MODEL]);
    if (call.name === "sharesOf") return abi.encodeFunctionResult(call.name, [100n * e24]);
    if (call.name === "feeBasisHype") return abi.encodeFunctionResult(call.name, [basis]);
    assert.equal(call.name, "quoteWithdrawal");
    const gross = call.args[1] * 12n * e18 / (10n * e24);
    const fee = gross / 60n;
    return abi.encodeFunctionResult(call.name, [gross, gross - fee, fee]);
  };
  const all = await quoteWithdrawalAmount(reader, vault, account, "all");
  assert.equal(all.shares, String(100n * e24)); assert.equal(all.netHype, String(118n * e18));
  const partial = await quoteWithdrawalAmount(reader, vault, account, "amount", "11.8");
  assert.equal(partial.shares, String(10n * e24)); assert.equal(partial.netHype, String(118n * e18 / 10n));
  const gains = await quoteWithdrawalAmount(reader, vault, account, "gains");
  assert.equal(gains.targetHype, String(18n * e18));
  assert.ok(BigInt(gains.shares) < 100n * e24);
  await assert.rejects(quoteWithdrawalAmount(reader, vault, account, "amount", "119"), /exceeds/);
  basis = 200n * e18;
  await assert.rejects(quoteWithdrawalAmount(reader, vault, account, "gains"), /no estimated gains/);
});
test("an unquoted request needs only model and available shares, never a pool quote", async () => {
  const prepared = await prepareUnquotedWithdrawal(async (_to, data) => {
    const call = abi.parseTransaction({ data })!;
    assert.ok(["accountingModel", "sharesOf"].includes(call.name));
    return abi.encodeFunctionResult(call.name, [call.name === "accountingModel" ? PROPORTIONAL_ACCOUNTING_MODEL : 3n * e24]);
  }, vault, account, "0.5");
  assert.equal(prepared.shares, String(3n * e24));
  assert.equal(abi.parseTransaction(prepared.requestIntent)!.args[1], e18 / 2n);
  assert.equal(BigInt(prepared.requestIntent.value), 0n);
  await assert.rejects(prepareUnquotedWithdrawal(async () => "0x", vault, account, "0"), /greater than zero/);
});
test("pending request controls can load without a strategy valuation", async () => {
  const pending = await readPendingRequest(async (_to, data) => {
    const name = abi.parseTransaction({ data })!.name;
    assert.ok(name === "pendingRequestOf" || name === "requests");
    return abi.encodeFunctionResult(name, name === "pendingRequestOf" ? [1n] : [account, e24, e18, e18, 1n]);
  }, vault, account);
  assert.equal(pending?.id, "1");
  assert.equal(BigInt(requestIntent(vault, account, "cancel", "1").value), 0n);
  assert.throws(() => requestIntent(vault, account, "minimum", "1", "0"));
});
test("adding an existing chain does not count as a successful RPC switch", async () => {
  const methods: string[] = [];
  const provider: WalletProvider = { request: async ({ method }) => {
    methods.push(method);
    if (method === "eth_chainId") return "0x1863d";
    if (method === "hydra_relayIdentity") throw new Error("Unknown method on old RPC");
    return null;
  } };
  await assert.rejects(setupElysium(provider, rpc), GatewaySetupError);
  assert.ok(methods.includes("wallet_addEthereumChain"));
  assert.ok(!methods.includes("eth_sendTransaction"));
});
test("temporary wallet read failures retry only reads and still require gateway identity", async () => {
  const methods: string[] = [];
  let reads = 0;
  const provider: WalletProvider = { request: async ({ method }) => {
    methods.push(method);
    if (method === "eth_chainId") return "0x1863d";
    if (method === "eth_call") {
      if (++reads < 3) throw { code: -32603, message: "Failed to fetch" };
      return GATEWAY_PROBE_RESULT;
    }
    throw new Error("No network changes or transaction requests allowed");
  } };
  await setupElysium(provider, rpc);
  assert.equal(reads, 3);
  assert.ok(methods.every(method => method === "eth_chainId" || method === "eth_call"));
});
test("persistent wallet read failures preserve plain object error details and do not change networks", async () => {
  const methods: string[] = [];
  const provider: WalletProvider = { request: async ({ method }) => {
    methods.push(method);
    if (method === "eth_chainId") return "0x1863d";
    throw { code: -32603, message: "Internal JSON-RPC error", data: { originalError: { message: "Failed to fetch" } } };
  } };
  await assert.rejects(setupElysium(provider, rpc), error =>
    error instanceof GatewaySetupError && /-32603/.test(error.message) && /Failed to fetch/.test(error.message));
  assert.equal(methods.filter(method => method === "eth_call").length, 3);
  assert.ok(!methods.includes("wallet_addEthereumChain") && !methods.includes("eth_sendTransaction"));
});
test("gateway setup checks identity after network confirmation", async () => {
  let configured = false;
  const provider: WalletProvider = { request: async ({ method }) => {
    if (method === "eth_chainId") return configured ? "0x1863d" : "0x1";
    if (method === "wallet_switchEthereumChain") configured = true;
    if (method === "eth_call") return GATEWAY_PROBE_RESULT;
    return null;
  } };
  await setupElysium(provider, rpc);
  await assert.rejects(setupElysium(provider, "http://example.com"), /secure/);
});
test("wallet account changes block submission before the signature prompt", async () => {
  let sent = false;
  const provider: WalletProvider = { request: async ({ method }) => {
    if (method === "eth_accounts") return [other];
    if (method === "eth_sendTransaction") sent = true;
    return null;
  } };
  await assert.rejects(sendVaultIntent(provider, { from: account, to: vault, data: "0x", value: "0x0" }, rpc), /changed/);
  assert.equal(sent, false);
});
test("normal wallet transaction submission returns the Elysium hash, without raw signing methods", async () => {
  const methods: string[] = [];
  const hash = "0x" + "a".repeat(64);
  const provider: WalletProvider = { request: async ({ method }) => {
    methods.push(method);
    if (method === "eth_accounts") return [account];
    if (method === "eth_chainId") return "0x1863d";
    if (method === "eth_call") return GATEWAY_PROBE_RESULT;
    if (method === "eth_sendTransaction") return hash;
    throw new Error("Unexpected method");
  } };
  assert.equal(await sendVaultIntent(provider, { from: account, to: vault, data: "0x", value: "0x0" }, rpc), hash);
  assert.ok(!methods.includes("eth_signTransaction"));
});
