import { RefreshCw } from "lucide-react";
import { useGetHydraVaultSummary, getGetHydraVaultSummaryQueryKey } from "@workspace/api-client-react";
import { addressUrl, fmtAmount, errorText, HYPE_DECIMALS, SHARE_DECIMALS } from "@/lib/vault-chain";

function A({ v, d, u }: { v: string; d: number; u: string }) {
  const f = fmtAmount(v, d);
  return <span className="mono" title={`${f.exact} ${u}`}>{f.short} <span className="text-[0.8em] text-muted-foreground">{u}</span></span>;
}

function Addr({ a, testId }: { a: string; testId: string }) {
  return <a href={addressUrl(a)} target="_blank" rel="noreferrer" className="mono text-[13.5px] link-u break-all" data-testid={testId}>{a}</a>;
}

/** Overall vault statistics read on chain. Visible without a wallet. */
export function VaultSummary() {
  const q = useGetHydraVaultSummary({ query: { queryKey: getGetHydraVaultSummaryQueryKey(), refetchInterval: 30_000, retry: false } });
  const s = q.data;
  const reason = (q.error as { data?: { reason?: string } } | null)?.data?.reason;
  return (
    <section className="mt-10 border-t hairline pt-8 min-w-0" aria-labelledby="summary-title" data-testid="panel-vault-summary">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <div className="eyebrow">Whole vault, read on chain</div>
          <h2 id="summary-title" className="font-display-sm text-3xl mt-2">Vault statistics</h2>
        </div>
        <button type="button" onClick={() => q.refetch()} disabled={q.isFetching} className="label inline-flex items-center gap-1.5 link-u disabled:opacity-50" data-testid="button-refresh-summary">
          <RefreshCw className={`h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} />Refresh
        </button>
      </div>
      {q.isLoading ? (
        <div className="mt-6 grid sm:grid-cols-3 gap-6">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse bg-secondary/50" />)}</div>
      ) : !s ? (
        <div className="mt-5 border-l-2 border-accent/60 pl-4 text-[15px]" data-testid="text-summary-unavailable">
          {reason === "deployment_pending"
            ? "The verified deployment record is not available to this service yet. Statistics are unavailable, not zero. See Docs for the existing contract references."
            : `Vault statistics could not be read${q.error ? `: ${errorText(q.error)}` : "."} They are unavailable, not zero.`}
          <button type="button" onClick={() => q.refetch()} className="ml-2 font-semibold text-primary link-u" data-testid="button-retry-summary">Retry</button>
        </div>
      ) : (
        <div className="animate-in fade-in duration-500">
          <div className="mt-6 grid sm:grid-cols-3 gap-x-8 gap-y-5">
            <div><div className="label">Total vault assets</div><div className="font-display text-3xl mt-1" data-testid="text-summary-assets"><A v={s.totalAssetsHype} d={HYPE_DECIMALS} u="HYPE" /></div></div>
            <div><div className="label">Liquid HYPE available now</div><div className="font-display text-3xl mt-1" data-testid="text-summary-liquidity"><A v={s.availableLiquidityHype} d={HYPE_DECIMALS} u="HYPE" /></div></div>
            <div><div className="label">Total shares outstanding</div><div className="font-display text-3xl mt-1" data-testid="text-summary-shares"><A v={s.totalShares} d={SHARE_DECIMALS} u="shares" /></div></div>
          </div>
          <dl className="mt-6 border-t hairline divide-y divide-border text-[15px]">
            {([
              ["Deposits", <span data-testid="text-summary-deposits">{s.depositsOpen ? "Open on the vault contract" : "Closed on the vault contract"}</span>],
              ["Accrued platform fees (70% of the fee)", <A v={s.accruedPlatformFeesHype} d={HYPE_DECIMALS} u="HYPE" />],
              ["Accrued holder funding (30% of the fee)", <A v={s.accruedHolderFundingHype} d={HYPE_DECIMALS} u="HYPE" />],
              ["Collected by the platform wallet", s.collectedPlatformFeesHype == null ? "History not yet indexed" : <A v={s.collectedPlatformFeesHype} d={HYPE_DECIMALS} u="HYPE" />],
              ["Collected by the holder payout wallet", s.collectedHolderFundingHype == null ? "History not yet indexed" : <A v={s.collectedHolderFundingHype} d={HYPE_DECIMALS} u="HYPE" />],
              ["Holder fee wallet", <Addr a={s.holderFeeRecipient} testId="text-summary-holder-wallet" />],
              ["Platform fee wallet", <Addr a={s.platformFeeRecipient} testId="text-summary-platform-wallet" />],
              ["Operator", <Addr a={s.operator} testId="text-summary-operator" />],
              ["Vault contract", <Addr a={s.vault} testId="text-summary-vault" />],
              ["Holder distribution", s.manualHolderDistribution ? "Manual, from the holder fee wallet" : "Not manual"],
              ["Snapshot", `Chain ${s.chainId}, block ${s.block.number.toLocaleString()}, ${new Date(s.block.timestamp * 1000).toLocaleString()}`],
            ] as const).map(([k, v]) => (
              <div key={k} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="text-right break-all">{v}</dd></div>
            ))}
          </dl>
          {s.feesIndexedThroughBlock != null && <p className="mt-3 text-sm text-muted-foreground">Collected fee totals cover confirmed events through block {s.feesIndexedThroughBlock.toLocaleString()}. Collection by the holder wallet is not evidence of payments to individual holders.</p>}
          <p className="mt-3 text-[13.5px] text-muted-foreground">Fee accruals come only from the 10% fee on qualifying realized gains. Holder funding is sent to the holder fee wallet for manual distribution; it is never taken from deposited capital. These figures are a snapshot, not a verified audit.</p>
        </div>
      )}
    </section>
  );
}
