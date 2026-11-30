import assert from "node:assert/strict";
import test from "node:test";
import { Interface, Wallet, concat, keccak256 } from "ethers";
import { prepareInboxPlan } from "../scripts/inbox-plan.mjs";

// Ephemeral local test signer only. No credentials are read or persisted.
const signer = Wallet.createRandom();
const vault = Wallet.createRandom().address;
const actions = new Interface([
  "function deposit(uint256 minShares) payable",
  "function redeem(uint256 shares,uint256 minHype)",
  "function setDepositsOpen(bool open)",
]);
const inbox = new Interface(["function sendL2Message(bytes message) returns (uint256)"]);
async function signed(overrides = {}) {
  return signer.signTransaction({
    type: 2, chainId: 99901, nonce: 0, gasLimit: 250000,
    maxFeePerGas: 1000000000n, maxPriorityFeePerGas: 0,
    to: vault, value: 10000000000000000n,
    data: actions.encodeFunctionData("deposit", [1]),
    ...overrides,
  });
}

test("The inbox plan preserves signed bytes and uses a separate HyperEVM transaction", async () => {
  const raw = await signed();
  const plan = prepareInboxPlan({ signedElysiumTransaction: raw, vaultAddress: vault });
  assert.equal(plan.account, signer.address);
  assert.equal(plan.elysiumTransactionHash, keccak256(raw));
  assert.equal(plan.hyperEvmTransaction.chainId, 999);
  assert.equal(plan.broadcast, false);
  assert.equal(plan.requiresElysiumExecutionReceipt, true);
  assert.equal(inbox.decodeFunctionData("sendL2Message", plan.hyperEvmTransaction.data)[0], concat(["0x04", raw]));
});

test("A transaction signed for another chain is refused", async () => {
  const raw = await signed({ chainId: 999 });
  assert.throws(() => prepareInboxPlan({ signedElysiumTransaction: raw, vaultAddress: vault }), /Expected Elysium/);
});

test("A different destination cannot use the configured vault's delivery route", async () => {
  const raw = await signed({ to: Wallet.createRandom().address });
  assert.throws(() => prepareInboxPlan({ signedElysiumTransaction: raw, vaultAddress: vault }), /configured vault/);
});

test("The user delivery planner will not prepare owner or operator calls", async () => {
  const raw = await signed({ data: actions.encodeFunctionData("setDepositsOpen", [true]), value: 0 });
  assert.throws(() => prepareInboxPlan({ signedElysiumTransaction: raw, vaultAddress: vault }), /Unsupported vault action/);
});

test("Extra trailing calldata is refused", async () => {
  const raw = await signed({ data: concat([actions.encodeFunctionData("deposit", [0]), "0x00"]) });
  assert.throws(() => prepareInboxPlan({ signedElysiumTransaction: raw, vaultAddress: vault }), /Noncanonical/);
});

test("HYPE cannot be attached to a redemption", async () => {
  const raw = await signed({ data: actions.encodeFunctionData("redeem", [10, 0]) });
  assert.throws(() => prepareInboxPlan({ signedElysiumTransaction: raw, vaultAddress: vault }), /Only a deposit/);
});

test("An empty deposit and excessive gas limit are refused", async () => {
  const empty = await signed({ value: 0 });
  assert.throws(() => prepareInboxPlan({ signedElysiumTransaction: empty, vaultAddress: vault }), /must contain HYPE/);
  const excessive = await signed({ gasLimit: 10000001 });
  assert.throws(() => prepareInboxPlan({ signedElysiumTransaction: excessive, vaultAddress: vault }), /Gas limit/);
});
