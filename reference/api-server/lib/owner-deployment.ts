import { Contract, Transaction, getAddress, toQuantity } from "ethers";
import compiledJson from "@workspace/hydra-contracts/compiled" with { type: "json" };
import type { CompiledContracts } from "@workspace/hydra-contracts/deployment-plan";
import { assertManualVaultDraft, buildManualVaultDraft, readManualVaultProgress,
  type ManualDraft } from "@workspace/hydra-contracts/manual-deployment-plan";
import { pool } from "@workspace/db";
import {
  RelayError, bootstrapHistory, checkBootstrapFees, prepareBootstrapPlan, withRelayLock,
  makeChainProvider, ELYSIUM_RPC, type BootstrapAdapter, type RelayJobRow,
} from "@workspace/hydra-relay";
import type { HydraOwnerDeployment } from "@workspace/api-zod";
import { getRelayRuntime } from "./hydra-relay";
import { acceptsOwnerTest, prepareSignedOwnerTest, preflightSignedOwnerTest, readOwnerTestRpc } from "./owner-test";
import { acceptsManagement, prepareSignedManagement, preflightSignedManagement, readManagementRpc, publicReleaseEnabled, managementStatus, operatorSigner } from "./vault-management";
import { logger } from "./logger";
import reviewedHistory from "../config/reviewed-vault-history.json" with { type: "json" };
import { restoreReviewedHistory } from "./reviewed-history";
import { HYPEREVM_RPC } from "@workspace/hydra-relay";
import { approvedPools, deploymentRoles, manualHolderFeeRecipient, protocol, protocolFingerprints } from "./owner-deployment-settings";

const compiled = compiledJson as unknown as CompiledContracts;
const elysium = makeChainProvider(ELYSIUM_RPC);
interface Metadata { replacedVault: string | null; fingerprints: Record<string, string> }
interface Stored { id: string; owner: string; manifest: ManualDraft; metadata: Metadata }
let loading: Promise<Stored> | null = null;

async function validateStored(row: Stored): Promise<Stored> {
  const roles = deploymentRoles();
  assertManualVaultDraft(row.manifest, compiled);
  const input = row.manifest.inputs;
  if (
    row.id !== row.manifest.id || row.owner !== roles.owner.toLowerCase() ||
    input.owner !== roles.owner || input.operator !== roles.owner || input.platform !== roles.platform ||
    input.holderFeeRecipient !== manualHolderFeeRecipient || input.executionLossBps !== 300 ||
    input.poolManager !== protocol.manager || input.registry !== protocol.registry ||
    input.poolKeys.length !== approvedPools.length ||
    input.poolKeys.some((key, index) => key[0] !== "0x0000000000000000000000000000000000000000" ||
      key[1] !== approvedPools[index]!.token || key[2] !== 0x800000 || key[3] !== 200 || key[4] !== protocol.hook)
  ) throw new RelayError("Saved deployment settings do not match the approved configuration", "deployment_settings");
  return row;
}

async function loadDeployment(): Promise<Stored> {
  const roles = deploymentRoles();
  const existing = await pool.query<Stored>("SELECT * FROM hydra_manual_deployments WHERE owner = $1", [roles.owner.toLowerCase()]);
  if (existing.rows[0]) return validateStored(existing.rows[0]);
  // A fresh database must not silently propose deploying another vault while
  // the already approved live vault still exists.
  if (await elysium.getCode("0x1837b6eA2E8432c04C0a6Bf2ddd6dD16f43988a9") !== "0x") {
    if (process.env.NODE_ENV === "production" && process.env.HYDRA_RELAY_GAS_ADDRESS) {
      const approved = await validateStored(reviewedHistory.deployment as unknown as Stored);
      await restoreReviewedHistory({ pool, elysium, hyper: makeChainProvider(HYPEREVM_RPC),
        gasAddress: process.env.HYDRA_RELAY_GAS_ADDRESS, deployment: approved, postings: reviewedHistory.postings, compiled });
      const restored = await pool.query<Stored>("SELECT * FROM hydra_manual_deployments WHERE owner = $1", [roles.owner.toLowerCase()]);
      if (restored.rows[0]) return validateStored(restored.rows[0]);
    }
    throw new RelayError("The approved live vault exists but its deployment record is missing. Restore the reviewed deployment history; do not create another vault.", "deployment_record_missing");
  }
  const legacy = await pool.query<{ manifest: { addresses: { vault: string } } }>(
    "SELECT manifest FROM hydra_deployments WHERE owner = $1", [roles.owner.toLowerCase()]);
  const replacedVault = legacy.rows[0]?.manifest.addresses.vault ?? null;
  if (replacedVault) {
    const old = new Contract(replacedVault, [
      "function depositsOpen() view returns(bool)", "function totalShares() view returns(uint256)",
    ], elysium);
    const [open, shares, balance] = await Promise.all([
      old.getFunction("depositsOpen")(), old.getFunction("totalShares")(), elysium.getBalance(replacedVault),
    ]);
    if (open || shares !== 0n || balance !== 0n) {
      throw new RelayError("The previous vault is not empty and closed. Stop for a funds review before replacement.", "previous_vault_funded");
    }
  }
  const head = await elysium.getBlock("latest");
  if (!head?.hash) throw new RelayError("Canonical Elysium state is unavailable", "upstream_rpc");
  const tag = { blockTag: head.number };
  const hookAbi = compiledJson["src/MontraProportionalStrategy.sol"]!.IMontraPoolHook!.abi;
  const hook = new Contract(protocol.hook, hookAbi, elysium);
  const keys = [];
  for (const item of approvedPools) {
    const key = await hook.getFunction("poolKey")(item.poolId, tag);
    if (getAddress(key.currency1 as string) !== item.token) throw new RelayError("Approved pool identity changed", "pool_identity");
    keys.push(Array.from(key) as (string | number | bigint)[]);
  }
  const [nonce, fingerprints] = await Promise.all([
    elysium.getTransactionCount(roles.owner, "pending"), protocolFingerprints(elysium, head.number),
  ]);
  const manifest = buildManualVaultDraft({
    compiled, owner: roles.owner, operator: roles.owner, platform: roles.platform,
    holderFeeRecipient: manualHolderFeeRecipient,
    poolManager: protocol.manager, registry: protocol.registry, poolKeys: keys, startingNonce: nonce,
    executionLossBps: 300,
  });
  // Constructor simulation enforces live pool eligibility; no unsigned draft
  // can silently substitute a different pool when a reviewed pool fails.
  await elysium.estimateGas({ ...manifest.steps[0]!.transaction, nonce: Number(manifest.steps[0]!.transaction.nonce) });
  if ((await elysium.getBlock(head.number))?.hash !== head.hash) throw new RelayError("Preparation block changed", "state_changed");
  const metadata: Metadata = { replacedVault, fingerprints };
  return withRelayLock(pool, async client => {
    await client.query(`INSERT INTO hydra_manual_deployments (id,owner,manifest,metadata)
      VALUES ($1,$2,$3::jsonb,$4::jsonb) ON CONFLICT (owner) DO NOTHING`,
    [manifest.id, roles.owner.toLowerCase(), JSON.stringify(manifest), JSON.stringify(metadata)]);
    const result = await client.query<Stored>("SELECT * FROM hydra_manual_deployments WHERE owner = $1", [roles.owner.toLowerCase()]);
    return validateStored(result.rows[0]!);
  });
}
export async function getDeployment() {
  loading ??= loadDeployment().finally(() => { loading = null; });
  return loading;
}

async function progress(row: Stored, excludeHash?: string) {
  const found = await pool.query<RelayJobRow>(`SELECT * FROM hydra_relay_jobs
    WHERE account = $1 AND action LIKE 'bootstrap:%' ORDER BY elysium_nonce`, [row.owner]);
  const { jobs, hashes } = bootstrapHistory(row.manifest.inputs.owner, row.manifest.steps, found.rows, excludeHash);
  const state = await readManualVaultProgress({ provider: elysium, compiled, draft: row.manifest, transactionHashes: hashes });
  const statuses = await Promise.all(jobs.map(job => job ? getRelayRuntime().transaction(job.id) : null));
  if (jobs.some(job => job?.status === "failed" || job?.status === "execution_failed")) {
    state.state = "needs_rebuild";
    state.nextStep = null;
    state.reason = "A deployment posting or execution failed. Stop and review before retrying.";
  }
  if (state.state !== "needs_rebuild" && statuses.some(status => status && !status.postingConfirmed)) {
    state.state = "awaiting_confirmation"; state.nextStep = null;
  }
  return { state, statuses, jobs };
}

async function checkProtocol(row: Stored) {
  const head = await elysium.getBlock("latest");
  if (!head?.hash) throw new RelayError("Canonical protocol state unavailable", "upstream_rpc");
  const hashes = await protocolFingerprints(elysium, head.number);
  if (Object.keys(hashes).some(key => hashes[key] !== row.metadata.fingerprints[key])) {
    throw new RelayError("Montra protocol identity changed; review required", "protocol_changed");
  }
}

export function createBootstrapAdapter(): BootstrapAdapter {
  const roles = deploymentRoles();
  const enabled = process.env.HYDRA_BOOTSTRAP_ENABLED === "true" || publicReleaseEnabled();
  return {
    enabled, roleAddresses: [roles.owner, roles.creator, roles.platform, manualHolderFeeRecipient, ...(operatorSigner() ? [operatorSigner()!.address] : [])],
    acceptsOwnerTest,
    acceptsRestrictedCall: acceptsManagement,
    async publicDepositReady() {
      try { return (await managementStatus()).ready; } catch { return false; }
    },
    async prepare(raw) {
      if (Transaction.from(raw).to !== null && await acceptsManagement(raw)) return prepareSignedManagement(raw);
      if (Transaction.from(raw).to !== null) return prepareSignedOwnerTest(raw);
      const row = await getDeployment();
      return prepareBootstrapPlan(raw, row.manifest.inputs.owner, row.manifest.steps);
    },
    async preflight(raw, client) {
      if (!enabled) throw new RelayError("Owner deployment posting is disabled", "bootstrap_disabled");
      if (Transaction.from(raw).to !== null && await acceptsManagement(raw)) return preflightSignedManagement(raw, client);
      if (Transaction.from(raw).to !== null) return preflightSignedOwnerTest(raw);
      const row = await getDeployment();
      const plan = prepareBootstrapPlan(raw, row.manifest.inputs.owner, row.manifest.steps);
      const { state } = await progress(row, plan.elysiumTransactionHash);
      if (state.state !== "awaiting_signature" || !state.nextStep ||
        BigInt(state.nextStep.transaction.nonce) !== BigInt(plan.elysiumNonce)) {
        throw new RelayError("Finish the previous deployment and wait for both chain confirmations", "deployment_order");
      }
      await checkProtocol(row);
      await checkBootstrapFees(elysium, raw);
      return plan;
    },
    async read(method, params) {
      if (method !== "eth_estimateGas" && method !== "eth_call") return { handled: false };
      const call = params[0] as Record<string, unknown> | undefined;
      if (!call) return { handled: false };
      if (call.to !== undefined && call.to !== null) {
        const management = await readManagementRpc(method, params);
        if (management.handled) return management;
        return readOwnerTestRpc(method, params);
      }
      const row = await getDeployment();
      const data = call.data ?? call.input;
      const step = row.manifest.steps.find(candidate => candidate.transaction.data === data);
      if (!step || typeof call.from !== "string" || getAddress(call.from) !== row.manifest.inputs.owner ||
        BigInt(String(call.value ?? "0")) !== 0n) {
        throw new RelayError("Only the reviewed owner contract creations can be simulated", "invalid_creation");
      }
      const tx = { from: row.manifest.inputs.owner, to: null, data: step.transaction.data, value: 0n, gasLimit: 10_000_000n };
      return { handled: true, result: method === "eth_call" ? await elysium.call(tx) : toQuantity(await elysium.estimateGas(tx)) };
    },
  };
}

let readRegistration: Promise<boolean> | null = null;
let registeredUntil = 0;
/** Only confirmed replacements become readable. Public transaction flags stay off. */
export async function syncVerifiedManualVault(): Promise<boolean> {
  if (Date.now() < registeredUntil) return true;
  readRegistration ??= (async () => {
    const row = await getDeployment();
    const jobs = await pool.query<{ count: string }>(`SELECT count(*) FROM hydra_relay_jobs
      WHERE account = $1 AND action LIKE 'bootstrap:%' AND elysium_nonce::numeric >= $2::numeric AND status = 'landed'`,
    [row.owner, row.manifest.inputs.startingNonce]);
    if (Number(jobs.rows[0]?.count) < row.manifest.steps.length) return false;
    const { state, statuses } = await progress(row);
    if (state.state !== "deployed" || statuses.some(status => !status?.postingConfirmed) ||
      !state.codeHashes?.vault || state.deploymentBlock === undefined) return false;
    await getRelayRuntime().registerReviewedDeployment(row.manifest.addresses.vault, state.codeHashes.vault, state.deploymentBlock);
    registeredUntil = Date.now() + 30_000;
    return true;
  })().finally(() => { readRegistration = null; });
  return readRegistration;
}

export async function ownerDeploymentStatus(): Promise<HydraOwnerDeployment> {
  const row = await getDeployment();
  const { state, statuses, jobs } = await progress(row);
  if (state.state === "deployed" && state.codeHashes?.vault && state.deploymentBlock !== undefined &&
    statuses.every(status => status?.postingConfirmed)) {
    await getRelayRuntime().registerReviewedDeployment(row.manifest.addresses.vault, state.codeHashes.vault, state.deploymentBlock);
    registeredUntil = Date.now() + 30_000;
  }
  const publicStatus = await getRelayRuntime().status();
  const blockers = publicStatus.blockers.filter(message => /gas|signer|HyperEVM/i.test(message));
  if (BigInt(publicStatus.budget.remainingWei) <= 6_000_000_000_000_000n) {
    blockers.push("Posting budget is exhausted or reserved for exits. Wait for the UTC reset.");
  }
  if (process.env.HYDRA_BOOTSTRAP_ENABLED !== "true") blockers.push("Owner deployment posting is disabled");
  if (state.state === "needs_rebuild") blockers.push(state.reason ?? "Deployment must be rebuilt and reviewed");
  let nextTransaction: HydraOwnerDeployment["nextTransaction"] = null;
  if (state.nextStep && blockers.length === 0) {
    try {
      await checkProtocol(row);
      const estimate = await elysium.estimateGas({ ...state.nextStep.transaction, nonce: Number(state.nextStep.transaction.nonce) });
      const fee = BigInt(await elysium.send("eth_gasPrice", []) as string) * 2n;
      const gas = (estimate * 12n + 9n) / 10n;
      if (gas > 10_000_000n || await elysium.getBalance(row.manifest.inputs.owner) < gas * fee) {
        blockers.push("Owner wallet needs more Elysium HYPE for the maximum deployment fee");
      } else nextTransaction = { ...state.nextStep.transaction, gas: toQuantity(gas),
        maxFeePerGas: toQuantity(fee), maxPriorityFeePerGas: "0x0", type: "0x2" };
    } catch (error) {
      const details = error as { code?: string; shortMessage?: string };
      logger.warn({ code: details?.code, message: details?.shortMessage }, "Owner deployment live checks failed");
      blockers.push(error instanceof RelayError ? error.message :
        details?.code === "CALL_EXCEPTION"
          ? "Live constructor simulation reverted. No transaction is available for signing."
          : "Live Elysium checks could not complete. Signing is paused until the next successful check.");
    }
  }
  return {
    planId: row.id, owner: row.manifest.inputs.owner, operator: row.manifest.inputs.operator,
    holderFeeRecipient: row.manifest.inputs.holderFeeRecipient, replacedVault: row.metadata.replacedVault,
    platform: row.manifest.inputs.platform,
    executionLossBps: row.manifest.inputs.executionLossBps, pools: approvedPools,
    addresses: row.manifest.addresses, stage: state.state, blockers, nextTransaction,
    steps: row.manifest.steps.map((step, index) => ({
      role: step.role, contractAddress: step.contractAddress, status: jobs[index]?.status ?? "not_started",
      transactionHash: jobs[index]?.id ?? null, postingHash: statuses[index]?.postingHash ?? null,
      postingConfirmed: statuses[index]?.postingConfirmed ?? false,
      executionSucceeded: statuses[index]?.executionSucceeded ?? null,
    })), requiresOwnerApproval: true, financialReady: false,
  };
}
