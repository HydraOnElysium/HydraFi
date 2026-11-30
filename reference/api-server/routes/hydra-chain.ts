import { Router, type IRouter, type Request, type Response } from "express";
import {
  CallHydraChainRpcBody, CallHydraChainRpcResponse,
  GetHydraChainPortfolioParams, GetHydraChainPortfolioResponse,
  GetHydraChainStatusResponse, GetHydraChainTransactionParams, GetHydraChainTransactionResponse,
  GetHydraChainActivityParams, GetHydraChainActivityResponse,
  GetHydraVaultSummaryResponse,
  CancelHydraChainTransactionParams, CancelHydraChainTransactionBody, CancelHydraChainTransactionResponse,
} from "@workspace/api-zod";
import { RelayError } from "@workspace/hydra-relay";
import { getRelayRuntime } from "../lib/hydra-relay";
import { syncVerifiedManualVault } from "../lib/owner-deployment";
import { managementStatus } from "../lib/vault-management";
import type { HydraChainStatus } from "@workspace/api-zod";

const router: IRouter = Router();
let statusCache: { until: number; value: HydraChainStatus } | undefined;
let statusRead: Promise<HydraChainStatus> | undefined;
function publicChainStatus(): Promise<HydraChainStatus> {
  // Shared display cache only. Signed calls and owner opening use fresh checks.
  if (statusCache && Date.now() < statusCache.until) return Promise.resolve(statusCache.value);
  statusRead ??= (async () => {
    await syncVerifiedManualVault();
    const status = await getRelayRuntime().status();
    let depositsReady = false;
    if (status.ready) {
      try { depositsReady = (await managementStatus()).ready; } catch { /* New deposits fail closed. */ }
    }
    const value = { ...status, depositsReady };
    statusCache = { value, until: Date.now() + 3_000 };
    return value;
  })().finally(() => { statusRead = undefined; });
  return statusRead;
}
// A bounded process limit also protects upstream RPC capacity. Financial limits
// and wallet queue limits are shared in PostgreSQL, not in this memory counter.
let bucketStarted = Date.now();
let bucketCount = 0;
function permitRequest(): boolean {
  if (Date.now() - bucketStarted >= 1_000) { bucketStarted = Date.now(); bucketCount = 0; }
  return ++bucketCount <= 40;
}
function unavailable(req: Request, res: Response, error: unknown): void {
  const reason = error instanceof RelayError ? error.reason : "chain_service_unavailable";
  req.log.warn({ reason }, "HYDRA chain request could not complete");
  res.status(503).json({
    error: error instanceof RelayError ? error.message : "The verified chain service is unavailable",
    reason,
  });
}
router.get("/hydra/chain/status", async (req, res): Promise<void> => {
  try {
    res.json(GetHydraChainStatusResponse.parse(await publicChainStatus()));
  }
  catch (error) { unavailable(req, res, error); }
});
router.get("/hydra/chain/summary", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const summary = await Promise.race([
        (async () => {
          if (!await syncVerifiedManualVault()) {
            throw new RelayError("The replacement vault is awaiting owner signatures and confirmations. Statistics are unavailable.", "deployment_pending");
          }
          return getRelayRuntime().summary();
        })(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new RelayError("Vault statistics timed out. Retry shortly; unavailable does not mean zero.", "upstream_timeout")), 8_000);
          timer.unref();
        }),
      ]);
      res.json(GetHydraVaultSummaryResponse.parse(summary));
    } finally { if (timer) clearTimeout(timer); }
  } catch (error) { unavailable(req, res, error); }
});
router.get("/hydra/chain/portfolio/:account", async (req, res): Promise<void> => {
  const parsed = GetHydraChainPortfolioParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid public wallet address" }); return; }
  try {
    if (!await syncVerifiedManualVault()) throw new RelayError("The replacement vault is not yet deployed", "deployment_pending");
    res.json(GetHydraChainPortfolioResponse.parse(await getRelayRuntime().portfolio(parsed.data.account)));
  }
  catch (error) { unavailable(req, res, error); }
});
router.get("/hydra/chain/transactions/:hash", async (req, res): Promise<void> => {
  const parsed = GetHydraChainTransactionParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid transaction hash" }); return; }
  try {
    const transaction = await getRelayRuntime().transaction(parsed.data.hash);
    if (!transaction) { res.status(404).json({ error: "No tracked transaction with this hash" }); return; }
    res.json(GetHydraChainTransactionResponse.parse(transaction));
  } catch (error) { unavailable(req, res, error); }
});
router.post("/hydra/chain/transactions/:hash/cancel", async (req, res): Promise<void> => {
  const path = CancelHydraChainTransactionParams.safeParse(req.params);
  const body = CancelHydraChainTransactionBody.safeParse(req.body);
  if (!path.success || !body.success) { res.status(400).json({ error: "A valid wallet signed cancellation is required" }); return; }
  if (!permitRequest()) { res.status(429).json({ error: "Gateway request limit reached" }); return; }
  try {
    const { account, expiresAt, signature } = body.data;
    res.json(CancelHydraChainTransactionResponse.parse(await getRelayRuntime().cancelUnposted(path.data.hash, account, expiresAt, signature)));
  } catch(error) {
    req.log.warn({ reason: error instanceof RelayError ? error.reason : "cancellation_unavailable" }, "HYDRA cancellation could not complete");
    res.status(error instanceof RelayError && error.reason === "cancellation_posted" ? 409 : 400)
      .json({ error: error instanceof RelayError ? error.message : "The transaction could not be removed. Check its current status before trying again." });
  }
});
router.get("/hydra/chain/activity/:account", async (req, res): Promise<void> => {
  const parsed = GetHydraChainActivityParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid public wallet address" }); return; }
  try {
    if (!await syncVerifiedManualVault()) throw new RelayError("The replacement vault is not yet deployed", "deployment_pending");
    res.json(GetHydraChainActivityResponse.parse(await getRelayRuntime().activity(parsed.data.account)));
  }
  catch (error) { unavailable(req, res, error); }
});
router.post("/hydra/chain/rpc", async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const body = CallHydraChainRpcBody.safeParse(req.body);
  if (!body.success) {
    res.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON RPC request" } });
    return;
  }
  const { id, method, params } = body.data;
  if (!permitRequest()) {
    res.json({ jsonrpc: "2.0", id, error: { code: -32005, message: "Gateway request limit reached" } });
    return;
  }
  try {
    const result = await getRelayRuntime().rpc(method, params ?? []);
    res.json(CallHydraChainRpcResponse.parse({ jsonrpc: "2.0", id, result }));
  } catch (error) {
    const known = error instanceof RelayError;
    res.json(CallHydraChainRpcResponse.parse({
      jsonrpc: "2.0", id,
      error: {
        code: known ? error.rpcCode : -32000,
        message: known ? error.message : "The gateway could not complete this request",
        data: { reason: known ? error.reason : "gateway_unavailable" },
      },
    }));
  }
});
export default router;
