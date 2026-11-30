import { getHydraOwnerDeployment } from "@workspace/api-client-react";
import { getAddress } from "ethers";
import { GatewaySetupError, setupElysium, type WalletProvider } from "@workspace/hydra-relay/browser";
import { hydraRpcUrl } from "./vault-chain";

/** Explicit wallet approval is the only source of deployment authority. */
export async function sendOwnerDeployment(provider: WalletProvider, account: string, expectedPlanId: string): Promise<string> {
  try { await setupElysium(provider, hydraRpcUrl()); }
  catch (error) {
    if (error instanceof GatewaySetupError) {
      throw new Error(`${error.message} Deployment RPC: ${error.rpcUrl}`);
    }
    throw error;
  }
  const fresh = await getHydraOwnerDeployment();
  if (fresh.planId !== expectedPlanId || fresh.stage !== "awaiting_signature" ||
    fresh.blockers.length || !fresh.nextTransaction) {
    throw new Error("Deployment state changed. Refresh and review it before signing.");
  }
  const accounts = await provider.request({ method: "eth_accounts" });
  if (getAddress(account) !== getAddress(fresh.owner) || !Array.isArray(accounts) ||
    typeof accounts[0] !== "string" || getAddress(accounts[0]) !== getAddress(fresh.owner)) {
    throw new Error("Select the approved vault owner wallet before signing.");
  }
  if (await provider.request({ method: "eth_chainId" }) !== "0x1863d") {
    throw new Error("Select Elysium before signing.");
  }
  const tx = fresh.nextTransaction;
  if (tx.to !== null || tx.value !== "0x0" || getAddress(tx.from) !== getAddress(fresh.owner)) {
    throw new Error("Unexpected deployment transaction.");
  }
  const hash = await provider.request({ method: "eth_sendTransaction", params: [tx] });
  if (typeof hash !== "string" || !/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error("Wallet returned an invalid transaction hash.");
  return hash;
}
