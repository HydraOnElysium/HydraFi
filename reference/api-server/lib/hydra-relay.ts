import { pool } from "@workspace/db";
import { ELYSIUM_RPC, HYPEREVM_RPC, RelayError, RelayRuntime, makeChainProvider, readRelayConfig } from "@workspace/hydra-relay";
import { logger } from "./logger";
import { createBootstrapAdapter } from "./owner-deployment";
import { runAutomaticManagement, publicReleaseEnabled } from "./vault-management";

let runtime: RelayRuntime | undefined;
export function getRelayRuntime(): RelayRuntime {
  runtime ??= new RelayRuntime({
    pool,
    config: readRelayConfig({ ...process.env,
      HYDRA_RELAY_ENABLED: String(publicReleaseEnabled()), HYDRA_RELEASE_APPROVED: String(publicReleaseEnabled()) }),
    elysium: makeChainProvider(ELYSIUM_RPC),
    hyper: makeChainProvider(HYPEREVM_RPC),
    privateKey: process.env.HYDRA_RELAY_PRIVATE_KEY,
    bootstrap: createBootstrapAdapter(),
  });
  return runtime;
}

export function startRelayWorker(): () => void {
  if (process.env.HYDRA_RELAY_ENABLED !== "true") {
    logger.info("HYDRA posting relay is disabled");
  }
  const worker = getRelayRuntime();
  let indexing = false;
  let managing = false;
  const tick = () => {
    void worker.tick().catch(error => {
      // Never log raw signed bytes, credentials or key parsing error objects.
      logger.warn({ reason: error instanceof RelayError ? error.reason : "worker_unavailable" }, "HYDRA posting worker paused");
    });
  };
  const timer = setInterval(tick, 5_000);
  const indexTimer = setInterval(() => {
    if (indexing) return;
    indexing = true;
    void (async () => {
      // Catch up a new production index without a long fixed wait per page.
      // Keep ranges bounded and stop immediately on a provider failure.
      for (let page = 0; page < 5; page++) if (!await worker.index()) break;
    })().catch(error => {
      logger.warn({ reason: "indexer_unavailable",
        detail: error instanceof Error ? error.message.slice(0, 240) : "Index read failed" }, "HYDRA event indexing paused");
    }).finally(() => { indexing = false; });
  }, 15_000);
  const managerTimer = setInterval(() => {
    if (managing) return;
    managing = true;
    void runAutomaticManagement().catch(error => {
      logger.warn({ reason: error instanceof RelayError ? error.reason : "management_unavailable" }, "HYDRA automatic management paused");
    }).finally(() => { managing = false; });
  }, 60_000);
  timer.unref();
  indexTimer.unref();
  managerTimer.unref();
  tick();
  return () => { clearInterval(timer); clearInterval(indexTimer); clearInterval(managerTimer); };
}
