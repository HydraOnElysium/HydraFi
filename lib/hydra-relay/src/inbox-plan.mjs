import { Interface, Transaction, concat, getAddress, keccak256 } from "ethers";

export const VAULT_USER_ABI = [
  "function deposit(uint256 minShares) payable returns (uint256)",
  "function redeem(uint256 shares,uint256 minHype) returns (uint256)",
  "function requestRedeem(uint256 shares,uint256 minHype) returns (uint256)",
  "function claimRedeem(uint256 id) returns (uint256)",
  "function cancelRedeem(uint256 id)",
  "function setRedeemMinimum(uint256 id,uint256 minHype)",
];
export const INBOX_ADDRESS = "0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff";
const inbox = new Interface(["function sendL2Message(bytes message) returns (uint256)"]);
const actions = new Interface(VAULT_USER_ABI);

/** Pure preparation. No signing, broadcasting or gas spending occurs here. */
export function prepareInboxPlan({ signedElysiumTransaction, vaultAddress }) {
  const vault = getAddress(vaultAddress);
  if (!/^0x[0-9a-f]+$/i.test(signedElysiumTransaction) || signedElysiumTransaction.length > 16_386) {
    throw new Error("Invalid or oversized signed transaction");
  }
  const transaction = Transaction.from(signedElysiumTransaction);
  if (!transaction.isSigned()) throw new Error("An Elysium signature is required");
  if (transaction.chainId !== 99901n) throw new Error("Expected Elysium chain 99901");
  if (transaction.type !== 2) throw new Error("Only a standard EIP 1559 transaction is supported");
  if (!transaction.to || getAddress(transaction.to) !== vault) throw new Error("Transaction does not target the configured vault");
  if (transaction.gasLimit === 0n || transaction.gasLimit > 10_000_000n) throw new Error("Gas limit is outside the supported range");
  if (transaction.maxFeePerGas === null || transaction.maxFeePerGas === 0n) throw new Error("A positive Elysium gas fee cap is required");
  if (transaction.authorizationList?.length) throw new Error("Account delegation is not supported");
  const call = actions.parseTransaction({ data: transaction.data, value: transaction.value });
  if (!call) throw new Error("Unsupported vault action");
  if (actions.encodeFunctionData(call.fragment, call.args).toLowerCase() !== transaction.data.toLowerCase()) {
    throw new Error("Noncanonical vault calldata");
  }
  if (call.name === "deposit") {
    if (transaction.value === 0n) throw new Error("A deposit must contain HYPE");
    if (call.args[0] === 0n) throw new Error("A proportional deposit requires positive target shares");
  } else if (transaction.value !== 0n) {
    throw new Error("Only a deposit may include HYPE value");
  }
  return {
    action: call.name,
    account: transaction.from,
    elysiumTransactionHash: keccak256(signedElysiumTransaction),
    elysiumNonce: transaction.nonce,
    hyperEvmTransaction: {
      chainId: 999,
      to: INBOX_ADDRESS,
      value: "0x0",
      data: inbox.encodeFunctionData("sendL2Message", [concat(["0x04", signedElysiumTransaction])]),
    },
    broadcast: false,
    requiresSeparateHyperEvmGas: true,
    requiresElysiumExecutionReceipt: true,
  };
}
