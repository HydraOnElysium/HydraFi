import { Contract, Interface, Transaction, getAddress, keccak256, type JsonRpcProvider } from "ethers";
import type { PoolClient } from "pg";
import { prepareInboxPlan } from "./inbox-plan.mjs";
import { ELYSIUM_CHAIN_ID, VAULT_ABI, PROPORTIONAL_ACCOUNTING_MODEL, type RelayConfig } from "./networks";

export class RelayError extends Error {
  constructor(message: string, public readonly reason: string, public readonly rpcCode = -32000) { super(message); }
}
const vaultInterface = new Interface(VAULT_ABI);
export type PreparedPlan = ReturnType<typeof prepareInboxPlan>;

export async function verifyVault(provider: JsonRpcProvider, config: RelayConfig): Promise<Contract> {
  if (!config.vaultAddress || !config.vaultCodeHash) throw new RelayError("No reviewed vault deployment is configured", "deployment_missing");
  const network = await provider.getNetwork();
  if (network.chainId !== BigInt(ELYSIUM_CHAIN_ID)) throw new RelayError("Elysium RPC returned the wrong chain", "chain_mismatch");
  const code = await provider.getCode(config.vaultAddress);
  if (code === "0x" || keccak256(code).toLowerCase() !== config.vaultCodeHash.toLowerCase()) {
    throw new RelayError("Vault code does not match the reviewed deployment", "code_mismatch");
  }
  const vault = new Contract(config.vaultAddress, VAULT_ABI, provider);
  try {
    if (await vault.getFunction("accountingModel")() !== PROPORTIONAL_ACCOUNTING_MODEL) throw new Error("Unsupported model");
  } catch { throw new RelayError("The vault does not implement the approved proportional accounting model", "accounting_model"); }
  if (config.ownerAddress && getAddress(await vault.getFunction("owner")() as string) !== config.ownerAddress) {
    throw new RelayError("Vault ownership does not match the approved owner", "owner_mismatch");
  }
  if (config.platformPayoutAddress && getAddress(await vault.getFunction("platformFeeRecipient")() as string) !== config.platformPayoutAddress) {
    throw new RelayError("Platform payout does not match the approved recipient", "payout_mismatch");
  }
  return vault;
}

export async function preflightUserTransaction(
  provider: JsonRpcProvider, config: RelayConfig, raw: string, client?: PoolClient, allowQueuedNonce = false,
): Promise<PreparedPlan> {
  if (!config.vaultAddress) throw new RelayError("No vault deployment is configured", "deployment_missing");
  let plan: PreparedPlan;
  let transaction: Transaction;
  try {
    plan = prepareInboxPlan({ signedElysiumTransaction: raw, vaultAddress: config.vaultAddress });
    transaction = Transaction.from(raw);
  } catch {
    throw new RelayError("Only a valid signed transaction for this vault is accepted", "invalid_transaction", -32602);
  }
  if (!plan.account) throw new RelayError("Missing transaction signer", "invalid_signer");
  const vault = await verifyVault(provider, config);
  const [nonce, balance, code, gasPrice] = await Promise.all([
    provider.getTransactionCount(plan.account, "latest"), provider.getBalance(plan.account),
    provider.getCode(plan.account), provider.send("eth_gasPrice", []) as Promise<string>,
  ]);
  if (code !== "0x") throw new RelayError("Delegated or contract sender accounts are not supported by this relay", "sender_code");
  let nextNonce = nonce;
  let heldWei = 0n;
  if (client) {
    const queued = await client.query<{ elysium_nonce: string; raw_transaction: string }>(`
      SELECT elysium_nonce, raw_transaction FROM hydra_relay_jobs
      WHERE account = $1 AND active = true AND elysium_nonce >= $2 AND id <> $3 ORDER BY elysium_nonce`,
    [plan.account.toLowerCase(), nonce, plan.elysiumTransactionHash]);
    for (const row of queued.rows) {
      if (Number(row.elysium_nonce) === nextNonce) nextNonce++;
      const existing = Transaction.from(row.raw_transaction);
      heldWei += existing.value + existing.gasLimit * (existing.maxFeePerGas ?? existing.gasPrice ?? 0n);
    }
  }
  if (transaction.nonce !== (allowQueuedNonce ? nextNonce : nonce)) {
    throw new RelayError("Wallet nonce is not ready for execution", "nonce_not_ready");
  }
  if ((transaction.maxFeePerGas ?? 0n) < BigInt(gasPrice) * 11n / 10n) throw new RelayError("Elysium fee cap needs at least ten percent headroom", "fee_low");
  if (balance < transaction.value + transaction.gasLimit * transaction.maxFeePerGas! + heldWei) {
    throw new RelayError("Insufficient Elysium HYPE for value and gas", "funds");
  }
  const decoded = vaultInterface.parseTransaction({ data: transaction.data, value: transaction.value })!;
  if (["claimRedeem", "cancelRedeem", "setRedeemMinimum"].includes(decoded.name)) {
    const request = await vault.getFunction("requests")(decoded.args[0]);
    if (getAddress(request.account) !== getAddress(plan.account) || request.state !== 1n) {
      throw new RelayError("Only the owner of a pending withdrawal can sponsor this action", "request_owner");
    }
  }
  try {
    const estimate = await provider.estimateGas({
      from: plan.account, to: transaction.to!, data: transaction.data, value: transaction.value,
    });
    if (transaction.gasLimit < estimate) throw new RelayError("The signed Elysium gas limit is too low", "gas_low");
  } catch (error) {
    if (error instanceof RelayError) throw error;
    throw new RelayError("The vault transaction would currently fail its simulation", "simulation_failed");
  }
  return plan;
}
