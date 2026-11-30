import { prepareHydraManagement, type HydraManagementTransaction } from "@workspace/api-client-react";
import { getAddress, Interface } from "ethers";
import { setupElysium, type WalletProvider } from "@workspace/hydra-relay/browser";
import { hydraRpcUrl } from "./vault-chain";
import { TEST_OWNER, TEST_VAULT } from "./owner-test";

const abi = new Interface(["function setOperator(address next)", "function setDepositsOpen(bool open)", "function claimFees(bool holderStream)"]);
export function validateManagementReview(p: HydraManagementTransaction, operator: string | null): boolean {
  try {
    const tx = p.transaction, call = abi.parseTransaction({ data: tx.data });
    if (getAddress(p.owner) !== TEST_OWNER || getAddress(p.vault) !== TEST_VAULT ||
      getAddress(tx.from) !== TEST_OWNER || getAddress(tx.to) !== TEST_VAULT ||
      BigInt(tx.chainId) !== 99901n || BigInt(tx.type) !== 2n || BigInt(tx.value) !== 0n ||
      BigInt(tx.nonce) < 0n || BigInt(tx.gas) < 21_000n || BigInt(tx.gas) > 10_000_000n ||
      BigInt(tx.maxFeePerGas) <= 0n || BigInt(tx.maxPriorityFeePerGas) < 0n ||
      BigInt(tx.maxPriorityFeePerGas) > BigInt(tx.maxFeePerGas) || !call ||
      abi.encodeFunctionData(call.fragment, call.args).toLowerCase() !== tx.data.toLowerCase()) return false;
    switch (p.action) {
      case "assign_operator": return call.name === "setOperator" && operator !== null &&
        getAddress(call.args[0]) === getAddress(operator) && getAddress(operator) !== TEST_OWNER;
      case "open_deposits": return call.name === "setDepositsOpen" && call.args[0] === true;
      case "close_deposits": return call.name === "setDepositsOpen" && call.args[0] === false;
      case "claim_platform": return call.name === "claimFees" && call.args[0] === false;
      case "claim_holders": return call.name === "claimFees" && call.args[0] === true;
      default: return false;
    }
  } catch { return false; }
}
export async function sendManagementReview(
  provider: WalletProvider, account: string, reviewed: HydraManagementTransaction, operator: string | null,
): Promise<string> {
  if (!validateManagementReview(reviewed, operator)) throw new Error("The owner management review is invalid.");
  await setupElysium(provider, hydraRpcUrl());
  const fresh = await prepareHydraManagement({ action: reviewed.action });
  if (!validateManagementReview(fresh, operator) || fresh.intentId !== reviewed.intentId ||
    fresh.transaction.data !== reviewed.transaction.data ||
    BigInt(fresh.transaction.nonce) !== BigInt(reviewed.transaction.nonce)) {
    throw new Error("Management details changed. Prepare and review again before signing.");
  }
  const accounts = await provider.request({ method: "eth_accounts" });
  if (getAddress(account) !== TEST_OWNER || !Array.isArray(accounts) || accounts[0]?.toLowerCase() !== TEST_OWNER.toLowerCase() ||
    await provider.request({ method: "eth_chainId" }) !== "0x1863d") throw new Error("Select the vault owner on Elysium.");
  const hash = await provider.request({ method: "eth_sendTransaction", params: [fresh.transaction] });
  if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error("Wallet returned an invalid transaction hash.");
  return hash;
}
