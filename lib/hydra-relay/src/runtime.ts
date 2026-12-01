import { Wallet, Transaction, Interface, formatEther, getAddress, isHexString, keccak256, toQuantity, type JsonRpcProvider } from "ethers";
import type { Pool } from "pg";
import { enqueueJob, readBudget, withRelayLock, type PostingRow, type RelayJobRow } from "./ledger";
import { assertRelayCancellation } from "./cancellation";
import { POSTING_POLICY } from "./posting-budget.mjs";
import { prepareInboxPlan } from "./inbox-plan.mjs";
import { readVaultPortfolio } from "./portfolio.mjs";
import { VAULT_ABI, PROPORTIONAL_ACCOUNTING_MODEL, type RelayConfig } from "./networks";
import { RelayError, preflightUserTransaction, verifyVault } from "./preflight";
import { prepareNextPosting, reconcileExecutions, reconcilePostings, verifyPostingAccount } from "./poster";
import { forwardReadRpc } from "./rpc-reads";
import { GATEWAY_PROBE_RESULT, isGatewayProbe } from "./gateway-identity";
import { indexVaultEvents, readVaultActivity, readFeeCollections } from "./indexer";
import type { BootstrapAdapter } from "./bootstrap";

export interface RuntimeDependencies {
  pool: Pool;
  elysium: JsonRpcProvider;
  hyper: JsonRpcProvider;
  config: RelayConfig;
  privateKey?: string;
  bootstrap?: BootstrapAdapter;
}

export class RelayRuntime {
  get postingGasAddress(): string | null { return this.#signer?.address ?? null; }
  get reviewedVaultConfiguration(): Readonly<RelayConfig> { return { ...this.#deps.config }; }
  readVerifiedSummary() { return this.readSummary(); }
  #signer: Wallet | null = null;
  #running = false;
  #deps: RuntimeDependencies;
  #summaryRead: ReturnType<RelayRuntime["readSummary"]> | null = null;
  #summaryCache: { at: number; data: Awaited<ReturnType<RelayRuntime["readSummary"]>> } | null = null;
  constructor(deps: RuntimeDependencies) {
    const { privateKey, ...nonSigningDependencies } = deps;
    this.#deps = nonSigningDependencies;
    if (privateKey) {
      // Never propagate ethers key parsing errors: they can include the value.
      try { this.#signer = new Wallet(privateKey); } catch { this.#signer = null; }
    }
    // Keep sensitive values out of even accidental object serialization.
  }

  async status() {
    const { config, pool, elysium, hyper } = this.#deps;
    const budget = await readBudget(pool);
    const blockers: string[] = [];
    if (!config.enabled) blockers.push("Posting relay is not enabled");
    if (!config.releaseApproved) blockers.push("Financial release has not been approved");
    if (!config.vaultAddress || !config.vaultCodeHash) blockers.push("Reviewed vault deployment is not configured");
    if (config.vaultDeploymentBlock === null) blockers.push("Vault deployment block is not configured");
    if (!config.ownerAddress || !config.platformPayoutAddress) blockers.push("Approved vault owner and platform payout are not configured");
    if (!config.gasAddress) blockers.push("Dedicated gas account is not configured");
    if (!this.#signer) blockers.push("Dedicated gas signer is not connected");
    else if (this.#signer.address !== config.gasAddress) blockers.push("Gas signer does not match the approved account");
    let gasBalanceHype: string | null = null;
    let depositsOpen: boolean | null = null;
    if (config.gasAddress) {
      try {
        if ((await hyper.getNetwork()).chainId !== 999n) throw new Error("Wrong chain");
        const balance = await hyper.getBalance(config.gasAddress);
        gasBalanceHype = formatEther(balance);
        if (balance === 0n) blockers.push("Dedicated HyperEVM gas account is not funded");
      } catch { blockers.push("HyperEVM gas balance could not be verified"); }
    }
    if (config.vaultAddress && config.vaultCodeHash) {
      try {
        const vault = await verifyVault(elysium, config);
        depositsOpen = await vault.getFunction("depositsOpen")() as boolean;
        if (this.#signer && config.enabled && config.releaseApproved) {
          await verifyPostingAccount({ ...this.#deps, signer: this.#signer });
        }
      } catch { blockers.push("Vault deployment or gas account permissions could not be verified"); }
    }
    return {
      chainId: 99901, relayEnabled: config.enabled, ready: blockers.length === 0,
      blockers, dailyCapHype: POSTING_POLICY.dailyCapHype, resetTimezone: POSTING_POLICY.resetTimezone,
      gasAddress: config.gasAddress, gasBalanceHype, vaultAddress: config.vaultAddress, depositsOpen,
      budget: {
        day: budget.day, spentWei: budget.spentWei.toString(),
        reservedWei: budget.reservedWei.toString(), remainingWei: budget.remainingWei.toString(),
      },
    };
  }

  /** Register verified read access only. Never enables posting or financial release. */
  async registerReviewedDeployment(vaultAddress: string, vaultCodeHash: string, vaultDeploymentBlock: number) {
    if (!isHexString(vaultCodeHash, 32) || !Number.isSafeInteger(vaultDeploymentBlock) || vaultDeploymentBlock < 0) {
      throw new RelayError("Invalid reviewed deployment", "deployment_missing");
    }
    const config = this.#deps.config;
    const address = getAddress(vaultAddress);
    if (config.releaseApproved && config.vaultAddress && config.vaultAddress !== address) {
      throw new RelayError("An active vault cannot be silently replaced", "active_vault");
    }
    await verifyVault(this.#deps.elysium, { ...config, vaultAddress: address, vaultCodeHash, vaultDeploymentBlock });
    Object.assign(config, { vaultAddress: address, vaultCodeHash, vaultDeploymentBlock });
  }

  async summary() {
    if (this.#summaryCache && Date.now() - this.#summaryCache.at < 15_000 &&
      this.#summaryCache.data.vault === this.#deps.config.vaultAddress) return this.#summaryCache.data;
    this.#summaryRead ??= this.readSummary().then(data => {
      this.#summaryCache = { at: Date.now(), data };
      return data;
    }).finally(() => { this.#summaryRead = null; });
    return this.#summaryRead;
  }

  private async readSummary() {
    const provider = this.#deps.elysium, config = { ...this.#deps.config };
    if (!config.vaultAddress || !config.vaultCodeHash) throw new RelayError("No reviewed vault is configured", "deployment_missing");
    if ((await provider.getNetwork()).chainId !== 99901n) throw new RelayError("Wrong Elysium chain", "chain_mismatch");
    const latest = await provider.send("eth_getBlockByNumber", ["latest", false]);
    const number = Number(latest?.number), timestamp = Number(latest?.timestamp);
    if (!Number.isSafeInteger(number) || !Number.isSafeInteger(timestamp) || !isHexString(latest?.hash, 32)) {
      throw new RelayError("Canonical summary block unavailable", "upstream_rpc");
    }
    const tag = toQuantity(number), vault = config.vaultAddress;
    const code = await provider.send("eth_getCode", [vault, tag]);
    if (code === "0x" || keccak256(code).toLowerCase() !== config.vaultCodeHash.toLowerCase()) {
      throw new RelayError("Vault code does not match the reviewed deployment", "code_mismatch");
    }
    const abi = new Interface([...VAULT_ABI,
      "function holderFeeRecipient() view returns(address)", "function operator() view returns(address)"]);
    const names = ["accountingModel", "owner", "platformFeeRecipient", "depositsOpen",
      "quotePortfolio", "totalShares", "availableLiquidity", "platformFees", "holderFees",
      "holderFeeRecipient", "operator"];
    const results: unknown[] = [];
    // One verified network and block, rather than a zero account portfolio and
    // repeated implicit network checks for every getter. Bound upstream fanout.
    for (let index = 0; index < names.length; index += 4) {
      results.push(...await Promise.all(names.slice(index, index + 4).map(async name =>
        abi.decodeFunctionResult(name, await provider.send("eth_call", [
          { to: vault, data: abi.encodeFunctionData(name) }, tag,
        ]))[0])));
    }
    const [model, owner, platform, depositsOpen, assets, shares, liquid, platformFees, holderFees, holder, operator] = results;
    if (model !== PROPORTIONAL_ACCOUNTING_MODEL ||
      (config.ownerAddress && getAddress(String(owner)) !== config.ownerAddress) ||
      (config.platformPayoutAddress && getAddress(String(platform)) !== config.platformPayoutAddress)) {
      throw new RelayError("Vault identity does not match the approved deployment", "owner_mismatch");
    }
    if ((await provider.send("eth_getBlockByNumber", [tag, false]))?.hash !== latest.hash) {
      throw new RelayError("Vault summary block changed", "state_changed");
    }
    const collections = await readFeeCollections(this.#deps.pool, vault);
    return { ...collections, vault, chainId: 99901, block: { number, hash: latest.hash as string, timestamp },
      depositsOpen: Boolean(depositsOpen), totalAssetsHype: String(assets), totalShares: String(shares),
      availableLiquidityHype: String(liquid), accruedPlatformFeesHype: String(platformFees),
      accruedHolderFundingHype: String(holderFees), holderFeeRecipient: String(holder),
      platformFeeRecipient: String(platform), operator: String(operator), manualHolderDistribution: true };
  }

  async submit(raw: string): Promise<string> {
    const { config, pool, elysium } = this.#deps;
    const bootstrap = this.#deps.bootstrap;
    if (!bootstrap?.enabled) this.requireEnabled();
    let creation = false;
    try { creation = Transaction.from(raw).to === null; }
    catch { throw new RelayError("Invalid signed transaction", "invalid_transaction", -32602); }
    const ownerTest = !creation && bootstrap?.enabled &&
      (await bootstrap.acceptsOwnerTest?.(raw) === true || await bootstrap.acceptsRestrictedCall?.(raw) === true);
    const restricted = creation || ownerTest;
    if (restricted) {
      if (!bootstrap?.enabled) throw new RelayError("Owner deployment posting is disabled", "bootstrap_disabled");
    } else this.requireEnabled();
    if (!this.#signer) throw new RelayError("Gas signer is not connected", "signer_missing");
    let plan: ReturnType<typeof prepareInboxPlan>;
    try { plan = restricted ? await bootstrap!.prepare(raw) : prepareInboxPlan({ signedElysiumTransaction: raw, vaultAddress: config.vaultAddress }); }
    catch { throw new RelayError("Invalid signed vault transaction", "invalid_transaction", -32602); }
    if (plan.action === "deposit" && bootstrap?.publicDepositReady && !await bootstrap.publicDepositReady()) {
      throw new RelayError("New deposits are paused while automatic management is unavailable. Withdrawals are not paused by this check.", "deposits_paused");
    }
    await verifyPostingAccount({ ...this.#deps, signer: this.#signer });
    return enqueueJob(pool, {
      id: plan.elysiumTransactionHash, account: plan.account!.toLowerCase(),
      elysium_nonce: String(plan.elysiumNonce), raw_transaction: raw, action: plan.action,
    }, async client => {
      if (restricted) await bootstrap!.preflight(raw, client);
      else await preflightUserTransaction(elysium, config, raw, client, true);
    });
  }

  async portfolio(account: string) {
    const { config, elysium } = this.#deps;
    await verifyVault(elysium, config);
    return readVaultPortfolio({
      provider: elysium, vaultAddress: config.vaultAddress, account,
      abi: VAULT_ABI, expectedCodeHash: config.vaultCodeHash,
      expectedAccountingModel: PROPORTIONAL_ACCOUNTING_MODEL,
    });
  }

  async activity(account: string) {
    return readVaultActivity(this.#deps.pool, this.#deps.elysium, this.#deps.config, account);
  }

  async index(): Promise<boolean> {
    return indexVaultEvents(this.#deps.pool, this.#deps.elysium, this.#deps.config);
  }

  async transaction(hash: string) {
    if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw new RelayError("Invalid transaction hash", "invalid_hash", -32602);
    const result = await this.#deps.pool.query<RelayJobRow>("SELECT * FROM hydra_relay_jobs WHERE id = $1", [hash.toLowerCase()]);
    const job = result.rows[0];
    if (!job) return null;
    const postings = await this.#deps.pool.query<PostingRow & { receipt_status: number | null }>(
      "SELECT * FROM hydra_relay_postings WHERE job_id = $1 ORDER BY created_at DESC LIMIT 1", [job.id],
    );
    const posting = postings.rows[0];
    return {
      hash: job.id, account: job.account, action: job.action, status: job.status, errorCode: job.error_code,
      postingHash: posting?.id ?? null,
      postingConfirmed: posting?.status === "confirmed" && posting.receipt_status === 1,
      executionSucceeded: job.status === "landed" ? true : job.status === "execution_failed" ? false : null,
      canCancel: ["queued", "held"].includes(job.status) && !posting,
    };
  }

  async cancelUnposted(hash: string, account: string, expiresAt: number, signature: string) {
    try { assertRelayCancellation(hash, account, expiresAt, signature); }
    catch(error) { throw new RelayError(error instanceof Error ? error.message : "Invalid cancellation approval", "cancellation_invalid"); }
    return withRelayLock(this.#deps.pool, async client => {
      const found = await client.query<RelayJobRow>("SELECT * FROM hydra_relay_jobs WHERE id = $1 FOR UPDATE", [hash.toLowerCase()]);
      const job = found.rows[0];
      if (!job || getAddress(job.account) !== getAddress(account)) throw new RelayError("This wallet does not own the tracked transaction", "cancellation_signer");
      if (job.status === "cancelled") return { hash: job.id, status: "cancelled" };
      const postings = await client.query("SELECT id FROM hydra_relay_postings WHERE job_id = $1 LIMIT 1", [job.id]);
      if (!["queued", "held"].includes(job.status) || postings.rowCount) {
        throw new RelayError("Posting has already been reserved or sent. Its signature cannot be removed safely; wait for confirmation.", "cancellation_posted");
      }
      await client.query("UPDATE hydra_relay_jobs SET status = 'cancelled', active = false, error_code = NULL, updated_at = clock_timestamp() WHERE id = $1", [job.id]);
      return { hash: job.id, status: "cancelled" };
    });
  }

  async rpc(method: string, params: unknown[]): Promise<unknown> {
    if (method === "eth_call" && isGatewayProbe(params)) return GATEWAY_PROBE_RESULT;
    if (method === "hydra_relayIdentity") return { name: "HYDRA", chainId: 99901, version: 1 };
    if (method === "eth_sendRawTransaction") {
      if (params.length !== 1 || typeof params[0] !== "string") throw new RelayError("A signed transaction is required", "invalid_params", -32602);
      return this.submit(params[0]);
    }
    if (method === "eth_getTransactionCount" && params[1] === "pending") {
      if (typeof params[0] !== "string") throw new RelayError("Wallet address is required", "invalid_params", -32602);
      const account = getAddress(params[0]);
      let nonce = await this.#deps.elysium.getTransactionCount(account, "latest");
      const queued = await this.#deps.pool.query<{ elysium_nonce: string }>(
        "SELECT elysium_nonce FROM hydra_relay_jobs WHERE account = $1 AND active = true AND elysium_nonce >= $2 ORDER BY elysium_nonce",
        [account.toLowerCase(), String(nonce)],
      );
      for (const row of queued.rows) if (Number(row.elysium_nonce) === nonce) nonce++;
      return toQuantity(nonce);
    }
    if (this.#deps.bootstrap) {
      const result = await this.#deps.bootstrap.read(method, params);
      if (result.handled) return result.result;
    }
    return forwardReadRpc(this.#deps.elysium, this.#deps.config, method, params);
  }

  async tick(): Promise<void> {
    const publicEnabled = this.#deps.config.enabled && this.#deps.config.releaseApproved;
    if (this.#running || (!publicEnabled && !this.#deps.bootstrap?.enabled) || !this.#signer) return;
    this.#running = true;
    try {
      const deps = { ...this.#deps, signer: this.#signer };
      await verifyPostingAccount(deps);
      await reconcilePostings(deps);
      await reconcileExecutions(deps);
      const prepared = await prepareNextPosting(deps);
      // A new reservation is committed before this second pass can broadcast it.
      if (prepared) await reconcilePostings(deps);
    } finally { this.#running = false; }
  }

  private requireEnabled(): void {
    if (!this.#deps.config.enabled || !this.#deps.config.releaseApproved) {
      throw new RelayError("Vault delivery is not enabled for public transactions", "relay_disabled");
    }
  }
}
