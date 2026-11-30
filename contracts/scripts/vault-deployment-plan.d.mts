import type { InterfaceAbi, JsonRpcProvider } from "ethers";
export type Role = "strategy" | "holderRewards" | "vault";
export type CompiledContracts = Record<string, Record<string, { abi: InterfaceAbi; evm: { bytecode: { object: string } } }>>;
export interface DeploymentInputs {
  owner: string; operator: string; platform: string; holderToken: string; poolManager: string; registry: string;
  poolKeys: (string | number | bigint)[][]; startingNonce: string | number | bigint; publicationDelay: number; executionLossBps: number;
}
export interface DeploymentStep {
  role: Role; contractAddress: string; calldataHash: string;
  transaction: { from: string; to: null; chainId: string; nonce: string; value: string; data: string };
}
export interface DeploymentDraft {
  version: number; chainId: number; id: string; inputs: DeploymentInputs;
  addresses: Record<Role, string>; steps: DeploymentStep[]; depositsOpen: false; requiresOwnerApproval: true; broadcast: false;
}
export function buildVaultDeploymentDraft(options: DeploymentInputs & { compiled: CompiledContracts }): DeploymentDraft;
export function assertVaultDeploymentDraft(draft: DeploymentDraft, compiled: CompiledContracts): DeploymentDraft;
export function readVaultDeploymentProgress(options: {
  provider: JsonRpcProvider; compiled: CompiledContracts; draft: DeploymentDraft;
  transactionHashes?: string[]; confirmations?: number;
}): Promise<{
  state: "awaiting_signature" | "awaiting_confirmation" | "needs_rebuild" | "deployed";
  completedSteps: number; nextStep: DeploymentStep | null; reason?: string;
  codeHashes?: Partial<Record<Role, string>>; block?: { number: number; hash: string }; financialReady?: false;
}>;
