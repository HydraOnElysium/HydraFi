import test from "node:test";
import assert from "node:assert/strict";
import { Interface, Wallet } from "ethers";
import { MANAGEMENT_ABI, MANAGEMENT_POLICY, managementInvestment, managementLimits, automaticInvestment, assertManagementInvestment, decodeManagementCall, prepareManagementPlan } from "../src/management";

const owner = new Wallet("0x" + "11".repeat(32));
const operator = new Wallet("0x" + "22".repeat(32));
const vault = "0x3333333333333333333333333333333333333333";
const abi = new Interface(MANAGEMENT_ABI), p = MANAGEMENT_POLICY;
test("management preserves cash reserve, per transaction cap, daily cap and cooldown", () => {
  assert.equal(p.liquidityBufferBps, 3000n, "Must match the deployed vault's minimum reserve");
  assert.equal(managementInvestment({ assets: 10n**16n, liquid: 10n**16n, investedToday: 0n, lastInvestmentAt: 0, now: 2000 }), 10n**15n);
  const base = { assets: 10n ** 18n, liquid: 10n ** 18n, investedToday: 0n, lastInvestmentAt: 0, now: 2000 };
  const limits = managementLimits(base.assets);
  assert.equal(managementInvestment(base), limits.maxInvestmentWei);
  assert.equal(managementInvestment({ ...base, liquid: 2n * 10n ** 17n }), 0n);
  assert.equal(managementInvestment({ ...base, investedToday: limits.maxDailyInvestmentWei }), 0n);
  assert.equal(managementInvestment({ ...base, investedToday: limits.maxDailyInvestmentWei - 2n * p.minInvestmentWei }), 2n * p.minInvestmentWei);
  assert.equal(managementInvestment({ ...base, lastInvestmentAt: 1900 }), 0n);
  assert.equal(managementInvestment({ ...base, liquid: 2n * 10n ** 18n }), 0n);
  assert.equal(managementInvestment({ ...base, investedToday: -1n }), 0n);
  assert.equal(managementInvestment({ ...base, liquid: 200_000_000_000_000_001n }), 0n);
});
test("investment budgets scale with current vault assets rather than fixed HYPE ceilings", () => {
  const unit = 10n**18n;
  for (const total of [1n, 1_000n, 1_000_000n]) {
    const state = { assets: total * unit, liquid: total * unit, investedToday: 0n, lastInvestmentAt: 0, now: 2000 };
    assert.equal(managementInvestment(state), total * unit / 10n);
    assert.equal(managementLimits(state.assets).maxDailyInvestmentWei, total * unit * 7n / 10n);
  }
  const state = { assets: 1000n*unit, liquid: 400n*unit, investedToday: 600n*unit, lastInvestmentAt: 0, now: 2000 };
  assertManagementInvestment(100n*unit, state);
  assert.throws(() => assertManagementInvestment(100n*unit + 1n, state), /exceeds/);
  assert.equal(managementInvestment({ ...state, assets: 800n*unit }), 0n, "A lower current valuation also lowers today's remaining budget");
  assert.equal(managementInvestment({ ...state, investedToday: 700n*unit }), 0n);
  assert.equal(managementInvestment({ ...state, assets: 2000n*unit, liquid: 1000n*unit, investedToday: 700n*unit }), 200n*unit,
    "New assets expand the current budget without forgetting prior allocations");
});
test("rounding and automatic planning preserve the live reserve and recheck budget changes", () => {
  const unit = 10n**18n;
  const state = { assets: 1000n*unit, liquid: 1000n*unit, investedToday: 0n, lastInvestmentAt: 0, now: 2000 };
  const planned = automaticInvestment(state);
  assert.equal(planned, 95n*unit);
  assertManagementInvestment(planned, { ...state, assets: 990n*unit, liquid: 990n*unit });
  assert.throws(() => assertManagementInvestment(planned, { ...state, assets: 900n*unit, liquid: 900n*unit }));
  assert.throws(() => assertManagementInvestment(planned, { ...state, investedToday: 650n*unit }));
  assert.throws(() => assertManagementInvestment(planned, { ...state, lastInvestmentAt: 1900 }));
  assert.equal(managementInvestment({ ...state, assets: 10n**16n+1n, liquid: 4n*10n**15n+1n }), 10n**15n);
  assert.equal(managementInvestment({ ...state, assets: 0n, liquid: 0n }), 0n);
  assert.equal(automaticInvestment({ ...state, assets: 1n, liquid: 1n }), 0n);
  assert.throws(() => managementLimits(-1n));
  assert.equal(p.maxDailyExecutionGasWei, 10n**16n, "Execution gas budget must not expand with vault assets");
});
test("management only permits exact operator investments and owner permissions", () => {
  const call = (from: string, name: string, args: unknown[], value = "0x0") =>
    decodeManagementCall({ from, to: vault, data: abi.encodeFunctionData(name, args), value }, owner.address, vault, operator.address);
  assert.equal(call(operator.address, "invest", [p.minInvestmentWei, p.minInvestmentWei * 97n / 100n]).action, "invest");
  assert.equal(call(operator.address, "invest", [100n*10n**18n, 97n*10n**18n]).action, "invest",
    "Structural decoding permits a scaled action; mandatory fresh preflight enforces its actual budget");
  assert.throws(() => call(operator.address, "invest", [p.minInvestmentWei, 1n]));
  assert.throws(() => call(owner.address, "invest", [p.minInvestmentWei, p.minInvestmentWei * 97n / 100n]));
  assert.equal(call(owner.address, "setOperator", [operator.address]).action, "assign_operator");
  assert.throws(() => call(operator.address, "setOperator", [operator.address]));
  assert.throws(() => call(owner.address, "setOperator", [owner.address]));
  assert.throws(() => call(owner.address, "setDepositsOpen", [true], "0x1"));
  assert.equal(call(owner.address, "setDepositsOpen", [false]).action, "close_deposits");
  assert.equal(call(operator.address, "claimFees", [true]).action, "claim_holders");
  assert.throws(() => decodeManagementCall({ from: operator.address, to: owner.address, data: abi.encodeFunctionData("claimFees", [true]) },
    owner.address, vault, operator.address));
});
test("management envelopes remain Elysium signatures posted through the existing inbox", async () => {
  const unsigned = { to: vault, chainId: 99901, type: 2, nonce: 0, gasLimit: 1_000_000n,
    maxFeePerGas: 2_000_000_000n, maxPriorityFeePerGas: 0n, value: 0n,
    data: abi.encodeFunctionData("invest", [p.minInvestmentWei, p.minInvestmentWei * 97n / 100n]) };
  const raw = await operator.signTransaction(unsigned);
  const plan = prepareManagementPlan(raw, owner.address, vault, operator.address);
  assert.equal(plan.action, "bootstrap:management:invest");
  assert.equal(plan.account, operator.address);
  assert.equal(plan.hyperEvmTransaction.value, "0x0");
  assert.equal(plan.hyperEvmTransaction.chainId, 999);
  assert.equal(plan.broadcast, false);
  for (const mutation of [{ chainId: 999 }, { value: 1n }, { gasLimit: 10_000_001n }]) {
    assert.throws(() => prepareManagementPlan("0x", owner.address, vault, operator.address));
    await assert.rejects(async () => prepareManagementPlan(await operator.signTransaction({ ...unsigned, ...mutation }),
      owner.address, vault, operator.address));
  }
});
