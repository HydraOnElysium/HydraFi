import { Interface, Transaction, concat, getAddress, type JsonRpcProvider, type TransactionResponse } from "ethers";
import type { pool as databasePool } from "@workspace/db";
import { readManualVaultProgress, type ManualDraft } from "@workspace/hydra-contracts/manual-deployment-plan";
import type { CompiledContracts } from "@workspace/hydra-contracts/deployment-plan";
import { ELYSIUM_CONFIRMATIONS, POSTING_CONFIRMATIONS, INBOX_ADDRESS, RelayError, withRelayLock } from "@workspace/hydra-relay";

type ReviewedDeployment = { id: string; owner: string; manifest: unknown; metadata: unknown };
type Observation = { id: string; jobId: string; action: string };
type Pool = typeof databasePool;
const inbox = new Interface(["function sendL2Message(bytes message) returns(uint256)"]);

function serialized(tx: TransactionResponse): string {
  const signed = Transaction.from({ type: tx.type, chainId: tx.chainId, nonce: tx.nonce,
    to: tx.to, data: tx.data, value: tx.value, gasLimit: tx.gasLimit,
    maxFeePerGas: tx.maxFeePerGas, maxPriorityFeePerGas: tx.maxPriorityFeePerGas,
    accessList: tx.accessList, signature: tx.signature });
  if (!signed.isSigned() || signed.hash !== tx.hash) throw new RelayError("Historical transaction signature does not match", "history_signature");
  return signed.serialized;
}

/**
 * Rebuild only pinned, public, finalized chain observations. This never signs,
 * deploys contracts, changes schema, copies private rows, or invents a gas budget.
 * A stale observation set fails closed rather than resetting the posting ledger.
 */
export async function restoreReviewedHistory(input: {
  pool: Pool; elysium: JsonRpcProvider; hyper: JsonRpcProvider; gasAddress: string;
  deployment: ReviewedDeployment; postings: Observation[];
  compiled: CompiledContracts;
}) {
  const { pool, elysium, hyper, deployment, postings } = input;
  const gas = getAddress(input.gasAddress);
  const [elysiumNetwork, hyperNetwork, l2Height, l1Height, nonce, pending] = await Promise.all([
    elysium.getNetwork(), hyper.getNetwork(), elysium.getBlockNumber(), hyper.getBlockNumber(),
    hyper.getTransactionCount(gas, "latest"), hyper.getTransactionCount(gas, "pending"),
  ]);
  if (elysiumNetwork.chainId !== 99901n || hyperNetwork.chainId !== 999n ||
    nonce !== postings.length || pending !== nonce) {
    throw new RelayError("The reviewed posting history is stale or another signer is active. Restore current history before release; do not reset the budget.", "history_stale");
  }
  const verifyObservation = async (observation: Observation, expectedNonce: number) => {
      const [posting, execution, postingReceipt, executionReceipt] = await Promise.all([
        hyper.getTransaction(observation.id), elysium.getTransaction(observation.jobId),
        hyper.getTransactionReceipt(observation.id), elysium.getTransactionReceipt(observation.jobId),
      ]);
      if (!posting || !execution || !postingReceipt || !executionReceipt) throw new RelayError("Reviewed chain history is unavailable", "history_unavailable");
      const raw = serialized(execution), postingRaw = serialized(posting);
      if (posting.type !== 2 || posting.chainId !== 999n || execution.type !== 2 || execution.chainId !== 99901n ||
        posting.hash.toLowerCase() !== observation.id.toLowerCase() || execution.hash.toLowerCase() !== observation.jobId.toLowerCase() ||
        postingReceipt.hash !== posting.hash || executionReceipt.hash !== execution.hash ||
        getAddress(posting.from) !== gas || getAddress(posting.to!) !== getAddress(INBOX_ADDRESS) ||
        posting.value !== 0n || posting.nonce !== expectedNonce ||
        posting.data.toLowerCase() !== inbox.encodeFunctionData("sendL2Message", [concat(["0x04", raw])]).toLowerCase() ||
        postingReceipt.status !== 1 || ![0, 1].includes(executionReceipt.status!) ||
        l1Height - postingReceipt.blockNumber + 1 < POSTING_CONFIRMATIONS ||
        l2Height - executionReceipt.blockNumber + 1 < ELYSIUM_CONFIRMATIONS) {
        throw new RelayError("Reviewed chain history failed its identity or finality checks", "history_integrity");
      }
      const [postingBlock, executionBlock] = await Promise.all([
        hyper.getBlock(postingReceipt.blockNumber), elysium.getBlock(executionReceipt.blockNumber),
      ]);
      const maximum = posting.gasLimit * posting.maxFeePerGas!;
      const paid = postingReceipt.gasUsed * postingReceipt.gasPrice;
      if (!postingBlock || !executionBlock || postingBlock.hash !== postingReceipt.blockHash ||
        executionBlock.hash !== executionReceipt.blockHash || paid > maximum || maximum <= 0n ||
        postingBlock.timestamp * 1000 > Date.now()) {
        throw new RelayError("Reviewed history is not canonical", "history_integrity");
      }
      return { observation, posting, execution, postingReceipt, executionReceipt, postingBlock, executionBlock, maximum, paid, raw, postingRaw };
  };
  const proofs: Awaited<ReturnType<typeof verifyObservation>>[] = [];
  for (let offset = 0; offset < postings.length; offset += 3) {
    proofs.push(...await Promise.all(postings.slice(offset, offset + 3).map((observation, index) => verifyObservation(observation, offset + index))));
  }
  if (await hyper.getTransactionCount(gas, "pending") !== nonce) throw new RelayError("Posting history changed during verification", "history_stale");
  const draft = deployment.manifest as ManualDraft;
  const transactionHashes = draft.steps.map(step => {
    const proof = proofs.find(p => p.execution.to === null && p.execution.from.toLowerCase() === deployment.owner &&
      p.execution.data.toLowerCase() === step.transaction.data.toLowerCase() &&
      BigInt(p.execution.nonce) === BigInt(step.transaction.nonce) && p.execution.value === 0n && p.executionReceipt.status === 1);
    if (!proof) throw new RelayError("The reviewed creation transaction is absent from canonical history", "history_creation");
    return proof.observation.jobId;
  });
  const confirmed = await readManualVaultProgress({ provider: elysium, compiled: input.compiled, draft, transactionHashes });
  if (confirmed.state !== "deployed") throw new RelayError("The existing vault failed its reviewed deployment checks", "history_deployment");
  await withRelayLock(pool, async client => {
    const existing = await client.query<{ id: string }>("SELECT id FROM hydra_relay_postings WHERE gas_account = $1", [gas.toLowerCase()]);
    const pendingJobs = await client.query("SELECT id FROM hydra_relay_jobs WHERE active = true LIMIT 1");
    if (pendingJobs.rowCount || existing.rows.some(row => !postings.some(p => p.id === row.id)) ||
      (existing.rows.length !== 0 && existing.rows.length !== postings.length)) {
      throw new RelayError("Existing history must be reconciled before restoring deployment metadata", "history_conflict");
    }
    if (existing.rows.length === 0) {
      for (const p of proofs) {
        await client.query(`INSERT INTO hydra_relay_jobs
          (id,account,elysium_nonce,raw_transaction,action,status,active,created_at,updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,false,$7,$7) ON CONFLICT (id) DO NOTHING`,
        [p.observation.jobId, p.execution.from.toLowerCase(), String(p.execution.nonce), p.raw, p.observation.action,
          p.executionReceipt.status === 1 ? "landed" : "execution_failed", new Date(p.executionBlock.timestamp * 1000)]);
        await client.query(`INSERT INTO hydra_relay_postings
          (id,job_id,gas_account,nonce,raw_transaction,max_cost_wei,status,receipt_status,actual_cost_wei,block_number,block_hash,block_time)
          VALUES ($1,$2,$3,$4,$5,$6,'confirmed',1,$7,$8,$9,$10)`,
        [p.observation.id, p.observation.jobId, gas.toLowerCase(), String(p.posting.nonce), p.postingRaw,
          String(p.maximum), String(p.paid), p.postingReceipt.blockNumber, p.postingBlock.hash, new Date(p.postingBlock.timestamp * 1000)]);
      }
    }
    await client.query(`INSERT INTO hydra_manual_deployments (id,owner,manifest,metadata)
      VALUES ($1,$2,$3::jsonb,$4::jsonb) ON CONFLICT (owner) DO NOTHING`,
    [deployment.id, deployment.owner, JSON.stringify(deployment.manifest), JSON.stringify(deployment.metadata)]);
  });
}
