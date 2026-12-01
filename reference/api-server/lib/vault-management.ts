import { Interface, Transaction, Wallet, getAddress, keccak256, toQuantity, toUtf8Bytes } from "ethers";
import { pool } from "@workspace/db";
import type { HydraManagementAction, HydraManagementStatus, HydraManagementTransaction } from "@workspace/api-zod";
import {
  MANAGEMENT_ABI, MANAGEMENT_POLICY, decodeManagementCall, managementLimits, automaticInvestment, assertManagementInvestment, prepareManagementPlan,
  makeChainProvider, ELYSIUM_RPC, RelayError, type ManagementAction, type BootstrapAdapter,
} from "@workspace/hydra-relay";
import { getRelayRuntime } from "./hydra-relay";
import { getDeployment, syncVerifiedManualVault } from "./owner-deployment";

const provider = makeChainProvider(ELYSIUM_RPC);
type ManagementClient = NonNullable<Parameters<BootstrapAdapter["preflight"]>[1]>;
const abi = new Interface(MANAGEMENT_ABI);
export const publicReleaseEnabled = () => process.env.NODE_ENV === "production" &&
  process.env.HYDRA_PERSISTENT_WORKER_APPROVED === "true" && process.env.HYDRA_RELAY_ENABLED === "true" &&
  process.env.HYDRA_RELEASE_APPROVED === "true";
export const automationEnabled = () => process.env.HYDRA_AUTOMATION_ENABLED === "true";

export function operatorSigner(): Wallet | null {
  if (!process.env.HYDRA_OPERATOR_PRIVATE_KEY) return null;
  try { return new Wallet(process.env.HYDRA_OPERATOR_PRIVATE_KEY); }
  catch { return null; } // Never expose key parsing errors or their values.
}
export async function readManagementState(fresh = false) {
  if (!await syncVerifiedManualVault()) throw new RelayError("The reviewed vault is not deployed", "deployment_pending");
  const row = await getDeployment(), runtime = getRelayRuntime();
  const snapshot = await (fresh ? runtime.readVerifiedSummary() : runtime.summary());
  const owner = row.manifest.inputs.owner, vault = row.manifest.addresses.vault;
  if (getAddress(snapshot.vault) !== vault || getAddress(snapshot.platformFeeRecipient) !== row.manifest.inputs.platform ||
    getAddress(snapshot.holderFeeRecipient) !== row.manifest.inputs.holderFeeRecipient) {
    throw new RelayError("Vault fee destinations do not match the approved deployment", "payout_mismatch");
  }
  let signer = operatorSigner();
  const configured = signer?.address ?? null;
  const distinct = !configured || ![owner, row.manifest.inputs.platform, row.manifest.inputs.holderFeeRecipient,
    runtime.postingGasAddress].some(address => address && getAddress(address) === configured);
  if (!distinct) signer = null;
  return { snapshot, owner, vault, signer, configured, distinct };
}

export async function serviceUsage(vault: string, excludeHash = "", client?: ManagementClient) {
  const rows = await (client ?? pool).query<{ raw_transaction: string; action: string; used_at: Date; active: boolean }>(
    `SELECT raw_transaction, action, GREATEST(created_at,updated_at) AS used_at, active FROM hydra_relay_jobs
     WHERE action LIKE 'bootstrap:management:%' AND id<>$1
       AND (GREATEST(created_at,updated_at) >= (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') - interval '15 minutes'
         OR active=true)`, [excludeHash]);
  let gas = 0n, invested = 0n, lastInvestmentAt = 0;
  const utcStart = Math.floor(Date.now() / 86_400_000) * 86_400_000;
  for (const row of rows.rows) {
    const tx = Transaction.from(row.raw_transaction);
    if (!tx.to || getAddress(tx.to) !== getAddress(vault)) continue;
    // Pending reservations survive UTC rollover. Finalized jobs count on their
    // confirmation observation day, conservatively later than actual execution.
    if (row.active || row.used_at.getTime() >= utcStart) gas += tx.gasLimit * (tx.maxFeePerGas ?? 0n);
    if (row.action === "bootstrap:management:invest") {
      if (row.active || row.used_at.getTime() >= utcStart) invested += BigInt(abi.decodeFunctionData("invest", tx.data)[0]);
      lastInvestmentAt = Math.max(lastInvestmentAt, Math.floor(row.used_at.getTime() / 1000));
    }
  }
  return { gas, invested, lastInvestmentAt };
}
function assertOperatorReady(state: Awaited<ReturnType<typeof readManagementState>>) {
  if (!automationEnabled() || !publicReleaseEnabled()) throw new RelayError("Automatic management is not enabled for public release", "management_disabled");
  if (!state.signer || !state.distinct || getAddress(state.snapshot.operator) !== state.signer.address) {
    throw new RelayError("A dedicated operator must be configured and assigned by the owner", "operator_not_assigned");
  }
  if (!state.snapshot.depositsOpen) throw new RelayError("Management is paused while deposits are closed", "deposits_closed");
}
let statusRead: Promise<HydraManagementStatus> | null = null;
export function managementStatus(): Promise<HydraManagementStatus> {
  statusRead ??= readManagementStatus().finally(() => { statusRead = null; });
  return statusRead;
}
async function readManagementStatus(): Promise<HydraManagementStatus> {
  const state = await readManagementState(), { snapshot: s } = state;
  const [balance, cursor, recent] = await Promise.all([
    state.signer ? provider.getBalance(state.signer.address) : Promise.resolve(null),
    pool.query<{ block_number: string }>("SELECT block_number FROM hydra_chain_cursors WHERE id=$1", [`99901:${state.vault.toLowerCase()}`]),
    pool.query<{ id: string }>("SELECT id FROM hydra_relay_jobs WHERE action LIKE 'bootstrap:management:%' ORDER BY created_at DESC LIMIT 12"),
  ]);
  const indexed = cursor.rows[0] ? Number(cursor.rows[0].block_number) : null;
  const blockers: string[] = [];
  if (!state.signer) blockers.push(state.configured ? "Operator wallet must be separate from owner, posting and fee wallets" : "Add a valid dedicated operator wallet through project Secrets");
  if (state.signer && getAddress(s.operator) !== state.signer.address) blockers.push("Owner must explicitly assign the dedicated operator on Elysium");
  if (balance !== null && balance < MANAGEMENT_POLICY.maxDailyExecutionGasWei) blockers.push("Fund the operator with at least 0.01 HYPE for execution gas on Elysium, not HyperEVM");
  if (!automationEnabled()) blockers.push("Automatic management remains disabled until explicitly approved");
  if (process.env.NODE_ENV !== "production") blockers.push("Public management runs only in production, not in the development preview");
  if (process.env.HYDRA_PERSISTENT_WORKER_APPROVED !== "true") blockers.push("Always on production hosting must be approved before automatic management can run");
  if (!publicReleaseEnabled()) blockers.push("Public posting and financial release remain disabled");
  if (indexed === null || indexed < s.block.number - 2_000) blockers.push("Confirmed transaction history must catch up");
  const transactions = (await Promise.all(recent.rows.map(row => getRelayRuntime().transaction(row.id)))).filter(x => x !== null);
  const p = MANAGEMENT_POLICY, limits = managementLimits(BigInt(s.totalAssetsHype));
  return { owner: state.owner, vault: state.vault, operator: s.operator, configuredOperator: state.configured,
    operatorBalanceWei: balance?.toString() ?? null, automationEnabled: automationEnabled(),
    publicEnabled: publicReleaseEnabled(), depositsOpen: s.depositsOpen, ready: blockers.length === 0, blockers,
    policy: { maxInvestmentWei: String(limits.maxInvestmentWei), maxDailyInvestmentWei: String(limits.maxDailyInvestmentWei),
      maxInvestmentBps: Number(p.maxInvestmentBps), maxDailyInvestmentBps: Number(p.maxDailyInvestmentBps),
      minInvestmentWei: String(p.minInvestmentWei), liquidityBufferBps: Number(p.liquidityBufferBps),
      lossBps: Number(p.lossBps), cooldownSeconds: p.cooldownSeconds, maxDailyExecutionGasWei: String(p.maxDailyExecutionGasWei) },
    platformFeesWei: s.accruedPlatformFeesHype, holderFeesWei: s.accruedHolderFundingHype,
    indexedThroughBlock: indexed, currentBlock: s.block.number, transactions };
}

export async function prepareManagementTransaction(action: HydraManagementAction): Promise<HydraManagementTransaction> {
  const state = await readManagementState(true);
  let data: string;
  if (action === "assign_operator") {
    if (!state.signer || !state.distinct) throw new RelayError("Configure a separate operator wallet first", "operator_missing");
    data = abi.encodeFunctionData("setOperator", [state.signer.address]);
  } else if (action === "open_deposits" || action === "close_deposits") {
    if (action === "open_deposits") {
      const status = await managementStatus();
      if (!status.ready) throw new RelayError(status.blockers.join(". "), "release_not_ready");
    }
    data = abi.encodeFunctionData("setDepositsOpen", [action === "open_deposits"]);
  } else data = abi.encodeFunctionData("claimFees", [action === "claim_holders"]);
  const transaction = await unsignedManagementTransaction(state.owner, state.vault, data);
  const intentId = keccak256(toUtf8Bytes(JSON.stringify({ action, from: transaction.from, to: transaction.to,
    nonce: transaction.nonce, value: transaction.value, data, chainId: transaction.chainId })));
  return { action, owner: state.owner, vault: state.vault, transaction, intentId };
}
export async function unsignedManagementTransaction(from: string, to: string, data: string) {
  const [nonce, price, estimate, balance] = await Promise.all([
    provider.getTransactionCount(from, "pending"), provider.send("eth_gasPrice", []) as Promise<string>,
    provider.estimateGas({ from, to, data, value: 0n }), provider.getBalance(from),
  ]);
  const gas = (estimate * 12n + 9n) / 10n, fee = BigInt(price) * 2n;
  if (gas <= 0n || gas > 10_000_000n || balance < gas * fee) throw new RelayError("Signer needs sufficient Elysium execution gas", "funds");
  return { from, to, data, value: "0x0", chainId: "0x1863d", nonce: toQuantity(nonce),
    gas: toQuantity(gas), maxFeePerGas: toQuantity(fee), maxPriorityFeePerGas: "0x0", type: "0x2" };
}

export async function prepareSignedManagement(raw: string) {
  const row = await getDeployment();
  const signer = operatorSigner();
  const plan = prepareManagementPlan(raw, row.manifest.inputs.owner, row.manifest.addresses.vault, signer?.address ?? null);
  const tx = Transaction.from(raw);
  const call = decodeManagementCall({ from: tx.from, to: tx.to, data: tx.data, value: tx.value },
    row.manifest.inputs.owner, row.manifest.addresses.vault, signer?.address ?? null);
  if ((call.operatorCall && (!automationEnabled() || !publicReleaseEnabled())) ||
    (call.action === "open_deposits" && !publicReleaseEnabled())) {
    throw new RelayError("Management release approval is not active", "management_disabled");
  }
  return plan;
}
export async function acceptsManagement(raw: string): Promise<boolean> {
  try {
    const plan = await prepareSignedManagement(raw);
    if (plan.action === "bootstrap:management:close_deposits" && !publicReleaseEnabled()) {
      const row = await getDeployment();
      const history = await pool.query<{ action: string; raw_transaction: string }>(
        "SELECT action,raw_transaction FROM hydra_relay_jobs WHERE account=$1 AND action LIKE 'bootstrap:test:%' AND status='landed'",
        [row.manifest.inputs.owner.toLowerCase()]);
      const completed = new Set(history.rows.filter(job =>
        Transaction.from(job.raw_transaction).to?.toLowerCase() === row.manifest.addresses.vault.toLowerCase()).map(job => job.action));
      if (completed.size < 5) return false; // Preserve the existing controlled test lane until its close lands.
    }
    return true;
  } catch { return false; }
}
export async function preflightSignedManagement(raw: string, client?: ManagementClient) {
  const plan = await prepareSignedManagement(raw), state = await readManagementState(true);
  const tx = Transaction.from(raw);
  const call = decodeManagementCall({ from: tx.from, to: tx.to, data: tx.data, value: tx.value },
    state.owner, state.vault, state.signer?.address ?? null);
  if (call.action === "assign_operator" && (!state.signer || !state.distinct)) throw new RelayError("Use a separate operator wallet", "operator_missing");
  if (call.action === "open_deposits" && !(await managementStatus()).ready) throw new RelayError("Public release is not ready", "release_not_ready");
  if (call.operatorCall) {
    assertOperatorReady(state);
    const usage = await serviceUsage(state.vault, plan.elysiumTransactionHash, client);
    if (usage.gas + tx.gasLimit * tx.maxFeePerGas! > MANAGEMENT_POLICY.maxDailyExecutionGasWei) {
      throw new RelayError("Operator execution gas budget is exhausted for this UTC day", "management_gas_budget");
    }
    const pending = await (client ?? pool).query("SELECT id FROM hydra_relay_jobs WHERE active=true AND id<>$1 LIMIT 1", [plan.elysiumTransactionHash]);
    if (pending.rowCount) throw new RelayError("Depositor and pending transactions take priority", "management_wait");
    if (call.action === "invest") {
      assertManagementInvestment(call.amount, { assets: BigInt(state.snapshot.totalAssetsHype),
        liquid: BigInt(state.snapshot.availableLiquidityHype), investedToday: usage.invested,
        lastInvestmentAt: usage.lastInvestmentAt, now: Math.floor(Date.now() / 1000) });
    }
  }
  const [nonce, code, price, balance, estimate] = await Promise.all([
    provider.getTransactionCount(tx.from!, "latest"), provider.getCode(tx.from!),
    provider.send("eth_gasPrice", []) as Promise<string>, provider.getBalance(tx.from!),
    provider.estimateGas({ from: tx.from!, to: tx.to!, data: tx.data, value: tx.value }),
  ]);
  if (nonce !== tx.nonce || code !== "0x") throw new RelayError("Management signer nonce is not ready", "nonce_not_ready");
  if (tx.maxFeePerGas! < BigInt(price) * 11n / 10n || tx.maxFeePerGas! > BigInt(price) * 20n ||
    balance < tx.gasLimit * tx.maxFeePerGas! || tx.gasLimit < estimate) {
    throw new RelayError("Refresh management fees and execution gas", "management_fees");
  }
  return plan;
}
export async function readManagementRpc(method: string, params: unknown[]) {
  if (!["eth_call", "eth_estimateGas"].includes(method)) return { handled: false };
  const call = params[0] as Record<string, unknown> | undefined;
  if (!call?.to) return { handled: false };
  const row = await getDeployment();
  try { decodeManagementCall(call, row.manifest.inputs.owner, row.manifest.addresses.vault, operatorSigner()?.address ?? null); }
  catch { return { handled: false }; }
  const tx = { from: String(call.from), to: row.manifest.addresses.vault,
    data: String(call.data ?? call.input), value: 0n, gasLimit: 10_000_000n };
  return { handled: true, result: method === "eth_call" ? await provider.call(tx) : toQuantity(await provider.estimateGas(tx)) };
}

export async function runAutomaticManagement(): Promise<void> {
  // No key is used and no transaction is signed before explicit activation.
  if (!automationEnabled() || !publicReleaseEnabled()) return;
  const client = await pool.connect();
  let locked = false;
  try {
    locked = (await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock(684593106) AS locked")).rows[0]!.locked;
    if (!locked) return;
    const state = await readManagementState(true);
    assertOperatorReady(state);
    const pending = await client.query("SELECT id FROM hydra_relay_jobs WHERE active=true LIMIT 1");
    if (pending.rowCount) return;
    const usage = await serviceUsage(state.vault);
    const amount = automaticInvestment({ assets: BigInt(state.snapshot.totalAssetsHype),
      liquid: BigInt(state.snapshot.availableLiquidityHype), investedToday: usage.invested,
      lastInvestmentAt: usage.lastInvestmentAt, now: Math.floor(Date.now() / 1000) });
    let data: string, action: ManagementAction;
    if (amount > 0n) {
      data = abi.encodeFunctionData("invest", [amount, amount * 97n / 100n]); action = "invest";
    } else if (BigInt(state.snapshot.accruedPlatformFeesHype) > 0n) {
      data = abi.encodeFunctionData("claimFees", [false]); action = "claim_platform";
    } else if (BigInt(state.snapshot.accruedHolderFundingHype) > 0n) {
      data = abi.encodeFunctionData("claimFees", [true]); action = "claim_holders";
    } else return;
    const tx = await unsignedManagementTransaction(state.signer!.address, state.vault, data);
    const maxCost = BigInt(tx.gas) * BigInt(tx.maxFeePerGas);
    if (usage.gas + maxCost > MANAGEMENT_POLICY.maxDailyExecutionGasWei) return;
    const economicValue = action === "invest" ? amount : BigInt(action === "claim_platform" ?
      state.snapshot.accruedPlatformFeesHype : state.snapshot.accruedHolderFundingHype);
    if (economicValue < maxCost * 5n) return; // Batch small balances rather than waste execution gas.
    const raw = await state.signer!.signTransaction({ from: tx.from, to: tx.to, data: tx.data, value: 0n,
      chainId: 99901, type: 2, nonce: Number(BigInt(tx.nonce)), gasLimit: BigInt(tx.gas),
      maxFeePerGas: BigInt(tx.maxFeePerGas), maxPriorityFeePerGas: 0n });
    await getRelayRuntime().submit(raw);
  } finally {
    if (locked) await client.query("SELECT pg_advisory_unlock(684593106)");
    client.release();
  }
}
