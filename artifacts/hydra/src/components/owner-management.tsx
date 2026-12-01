import { useEffect, useState } from "react";
import { formatEther } from "ethers";
import {
  useGetHydraManagement, usePrepareHydraManagement, type HydraManagementAction,
  type HydraManagementTransaction,
} from "@workspace/api-client-react";
import { useWallet } from "@/hooks/use-wallet";
import { errorText, shortHash, sameAddress, txUrl } from "@/lib/vault-chain";
import { sendManagementReview, validateManagementReview } from "@/lib/owner-management";

const label: Record<HydraManagementAction, string> = {
  assign_operator: "Assign dedicated operator", open_deposits: "Open public deposits",
  close_deposits: "Close deposits", claim_platform: "Collect platform fees", claim_holders: "Fund holder payout wallet",
};
const hype = (x: string) => `${formatEther(BigInt(x))} HYPE`;
export function OwnerManagement() {
  const q = useGetHydraManagement({ query: { refetchInterval: 15000, retry: false } });
  const prep = usePrepareHydraManagement(), w = useWallet(), s = q.data;
  const [review, setReview] = useState<HydraManagementTransaction | null>(null);
  const [ack, setAck] = useState(false), [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submission, setSubmission] = useState<{ hash: string; action: HydraManagementAction } | null>(null);
  useEffect(() => { setReview(null); setAck(false); setError(null); },
    [w.account, s?.configuredOperator, s?.operator, s?.depositsOpen]);
  const waiting = !!s?.transactions.some(tx => ["queued", "reserved", "posted", "held"].includes(tx.status));
  const isOwner = !!s && sameAddress(w.account, s.owner);
  const locked = !isOwner || pending || prep.isPending || waiting;
  const validReview = !!review && !!s && validateManagementReview(review, s.configuredOperator);
  const confirmed = !!submission && !!s?.transactions.some(tx => tx.hash === submission.hash && tx.postingConfirmed && tx.executionSucceeded);
  const prepare = async (action: HydraManagementAction) => {
    setReview(null); setAck(false); setError(null);
    try { setReview(await prep.mutateAsync({ data: { action } })); }
    catch (e) { setError(errorText(e)); await q.refetch(); }
  };
  const sign = async () => {
    if (!review || !ack || locked || !s || !w.active || !w.account) return;
    const p = review;
    setPending(true); setError(null);
    try {
      const hash = await sendManagementReview(w.active.provider, w.account, p, s.configuredOperator);
      setSubmission({ hash, action: p.action }); setReview(null);
    }
    catch (e) { setError(errorText(e)); }
    finally { setAck(false); setPending(false); await q.refetch(); }
  };
  return <section className="border-t hairline py-8 min-w-0" data-testid="panel-owner-management">
    <div className="eyebrow">Public vault management</div>
    <h2 className="font-display-sm text-3xl mt-2">Management and release controls</h2>
    <p className="mt-3 text-muted-foreground">No token holding is required for vault deposits. Execution is on Elysium. The dedicated operator uses its own Elysium gas; the separate posting wallet sponsors HyperEVM transport.</p>
    <button className="btn-ghost mt-4" onClick={() => q.refetch()} disabled={q.isFetching}>Refresh management status</button>
    {!s ? <p role="status" className="mt-4">{q.isLoading ? "Reading verified management state…" : `Management unavailable: ${errorText(q.error)}`}</p> : <>
      <dl className="mt-5 divide-y divide-border text-[14px]">
        {[
          ["Automation", s.automationEnabled ? "Enabled by configuration" : "Disabled"],
          ["Public release", s.publicEnabled ? "Enabled" : "Disabled"],
          ["Deposits", s.depositsOpen ? "Open on chain" : "Closed"],
          ["Current operator", s.operator], ["Dedicated operator", s.configuredOperator ?? "Not configured"],
          ["Operator Elysium gas", s.operatorBalanceWei === null ? "Not configured" : hype(s.operatorBalanceWei)],
          ["Customer deposit amount cap", "None configured"],
          ["Maximum investment per transaction", `${s.policy.maxInvestmentBps / 100}% of current vault assets (${hype(s.policy.maxInvestmentWei)} currently)`],
          ["Investment budget per UTC day", `${s.policy.maxDailyInvestmentBps / 100}% of current vault assets (${hype(s.policy.maxDailyInvestmentWei)} currently)`],
          ["Liquid reserve target", `${s.policy.liquidityBufferBps / 100}%`],
          ["Minimum interval", `${s.policy.cooldownSeconds / 60} minutes`],
          ["Execution loss bound", `${s.policy.lossBps / 100}%`],
          ["Operator execution gas limit per UTC day", hype(s.policy.maxDailyExecutionGasWei)],
          ["Accrued platform fees", hype(s.platformFeesWei)],
          ["Accrued holder funding", hype(s.holderFeesWei)],
          ["Confirmed history indexed through", s.indexedThroughBlock?.toLocaleString() ?? "Not yet indexed"],
        ].map(([k, v]) => <div key={k} className="py-3 flex flex-wrap justify-between gap-2"><dt>{k}</dt><dd className="mono break-all text-right">{v}</dd></div>)}
      </dl>
      <p className="mt-4 text-sm text-muted-foreground">Investment budgets scale with the vault, not with an individual depositor. They are recalculated from current assets; investments already allocated or pending this UTC day count against the daily budget. New investments also preserve the liquid reserve. The manager leaves some planning headroom for price changes. These service limits do not cap how much a customer may deposit and are not enforced by the operator role itself. The owner can replace the operator or close deposits. Small balances remain in HYPE until investment and execution cost thresholds are met. The existing strategy basket and contract loss protection remain unchanged.</p>
      {q.error && <p role="status" className="mt-3 text-sm text-muted-foreground">The latest refresh failed. The last verified snapshot is still shown. Preparing an action checks the server again.</p>}
      {s.blockers.length > 0 && <ul className="mt-4 border-l-2 border-accent/40 pl-4 space-y-2" data-testid="text-management-blockers">{s.blockers.map(b => <li key={b}>{b}</li>)}</ul>}
      {!isOwner && <div className="mt-5"><p>Connect the exact vault owner to prepare an action.</p><div className="flex flex-wrap gap-3 mt-3">{w.wallets.map(x =>
        <button className="btn-ghost" key={x.id} onClick={() => w.connect(x)} disabled={!!w.connecting}>{x.name}</button>)}</div></div>}
      <div className="flex flex-wrap gap-3 mt-6">
        <button className="btn-ghost disabled:opacity-40" disabled={locked || !s.configuredOperator || sameAddress(s.operator, s.configuredOperator)} onClick={() => prepare("assign_operator")}>Assign dedicated operator</button>
        <button className="btn-primary disabled:opacity-40" disabled={locked || !s.ready || s.depositsOpen} onClick={() => prepare("open_deposits")}>Prepare public opening</button>
        <button className="btn-ghost disabled:opacity-40" disabled={locked || !s.depositsOpen} onClick={() => prepare("close_deposits")}>Close deposits</button>
        <button className="btn-ghost disabled:opacity-40" disabled={locked || s.platformFeesWei === "0"} onClick={() => prepare("claim_platform")}>Collect platform fees</button>
        <button className="btn-ghost disabled:opacity-40" disabled={locked || s.holderFeesWei === "0"} onClick={() => prepare("claim_holders")}>Fund holder payout wallet</button>
      </div>
      <p className="text-sm text-muted-foreground mt-3">Collected fees go only to the existing platform and manual holder payout wallets. Funding the holder wallet is not evidence of distributions to holders.</p>
      {waiting && <p role="status" className="mt-4">A management transaction is awaiting posting or execution. Do not sign it again.</p>}
      {review && <div className="border-t hairline mt-6 pt-5" data-testid="panel-management-review">
        <h3 className="font-display-sm text-2xl">{label[review.action]}</h3>
        {!validReview && <p role="alert" className="mt-3">This transaction does not match the approved vault or operator. Signing is blocked. Discard it and prepare again.</p>}
        <dl className="mt-3 text-sm space-y-2 break-all">
          <div>From: {review.transaction.from}</div><div>Vault: {review.transaction.to}</div>
          <div>Chain: Elysium 99901. Value: 0 HYPE. Nonce: {BigInt(review.transaction.nonce).toString()}</div>
          <div>Maximum execution gas cost: {hype((BigInt(review.transaction.gas) * BigInt(review.transaction.maxFeePerGas)).toString())}. Paid by the owner on Elysium. HyperEVM posting uses the separate shared daily sponsorship cap.</div>
          {review.action === "assign_operator" && validReview && <div>Operator to authorize: {s.configuredOperator}. This wallet can invest and withdraw strategy liquidity back to the vault, but cannot change the fee destinations.</div>}
          <div>Calldata: <span className="mono">{review.transaction.data}</span></div>
        </dl>
        <label className="flex gap-3 mt-4 items-start"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} disabled={pending} />
          <span>I approve only this {label[review.action].toLowerCase()} transaction. I reviewed the addresses, chain, role authority and service limits. Gas estimates refresh; I will review the final fee in my wallet.</span></label>
        <div className="flex gap-3 mt-4">
          <button className="btn-primary disabled:opacity-40" disabled={!ack || locked || !validReview} onClick={sign}>Sign owner action</button>
          <button className="btn-ghost" disabled={pending} onClick={() => { setReview(null); setAck(false); }}>Discard</button>
        </div>
      </div>}
      {error && <p role="alert" className="mt-4 border-l-2 border-destructive/50 pl-4">{error}</p>}
      {submission && <p role="status" className="mt-4">{label[submission.action]} {confirmed ? "confirmed on both chains" : "submitted"}: <a className="link-u mono" href={txUrl(submission.hash)} target="_blank" rel="noreferrer">{shortHash(submission.hash)}</a>. Confirmation is tracked below, including after a reload.</p>}
      <ul className="mt-6 space-y-3" aria-live="polite">{s.transactions.map(tx => <li className="border-l-2 border-primary/30 pl-4 py-2 break-all" key={tx.hash}>
        <a href={txUrl(tx.hash)} target="_blank" rel="noreferrer" className="mono link-u">{shortHash(tx.hash)}</a>
        <span> {tx.action.replace("bootstrap:management:", "").replaceAll("_", " ")}: {tx.postingConfirmed && tx.executionSucceeded ? "Confirmed on both chains" : tx.executionSucceeded === false ? "Execution failed" : tx.status}</span>
        {tx.errorCode && <span className="block text-sm">Action needs attention: {tx.errorCode}</span>}
      </li>)}</ul>
    </>}
  </section>;
}
