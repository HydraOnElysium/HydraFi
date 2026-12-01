import type { JsonRpcProvider } from "ethers";
import type { CompiledContracts, DeploymentStep } from "./vault-deployment-plan.mjs";
export interface ManualInputs {
  owner: string; operator: string; platform: string; holderFeeRecipient: string; poolManager: string; registry: string;
  poolKeys: (string | number | bigint)[][]; startingNonce: string | number | bigint; executionLossBps: number;
}
export interface ManualDraft {
  version: 2; mode: "manual"; chainId: number; id: string; inputs: ManualInputs;
  addresses: { strategy: string; vault: string }; steps: DeploymentStep[];
  depositsOpen: false; requiresOwnerApproval: true; broadcast: false;
}
export function buildManualVaultDraft(options: ManualInputs & { compiled: CompiledContracts }): ManualDraft;
export function assertManualVaultDraft(draft: ManualDraft, compiled: CompiledContracts): ManualDraft;
export function readManualVaultProgress(options: {
  provider: JsonRpcProvider; compiled: CompiledContracts; draft: ManualDraft; transactionHashes?: string[]; confirmations?: number;
}): Promise<{
  state: "awaiting_signature" | "awaiting_confirmation" | "needs_rebuild" | "deployed";
  completedSteps: number; nextStep: DeploymentStep | null; reason?: string;
  codeHashes?: Partial<Record<"strategy" | "vault", string>>;
  block?: { number: number; hash: string }; deploymentBlock?: number; depositsOpen?: boolean; financialReady?: false;
}>;
