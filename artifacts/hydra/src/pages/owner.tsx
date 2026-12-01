import { useEffect, useState, type ReactNode } from "react";
import { formatEther } from "ethers";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, ExternalLink, Loader2, RefreshCw, Wallet } from "lucide-react";
import {
  useGetHydraOwnerDeployment, getGetHydraOwnerDeploymentQueryKey,
  type HydraOwnerDeployment, type HydraDeploymentStep,
} from "@workspace/api-client-react";
import { useWallet } from "@/hooks/use-wallet";
import { OwnerLiveTest } from "@/components/owner-live-test";
import { OwnerManagement } from "@/components/owner-management";
import { sendOwnerDeployment } from "@/lib/owner-deployment";
import { txUrl, addressUrl, sameAddress, shortHash, errorText } from "@/lib/vault-chain";

const card = "border-t hairline py-5 md:py-7 min-w-0";
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function Notice({ tone = "info", children, testId }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode; testId?: string }) {
  const c = tone === "error" ? "border-destructive/50"
    : tone === "warn" ? "border-accent/40" : tone === "ok" ? "border-primary/40" : "hairline";
  return <div role={tone === "error" ? "alert" : "status"} className={`border-l-2 pl-4 py-2 text-[14.5px] ${c} animate-in fade-in duration-300`} data-testid={testId}>{children}</div>;
}
function Skel({ className = "" }: { className?: string }) { return <div className={`animate-pulse rounded-md bg-secondary/70 ${className}`} />; }
function Row({ k, children, testId }: { k: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-[15px]">
      <dt className="text-muted-foreground">{k}</dt><dd className="text-right break-all" data-testid={testId}>{children}</dd>
    </div>
  );
}
function Addr({ a, testId }: { a: string; testId?: string }) {
  return <a href={addressUrl(a)} target="_blank" rel="noreferrer" className="mono text-[14px] link-u break-all" data-testid={testId}>{a}</a>;
}

const ROLE_LABEL: Record<string, string> = { strategy: "Strategy", vault: "Vault" };
const HOLDER_FEE_WALLET = "0x00439157cA8a6948Ab5cca4512c9591A1109bC91";
const STAGE_LABEL: Record<string, string> = {
  awaiting_signature: "Awaiting owner signature",
  awaiting_confirmation: "Awaiting confirmation",
  needs_rebuild: "Draft needs rebuild",
  deployed: "Contracts deployed",
};


function StepCard({ step, index, isNext }: { step: HydraDeploymentStep; index: number; isNext: boolean }) {
  const exec = step.executionSucceeded;
  const done = exec === true && step.postingConfirmed;
  return (
    <li className={`border-l-2 pl-4 py-2 transition-colors duration-300 ${done ? "border-primary/70" : isNext ? "border-accent/70" : "hairline"}`} data-testid={`card-step-${step.role}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`h-7 w-7 rounded-full grid place-items-center text-[13px] font-semibold ${done ? "bg-primary text-primary-foreground" : "bg-secondary"}`}>
            {done ? <Check className="h-4 w-4" /> : index + 1}
          </span>
          <span className="font-display-sm text-xl">Create {ROLE_LABEL[step.role] ?? step.role}</span>
        </div>
        <span className="chip" data-testid={`status-step-${step.role}`}>{step.status}</span>
      </div>
      <dl className="mt-3 divide-y divide-border">
        <Row k="Predicted contract"><span className="mono text-[13.5px]">{step.contractAddress}</span></Row>
        <Row k="Elysium transaction" testId={`text-step-tx-${step.role}`}>
          {step.transactionHash ? <a href={txUrl(step.transactionHash)} target="_blank" rel="noreferrer" className="mono text-primary link-u">{shortHash(step.transactionHash)}</a> : <span className="text-muted-foreground italic">Not signed</span>}
        </Row>
        <Row k="HyperEVM posting" testId={`text-step-posting-${step.role}`}>
          {step.postingHash ? <span className="mono">{shortHash(step.postingHash)}{step.postingConfirmed ? ", confirmed" : ", awaiting confirmation"}</span> : <span className="text-muted-foreground italic">Not posted</span>}
        </Row>
        <Row k="Elysium execution" testId={`text-step-exec-${step.role}`}>
          {exec === true ? <span className="text-primary">Succeeded</span> : exec === false ? <span className="text-destructive">Failed</span> : <span className="text-muted-foreground italic">Unknown</span>}
        </Row>
      </dl>
    </li>
  );
}

function SignPanel({ d }: { d: HydraOwnerDeployment }) {
  const w = useWallet();
  const qc = useQueryClient();
  const [ack, setAck] = useState(false);
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lastHash, setLastHash] = useState<string | null>(null);

  useEffect(() => { setAck(false); setErr(null); }, [w.account, d.planId]);

  const isOwner = !!w.account && sameAddress(w.account, d.owner);
  const walletOk = sameAddress(d.holderFeeRecipient, HOLDER_FEE_WALLET);
  const canSign = walletOk && d.executionLossBps === 300 && isOwner && ack && !pending && d.stage === "awaiting_signature" && !!d.nextTransaction && d.blockers.length === 0 && !!w.active;

  const sign = async () => {
    if (!canSign || !w.active || !w.account) return;
    const provider = w.active.provider, account = w.account, planId = d.planId;
    setPending(true); setErr(null);
    try {
      const hash = await sendOwnerDeployment(provider, account, planId);
      setLastHash(hash);
      setAck(false);
      await qc.invalidateQueries({ queryKey: getGetHydraOwnerDeploymentQueryKey() });
    } catch (e) {
      const code = (e as { code?: unknown })?.code;
      setErr(code === 4001 ? "You rejected the request in your wallet. Nothing was sent." : errorText(e));
    } finally { setPending(false); setAck(false); }
  };

  return (
    <section className={card} aria-labelledby="sign-title" data-testid="panel-sign">
      <div className="eyebrow">Owner approval</div>
      <h2 id="sign-title" className="font-display-sm text-2xl mt-2">Sign the next creation step</h2>
      <p className="mt-2 text-[14.5px] text-muted-foreground">Only the exact owner wallet may sign. Gas wallets cannot approve. Nothing is sent until you click and confirm in your wallet. HYDRA never asks for a recovery phrase or private key.</p>

      <div className="mt-5">
        {w.account && w.active ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Wallet className="h-4 w-4 shrink-0" />
              <span className="mono text-[14px] break-all" data-testid="text-account">{w.account}</span>
            </div>
            <button type="button" onClick={w.disconnect} className={`btn-ghost ${focus}`} data-testid="button-disconnect">Disconnect</button>
          </div>
        ) : !w.discovered ? (
          <div className="flex gap-3"><Skel className="h-11 w-40 rounded-full" /><Skel className="h-11 w-40 rounded-full" /></div>
        ) : w.wallets.length === 0 ? (
          <Notice tone="warn" testId="panel-no-wallet">No browser wallet was found. Install one from its official source and reload.</Notice>
        ) : (
          <div className="flex flex-wrap gap-3" role="group" aria-label="Choose a wallet">
            {w.wallets.map((x) => (
              <button key={x.id} type="button" onClick={() => w.connect(x)} disabled={!!w.connecting}
                className={`btn-ghost ${focus} disabled:opacity-50`} data-testid={`button-connect-${x.id}`}>
                {w.connecting === x.id ? <Loader2 className="h-4 w-4 animate-spin" /> : x.icon ? <img src={x.icon} alt="" className="h-5 w-5 rounded" /> : <Wallet className="h-4 w-4" />}
                {w.connecting === x.id ? "Check your wallet" : x.name}
              </button>
            ))}
          </div>
        )}
        {w.error && <div className="mt-3"><Notice tone="error" testId="text-wallet-error">{w.error}</Notice></div>}
      </div>

      {w.account && !isOwner && (
        <div className="mt-4"><Notice tone="error" testId="text-wrong-account">
          This wallet is not the owner. Switch your wallet to {d.owner}.
        </Notice></div>
      )}
      {d.blockers.length > 0 && (
        <div className="mt-4"><Notice tone="warn" testId="list-blockers">
          <div className="font-semibold">Signing is blocked</div>
          <ul className="list-disc pl-5 mt-1 space-y-0.5">{d.blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>
        </Notice></div>
      )}
      {d.stage !== "awaiting_signature" && d.stage !== "deployed" && (
        <div className="mt-4"><Notice testId="text-stage-wait">{d.stage === "awaiting_confirmation" ? "The last signed step is awaiting posting and execution. The next step unlocks once the server confirms it." : "The server draft must be rebuilt before any further signature."}</Notice></div>
      )}

      {d.stage === "awaiting_signature" && d.nextTransaction && (
        <div className="mt-5 border-t hairline pt-4 animate-in fade-in slide-in-from-bottom-1 duration-300" data-testid="panel-next-tx">
          <dl className="divide-y divide-border">
            <Row k="From">{d.nextTransaction.from}</Row>
            <Row k="To">Contract creation</Row>
            <Row k="Chain">{d.nextTransaction.chainId}</Row>
            <Row k="Nonce">{d.nextTransaction.nonce}</Row>
            <Row k="Value" testId="text-next-value">{d.nextTransaction.value}</Row>
            <Row k="Gas limit">{d.nextTransaction.gas}</Row>
            <Row k="Estimated maximum gas cost">{formatEther(BigInt(d.nextTransaction.gas) * BigInt(d.nextTransaction.maxFeePerGas))} HYPE</Row>
          </dl>
          <label className="mt-4 flex gap-3 items-start text-[14.5px] cursor-pointer">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} disabled={!isOwner}
              className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" data-testid="checkbox-ack" />
            <span className="min-w-0 [overflow-wrap:anywhere]">For this signature only, I approve the basket, the holder fee wallet {d.holderFeeRecipient} which receives 30% of the 10% qualifying performance fee for manual holder distribution and never deposit capital, initial operator {d.operator}, and the maximum execution loss bound of {(d.executionLossBps / 100).toFixed(2)}%. These are fixed by deployment. The owner can change the operator separately. Gas estimates refresh; review the final fee in your wallet.</span>
          </label>
          <div className="mt-4">
            <button type="button" onClick={sign} disabled={!canSign} className={`btn-primary justify-center ${focus} disabled:opacity-45 disabled:cursor-not-allowed`} data-testid="button-sign-next">
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}{pending ? "Confirm in your wallet" : "Sign next step"}
            </button>
          </div>
        </div>
      )}

      {!walletOk && <div className="mt-4"><Notice tone="error" testId="text-holder-wallet-mismatch">The draft holder fee wallet does not match the expected {HOLDER_FEE_WALLET}. Signing is disabled.</Notice></div>}
      {d.executionLossBps !== 300 && <div className="mt-4"><Notice tone="warn" testId="text-loss-mismatch">The draft execution loss bound is {(d.executionLossBps / 100).toFixed(2)}%, not the expected 3.00%. Review carefully.</Notice></div>}
      {err && <div className="mt-4"><Notice tone="error" testId="text-sign-error">{err}</Notice></div>}
      {lastHash && <div className="mt-4"><Notice tone="ok" testId="text-sign-sent">
        Submitted <a href={txUrl(lastHash)} target="_blank" rel="noreferrer" className="mono text-primary link-u">{shortHash(lastHash)}</a>. Progress is recorded by the server; posting and execution are confirmed separately.
      </Notice></div>}
    </section>
  );
}

export default function OwnerPage() {
  const q = useGetHydraOwnerDeployment({ query: {
    queryKey: getGetHydraOwnerDeploymentQueryKey(),
    refetchInterval: (query) => query.state.data?.stage === "deployed" ? 60000 : 5000,
    refetchOnWindowFocus: false,
  } });
  const d = q.data;
  const nextIdx = d ? d.steps.findIndex((s) => s.executionSucceeded !== true || !s.postingConfirmed) : -1;

  return (
    <div className="mx-auto max-w-5xl px-5 md:px-8 py-12 md:py-16 relative">
      <div className="rise">
        <div className="eyebrow">HYDRA owner</div>
        <h1 className="font-display carved-headline mt-3">Vault owner controls</h1>
        <p className="lede mt-4 max-w-2xl">{d?.stage === "deployed"
          ? "Your existing strategy and vault are confirmed. Review management, fee collection and test history below. No further deployment signatures are required."
          : "Review the recorded deployment and transaction status below. Only the exact owner wallet may approve an action. Nothing is sent until you sign in your wallet."}</p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => q.refetch()} disabled={q.isFetching} className={`btn-ghost ${focus} disabled:opacity-50`} data-testid="button-refresh">
            <RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} />Refresh
          </button>
          {d && <span className="chip" data-testid="status-stage">{STAGE_LABEL[d.stage] ?? d.stage}</span>}
        </div>
      </div>

      <div className="mt-10 space-y-6">
        {q.isLoading ? (
          <div className={card}><Skel className="h-7 w-56" /><Skel className="h-5 w-full mt-5" /><Skel className="h-5 w-full mt-3" /><Skel className="h-5 w-2/3 mt-3" /></div>
        ) : !d ? (
          <Notice tone="error" testId="text-load-error">
            The deployment draft could not be read{q.error ? `: ${errorText(q.error)}` : "."}
            <button type="button" onClick={() => q.refetch()} className={`ml-2 font-semibold text-primary link-u ${focus}`} data-testid="button-retry">Retry</button>
          </Notice>
        ) : (
          <div className="space-y-6 animate-in fade-in duration-500">
            {d.stage === "deployed" ? (
              <Notice tone="ok" testId="text-deployed">
                <div className="font-semibold flex items-center gap-2"><Check className="h-4 w-4 text-primary" />Both contracts are deployed</div>
                <p className="mt-1">Deployment checks establish the existing addresses and roles, not deposit availability. The management and release controls below show current readiness. Public deposits require a separate owner opening transaction.</p>
              </Notice>
            ) : (
              <Notice tone="warn"><div className="flex gap-2"><AlertTriangle className="h-4 w-4 mt-1 shrink-0" /><span>Not deployed. Do not treat any address below as live until the server reports the deployed stage. Never send HYPE to predicted contract addresses.</span></div></Notice>
            )}

            {d.replacedVault && (
              <section className={card} aria-labelledby="old-title" data-testid="panel-replaced-vault">
                <h2 id="old-title" className="font-display-sm text-2xl">Retired vault</h2>
                <p className="mt-2 text-[15px]">This deployment replaces <Addr a={d.replacedVault} testId="text-replaced-vault" />. It is retired. Do not fund it. Its history is kept and is not deleted.</p>
              </section>
            )}
            <div className="grid md:grid-cols-2 gap-6">
              <section className={card} aria-labelledby="roles-title" data-testid="panel-roles">
                <h2 id="roles-title" className="font-display-sm text-2xl">Roles</h2>
                <dl className="mt-4 border-t hairline divide-y divide-border">
                  <Row k="Owner (signs)" testId="text-owner"><Addr a={d.owner} /></Row>
                  <Row k="Operator" testId="text-operator"><Addr a={d.operator} /></Row>
                  <Row k="Platform" testId="text-platform"><Addr a={d.platform} /></Row>
                  <Row k="Holder fee wallet" testId="text-holder-wallet"><Addr a={d.holderFeeRecipient} /></Row>
                  <Row k="Requires owner approval">{d.requiresOwnerApproval ? "Yes" : "No"}</Row>
                </dl>
                <p className="mt-3 text-[13.5px] text-muted-foreground">The 10% fee on qualifying performance splits 70% to the platform and 30% to the holder fee wallet, which distributes manually. It is never deposit capital.</p>
              </section>

              <section className={card} aria-labelledby="cfg-title" data-testid="panel-config">
                <h2 id="cfg-title" className="font-display-sm text-2xl">Constructor settings</h2>
                <dl className="mt-4 border-t hairline divide-y divide-border">
                  <Row k="Maximum execution loss" testId="text-loss">{(d.executionLossBps / 100).toFixed(2)}% ({d.executionLossBps} bps)</Row>
                  <Row k="Plan" testId="text-plan"><span className="mono text-[13.5px]">{d.planId}</span></Row>
                  <Row k="Strategy (predicted)"><span className="mono text-[13.5px]">{d.addresses.strategy}</span></Row>
                  <Row k="Vault (predicted)"><span className="mono text-[13.5px]">{d.addresses.vault}</span></Row>
                </dl>
              </section>
            </div>

            <section className={card} aria-labelledby="basket-title" data-testid="panel-basket">
              <h2 id="basket-title" className="font-display-sm text-2xl">Approved basket</h2>
              <p className="mt-1 text-[14.5px] text-muted-foreground">Immutable once the strategy is created. No pool can be added or removed later.</p>
              <ul className="mt-4 divide-y divide-border border-t hairline">
                {d.pools.map((p) => (
                  <li key={p.poolId} className="py-3 flex flex-wrap items-baseline justify-between gap-2" data-testid={`row-pool-${p.poolId}`}>
                    <span className="font-semibold">{p.symbol}</span>
                    <span className="text-[13.5px] text-muted-foreground">Pool <span className="mono">{shortHash(p.poolId)}</span> · token <a href={addressUrl(p.token)} target="_blank" rel="noreferrer" className="mono link-u inline-flex items-center gap-1">{shortHash(p.token)}<ExternalLink className="h-3 w-3" /></a></span>
                  </li>
                ))}
              </ul>
            </section>

            <section className={card} aria-labelledby="steps-title" data-testid="panel-steps">
              <h2 id="steps-title" className="font-display-sm text-2xl">Creation steps</h2>
              <p className="mt-1 text-[14.5px] text-muted-foreground">Two steps: strategy, then vault. Posting to HyperEVM and execution on Elysium are separate. Both must be confirmed before continuing. Do not send other transactions from the owner wallet between these two steps. Keep the prepared nonce and fee settings.</p>
              <ol className="mt-4 space-y-3">
                {d.steps.map((s, i) => <StepCard key={s.role} step={s} index={i} isNext={i === nextIdx && d.stage !== "deployed"} />)}
              </ol>
            </section>

            {d.stage !== "deployed" && <SignPanel d={d} />}
            {d.stage === "deployed" && <><OwnerManagement /><OwnerLiveTest /></>}
          </div>
        )}
      </div>
    </div>
  );
}
