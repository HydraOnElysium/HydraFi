import { useEffect, useState, type ReactNode } from "react";
import { formatEther, formatUnits } from "ethers";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, RefreshCw, Wallet } from "lucide-react";
import {
  useGetHydraOwnerTest, getGetHydraOwnerTestQueryKey, usePrepareHydraOwnerTest,
  type HydraOwnerTestAction, type HydraOwnerTestTransaction, type HydraOwnerTestStep,
} from "@workspace/api-client-react";
import { useWallet } from "@/hooks/use-wallet";
import { sendOwnerTestStep, decodeTestCall, checkTestCall, TEST_OWNER, TEST_VAULT, type DecodedTestCall } from "@/lib/owner-test";
import { SHARE_DECIMALS, txUrl, addressUrl, sameAddress, shortHash, errorText } from "@/lib/vault-chain";

const sec = "border-t hairline py-5 md:py-7 min-w-0";
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const ORDER: HydraOwnerTestAction[] = ["open", "deposit", "invest", "withdraw", "close"];
const LABEL: Record<HydraOwnerTestAction, string> = {
  open: "Open deposits", deposit: "Deposit 0.001 HYPE", invest: "Invest 0.0001 HYPE",
  withdraw: "Withdraw all owner shares", close: "Close deposits",
};
const DETAIL: Record<HydraOwnerTestAction, string> = {
  open: "Value 0. Opens deposits on chain. Anyone could deposit directly to the contract while open, even though the HYDRA public interface and public relay stay disabled.",
  deposit: "Sends at most 0.001 HYPE from the owner wallet, once.",
  invest: "Value 0. Moves 0.0001 HYPE of vault funds into the four approved pools with a 3% maximum value loss bound.",
  withdraw: "Value 0. Redeems all owner shares with a minimum return of about 99% of the current net quote, shown exactly in the review. Slippage and trading fees may reduce the amount returned.",
  close: "Value 0. Closes deposits on chain again.",
};
const PHASE: Record<string, string> = { ready: "Ready", awaiting_confirmation: "Awaiting confirmation", needs_review: "Needs review", complete: "Complete" };

function Notice({ tone = "info", children, testId }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode; testId?: string }) {
  const c = tone === "error" ? "border-destructive/50" : tone === "warn" ? "border-accent/40" : tone === "ok" ? "border-primary/40" : "hairline";
  return <div role={tone === "error" ? "alert" : "status"} className={`border-l-2 pl-4 py-2 text-[14.5px] ${c} animate-in fade-in duration-300`} data-testid={testId}>{children}</div>;
}
function Row({ k, children, testId }: { k: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-[15px]">
      <dt className="text-muted-foreground">{k}</dt><dd className="text-right break-all" data-testid={testId}>{children}</dd>
    </div>
  );
}
const hype = (wei: string) => { try { return `${formatEther(BigInt(wei))} HYPE`; } catch { return wei; } };

function StepLine({ action, step, index, isNext }: { action: HydraOwnerTestAction; step?: HydraOwnerTestStep; index: number; isNext: boolean }) {
  const done = !!step && step.executionSucceeded === true && step.postingConfirmed;
  return (
    <li className={`border-l-2 pl-4 py-2 transition-colors duration-300 ${done ? "border-primary/70" : isNext ? "border-accent/70" : "hairline"}`} data-testid={`row-test-step-${action}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`h-7 w-7 rounded-full grid place-items-center text-[13px] font-semibold ${done ? "bg-primary text-primary-foreground" : "bg-secondary"}`}>{done ? <Check className="h-4 w-4" /> : index + 1}</span>
          <span className="font-display-sm text-xl">{LABEL[action]}</span>
        </div>
        <span className="chip" data-testid={`status-test-step-${action}`}>{step?.status ?? "not started"}</span>
      </div>
      <p className="mt-2 text-[14px] text-muted-foreground">{DETAIL[action]}</p>
      <dl className="mt-2 divide-y divide-border">
        <Row k="Elysium transaction" testId={`text-test-tx-${action}`}>
          {step?.transactionHash ? <a href={txUrl(step.transactionHash)} target="_blank" rel="noreferrer" className="mono text-primary link-u">{shortHash(step.transactionHash)}</a> : <span className="text-muted-foreground italic">Not signed</span>}
        </Row>
        <Row k="HyperEVM posting" testId={`text-test-posting-${action}`}>
          {step?.postingHash ? <span className="mono">{shortHash(step.postingHash)}{step.postingConfirmed ? ", confirmed" : ", awaiting confirmation"}</span> : <span className="text-muted-foreground italic">Not posted</span>}
        </Row>
        <Row k="Elysium execution" testId={`text-test-exec-${action}`}>
          {step?.executionSucceeded === true ? <span className="text-primary">Succeeded</span> : step?.executionSucceeded === false ? <span className="text-destructive">Failed</span> : <span className="text-muted-foreground italic">Unknown</span>}
        </Row>
      </dl>
    </li>
  );
}

const shares = (v: bigint) => `${formatUnits(v, SHARE_DECIMALS)} shares (${v.toString()} raw)`;
function CallArgs({ c }: { c: DecodedTestCall }) {
  return (
    <dl className="mt-2 divide-y divide-border" data-testid="list-test-decoded">
      {c.kind === "setDepositsOpen" && <Row k="setDepositsOpen" testId="text-test-arg-open">{c.open ? "true, opens deposits" : "false, closes deposits"}</Row>}
      {c.kind === "deposit" && <Row k="Target shares" testId="text-test-arg-shares">{shares(c.shares)}</Row>}
      {c.kind === "invest" && <>
        <Row k="Investment amount" testId="text-test-arg-amount">{formatEther(c.amount)} HYPE</Row>
        <Row k="Minimum asset value" testId="text-test-arg-min">{formatEther(c.minValue)} HYPE</Row>
      </>}
      {c.kind === "redeem" && <>
        <Row k="Shares redeemed" testId="text-test-arg-shares">{shares(c.shares)}</Row>
        <Row k="Minimum HYPE returned" testId="text-test-arg-min">{formatEther(c.minHype)} HYPE</Row>
      </>}
    </dl>
  );
}

export function OwnerLiveTest() {
  const q = useGetHydraOwnerTest({ query: { queryKey: getGetHydraOwnerTestQueryKey(), refetchInterval: 10000, retry: false } });
  const prep = usePrepareHydraOwnerTest();
  const w = useWallet();
  const qc = useQueryClient();
  const [prepared, setPrepared] = useState<HydraOwnerTestTransaction | null>(null);
  const [ack, setAck] = useState(false);
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lastHash, setLastHash] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<HydraOwnerTestAction | null>(null);
  const s = q.data;
  useEffect(() => {
    if (s?.phase === "complete") { setErr(null); setPrepared(null); setAck(false); }
  }, [s?.phase]);

  const reset = () => { setPrepared(null); setAck(false); };
  useEffect(() => { setPrepared(null); setAck(false); setErr(null); }, [w.account, s?.nextAction, s?.phase]);

  const ownerOk = !!s && sameAddress(s.owner, TEST_OWNER) && sameAddress(s.vault, TEST_VAULT);
  const isOwner = !!w.account && sameAddress(w.account, TEST_OWNER);
  const locked = !s || !ownerOk || s.publicRelayEnabled || !isOwner || !w.active || pending || prep.isPending;
  let decoded: DecodedTestCall | null = null;
  let decodeErr: string | null = null;
  if (prepared) { try { decoded = decodeTestCall(prepared.transaction.data); } catch (e) { decodeErr = errorText(e); } }
  const prepared_ok = !!prepared && sameAddress(prepared.owner, TEST_OWNER) && sameAddress(prepared.vault, TEST_VAULT)
    && sameAddress(prepared.transaction.from, TEST_OWNER) && sameAddress(prepared.transaction.to, TEST_VAULT) && !!decoded && checkTestCall(prepared.action, decoded, BigInt(prepared.transaction.value));

  const available: HydraOwnerTestAction[] = [];
  if (s && s.phase !== "complete") {
    if (s.nextAction) available.push(s.nextAction);
    if (s.ownerShares !== "0" && !available.includes("withdraw")) available.push("withdraw");
    if (s.depositsOpen && !available.includes("close")) available.push("close");
  }

  const prepare = async (action: HydraOwnerTestAction) => {
    if (locked) return;
    reset(); setErr(null);
    try { setPrepared(await prep.mutateAsync({ data: { action } })); }
    catch (e) { setErr(errorText(e)); }
  };

  const sign = async () => {
    if (!prepared || !ack || locked || !prepared_ok || !w.active || !w.account) return;
    const provider = w.active.provider, account = w.account, p = prepared;
    setPending(true); setErr(null);
    try {
      setLastHash(await sendOwnerTestStep(provider, account, p.action, p));
      setLastAction(p.action);
      setPrepared(null);
    } catch (e) {
      const code = (e as { code?: unknown })?.code;
      setErr(code === 4001 ? "You rejected the request in your wallet. Nothing was sent." : errorText(e));
    } finally {
      setPending(false); setAck(false);
      await qc.invalidateQueries({ queryKey: getGetHydraOwnerTestQueryKey() });
    }
  };

  const nextIdx = s?.nextAction ? ORDER.indexOf(s.nextAction) : -1;
  const tx = prepared?.transaction;

  return (
    <section className={sec} aria-labelledby="live-test-title" data-testid="panel-live-test">
      <div className="eyebrow">Approved controlled live test</div>
      <h2 id="live-test-title" className="font-display-sm text-3xl mt-2">Verify the vault with real funds</h2>
      <p className="mt-3 max-w-2xl text-[15px]">Five steps, each signed separately by the owner and each waiting for both HyperEVM posting and Elysium execution before the next. Real funds are at risk. Slippage and trading fees may reduce what comes back, and gas is paid on top. A successful test is not public release approval and is not proof of profit. No token is created and no token holding is required.</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => q.refetch()} disabled={q.isFetching} className={`btn-ghost ${focus} disabled:opacity-50`} data-testid="button-test-refresh">
          <RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} />Refresh
        </button>
        {s && <span className="chip" data-testid="status-test-phase">{PHASE[s.phase] ?? s.phase}</span>}
        {s && <span className="chip" data-testid="status-test-deposits">{s.depositsOpen ? "Deposits open on chain" : "Deposits closed"}</span>}
      </div>

      {q.isLoading ? (
        <div className="mt-6 space-y-3"><div className="h-5 w-full animate-pulse rounded-md bg-secondary/70" /><div className="h-5 w-2/3 animate-pulse rounded-md bg-secondary/70" /></div>
      ) : !s ? (
        <div className="mt-6"><Notice tone="error" testId="text-test-load-error">
          The test status could not be read{q.error ? `: ${errorText(q.error)}` : "."}
          <button type="button" onClick={() => q.refetch()} className={`ml-2 font-semibold text-primary link-u ${focus}`} data-testid="button-test-retry">Retry</button>
        </Notice></div>
      ) : (
        <div className="mt-6 space-y-6">
          {!ownerOk && <Notice tone="error" testId="text-test-owner-mismatch">The server reports owner {s.owner} and vault {s.vault}, which do not match the approved owner and vault. All actions are disabled.</Notice>}
          {s.publicRelayEnabled && <Notice tone="error" testId="text-test-relay-on">The public relay is enabled. This controlled test is only for a closed release, so preparation is disabled.</Notice>}
          {s.depositsOpen && !s.publicRelayEnabled && s.phase !== "complete" && <Notice tone="warn" testId="text-test-open-warning">Deposits are open on chain. Anyone can deposit directly to the contract right now, even though the HYDRA public interface and public relay remain off. Close deposits when the test ends.</Notice>}

          <dl className="border-t hairline divide-y divide-border">
            <Row k="Owner" testId="text-test-owner"><a href={addressUrl(s.owner)} target="_blank" rel="noreferrer" className="mono text-[14px] link-u">{s.owner}</a></Row>
            <Row k="Vault" testId="text-test-vault"><a href={addressUrl(s.vault)} target="_blank" rel="noreferrer" className="mono text-[14px] link-u">{s.vault}</a></Row>
            <Row k="Maximum deposit" testId="text-test-max-deposit">{hype(s.maxDepositWei)}</Row>
            <Row k="Investment" testId="text-test-investment">{hype(s.investmentWei)}</Row>
            <Row k="Owner shares" testId="text-test-owner-shares"><span className="mono">{s.ownerShares}</span></Row>
            <Row k="Total shares" testId="text-test-total-shares"><span className="mono">{s.totalShares}</span></Row>
          </dl>

          <ol className="space-y-3">
            {ORDER.map((a, i) => <StepLine key={a} action={a} index={i} isNext={i === nextIdx} step={s.steps.find((x) => x.action === a)} />)}
          </ol>

          {s.blockers.length > 0 && <Notice tone="warn" testId="list-test-blockers">
            <div className="font-semibold">The next step is blocked</div>
            <ul className="list-disc pl-5 mt-1 space-y-0.5">{s.blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>
          </Notice>}
          {s.phase === "awaiting_confirmation" && <Notice testId="text-test-waiting">The last signed step is awaiting posting and execution confirmation.</Notice>}
          {s.phase === "complete" && <Notice tone="ok" testId="text-test-complete">All five steps are confirmed. This verifies mechanics only. It is not public release approval and not proof of profit.</Notice>}

          <div className="border-t hairline pt-5">
            <div className="eyebrow">Owner wallet</div>
            <div className="mt-3">
              {w.account && w.active ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0"><Wallet className="h-4 w-4 shrink-0" /><span className="mono text-[14px] break-all" data-testid="text-test-account">{w.account}</span></div>
                  <button type="button" onClick={w.disconnect} className={`btn-ghost ${focus}`} data-testid="button-test-disconnect">Disconnect</button>
                </div>
              ) : !w.discovered ? (
                <div className="h-11 w-40 animate-pulse rounded-full bg-secondary/70" />
              ) : w.wallets.length === 0 ? (
                <Notice tone="warn" testId="text-test-no-wallet">No browser wallet was found. Install one from its official source and reload.</Notice>
              ) : (
                <div className="flex flex-wrap gap-3" role="group" aria-label="Choose a wallet">
                  {w.wallets.map((x) => (
                    <button key={x.id} type="button" onClick={() => w.connect(x)} disabled={!!w.connecting} className={`btn-ghost ${focus} disabled:opacity-50`} data-testid={`button-test-connect-${x.id}`}>
                      {w.connecting === x.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}{w.connecting === x.id ? "Check your wallet" : x.name}
                    </button>
                  ))}
                </div>
              )}
              {w.error && <div className="mt-3"><Notice tone="error">{w.error}</Notice></div>}
              {w.account && !isOwner && <div className="mt-3"><Notice tone="error" testId="text-test-wrong-account">This wallet is not the approved owner. Switch to {TEST_OWNER}.</Notice></div>}
              <p className="mt-3 text-[13.5px] text-muted-foreground">HYDRA never asks for a recovery phrase or private key and never signs on its own.</p>
            </div>
          </div>

          {!s.publicRelayEnabled && ownerOk && available.length > 0 && (
            <div>
              <div className="eyebrow">Prepare</div>
              <div className="mt-3 flex flex-wrap gap-3">
                {available.map((a) => (
                  <button key={a} type="button" onClick={() => prepare(a)} disabled={locked}
                    className={`${a === s.nextAction ? "btn-primary" : "btn-ghost"} ${focus} disabled:opacity-45 disabled:cursor-not-allowed`} data-testid={`button-prepare-${a}`}>
                    {prep.isPending && prep.variables?.data.action === a && <Loader2 className="h-4 w-4 animate-spin" />}
                    {a === s.nextAction ? `Prepare: ${LABEL[a]}` : `Recovery: ${LABEL[a]}`}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[13.5px] text-muted-foreground">Recovery options appear while deposits are open or the owner holds shares. The server decides whether each is allowed.</p>
            </div>
          )}

          {prepared && tx && (
            <div className="border-t hairline pt-5 animate-in fade-in slide-in-from-bottom-1 duration-300" data-testid="panel-test-review">
              <div className="eyebrow">Review prepared intent</div>
              <h3 className="font-display-sm text-2xl mt-2">{LABEL[prepared.action]}</h3>
              <dl className="mt-3 divide-y divide-border">
                <Row k="Intent" testId="text-test-intent"><span className="mono text-[13.5px]">{prepared.intentId}</span></Row>
                <Row k="From" testId="text-test-from"><span className="mono text-[13.5px]">{tx.from}</span></Row>
                <Row k="To" testId="text-test-to"><span className="mono text-[13.5px]">{tx.to}</span></Row>
                <Row k="Value" testId="text-test-value">{hype(tx.value)}</Row>
                <Row k="Nonce" testId="text-test-nonce">{BigInt(tx.nonce).toString()}</Row>
                <Row k="Gas limit">{BigInt(tx.gas).toString()}</Row>
                <Row k="Estimated maximum gas fee" testId="text-test-gasfee">{formatEther(BigInt(tx.gas) * BigInt(tx.maxFeePerGas))} HYPE</Row>
              </dl>
              <div className="mt-4 eyebrow">Decoded call</div>
              {decoded ? <CallArgs c={decoded} /> : <Notice tone="error" testId="text-test-decode-error">The calldata could not be decoded{decodeErr ? `: ${decodeErr}` : "."}</Notice>}
              {!prepared_ok && <div className="mt-3"><Notice tone="error" testId="text-test-prepared-mismatch">The prepared transaction does not match the approved owner, vault, call and value for this step. Signing is disabled.</Notice></div>}
              <label className="mt-4 flex gap-3 items-start text-[14.5px] cursor-pointer">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} disabled={locked || !prepared_ok}
                  className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" data-testid="checkbox-test-ack" />
                <span className="min-w-0 [overflow-wrap:anywhere]">For this one signature I approve {LABEL[prepared.action].toLowerCase()} on vault {prepared.vault}. {DETAIL[prepared.action]} I understand real funds are at risk, gas is additional, and this is not public release approval.</span>
              </label>
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" onClick={sign} disabled={!ack || locked || !prepared_ok} className={`btn-primary ${focus} disabled:opacity-45 disabled:cursor-not-allowed`} data-testid="button-test-sign">
                  {pending && <Loader2 className="h-4 w-4 animate-spin" />}{pending ? "Confirm in your wallet" : "Sign in wallet"}
                </button>
                <button type="button" onClick={reset} disabled={pending} className={`btn-ghost ${focus} disabled:opacity-50`} data-testid="button-test-discard">Discard</button>
              </div>
            </div>
          )}

          {err && s.phase !== "complete" && <Notice tone="error" testId="text-test-error">{err}</Notice>}
          {s.phase === "complete" && <Notice tone="ok" testId="text-test-complete-bottom">All five live test transactions are confirmed on both chains, including withdrawal and closing deposits. No more signatures are required for this test. Any public opening is a separate owner action above.</Notice>}
          {lastHash && <Notice tone="ok" testId="text-test-sent">{lastAction ? LABEL[lastAction] : "Previous step"} submitted: <a href={txUrl(lastHash)} target="_blank" rel="noreferrer" className="mono text-primary link-u">{shortHash(lastHash)}</a>. Posting and execution are confirmed separately above.</Notice>}
        </div>
      )}
    </section>
  );
}
