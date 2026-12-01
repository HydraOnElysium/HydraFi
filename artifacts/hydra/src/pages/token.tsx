import { Link } from "wouter";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { PageHead } from "@/components/bits";
import { useSeo } from "@/lib/format";
import { ECONOMICS as E } from "@/lib/economics";
import { TOKEN_REWARDS as T } from "@/lib/token-rewards";
import { useVaultAvailability } from "@/hooks/use-vault-availability";

const ext = "text-primary link-u inline-flex items-center gap-1 break-words";

function Amount({ label, value, hint }: { label: string; value: number | null; hint: string }) {
  return (
    <div className="min-w-0 bg-background/90 p-4 md:p-5">
      <dt className="label">{label}</dt>
      <dd className="mt-1 font-display-sm text-xl break-words" data-testid={`text-amount-${label.toLowerCase()}`}>
        {value === null ? <span className="text-muted-foreground">Not reported</span> : `${value} HYPE`}
      </dd>
      <p className="mt-1 text-[13px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function Amounts({ s }: { s: { collectedHype: number | null; allocatedHype: number | null; paidHype: number | null } }) {
  return (
    <dl className="content-group mt-6 grid grid-cols-1 sm:grid-cols-3">
      <Amount label="Collected" value={s.collectedHype} hint="Fees actually received." />
      <Amount label="Allocated" value={s.allocatedHype} hint="Reward funds actually assigned." />
      <Amount label="Paid" value={s.paidHype} hint="Verified amount paid. Not expected yield." />
    </dl>
  );
}

function Status({ text }: { text: string }) {
  return <span className="inline-flex items-center gap-2 text-[13px] font-medium border border-accent/40 text-accent rounded-full px-3 py-1 w-fit"><span className="h-2 w-2 rounded-full bg-accent/80" />{text}</span>;
}

export default function Token() {
  const { actionLabel } = useVaultAvailability();
  useSeo("Hold $HYDRA", "How $HYDRA holders receive HYPE rewards from Montra trading fees and a planned share of vault performance fees. Holding the token is not a vault deposit.");
  const tradingStatus = T.verifiedTokenAddress ? "Token verified" : "Awaiting token verification";
  return (
    <div>
      <PageHead eyebrow="The HYDRA token" title="Hold $HYDRA," accent="earn in HYPE.">
        Eligible $HYDRA holders receive a share of fees in HYPE. Holding the token is not a vault deposit and does not give you vault shares. Depositing HYPE requires no $HYDRA.
      </PageHead>
      <div className="mx-auto max-w-[1280px] px-5 md:px-10 pb-14 md:pb-20 min-w-0">
      <section className="content-group mt-10 grid md:grid-cols-2" aria-label="Token versus vault">
        <div className="bg-background/90 p-6 md:p-8 min-w-0">
          <div className="mono text-sm text-accent">Token</div>
          <div className="font-display-sm text-2xl mt-2">Holding $HYDRA</div>
          <p className="mt-2 text-[15px] text-muted-foreground">A share of HYPE rewards from two separate revenue streams, below. Your token is not a claim on vault capital.</p>
        </div>
        <div className="bg-background/90 p-6 md:p-8 min-w-0">
          <div className="mono text-sm text-primary">Vault</div>
          <div className="font-display-sm text-2xl mt-2">Depositing HYPE</div>
          <p className="mt-2 text-[15px] text-muted-foreground">Vault shares track your portion of the strategy. <Link href="/app" className="text-primary link-u">{actionLabel}</Link></p>
        </div>
      </section>

      <section className="mt-16 min-w-0" aria-labelledby="rewards-title">
        <div className="eyebrow">HYPE rewards breakdown</div>
        <h2 id="rewards-title" className="font-display text-4xl md:text-5xl mt-4">Two streams, <span className="hl">reported separately.</span></h2>
        <p className="mt-4 text-muted-foreground max-w-2xl">Amounts below are actual figures only. No amount has been reported yet, so none is shown. Percentages describe how real fees are divided, not a promised return.</p>

        <div className="mt-8 grid gap-6">
          <article className="panel p-6 md:p-9 min-w-0" data-testid="row-stream-trading">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 min-w-0">
              <div className="min-w-0"><div className="mono text-sm text-primary">Stream 1</div><h3 className="font-display-sm text-2xl md:text-3xl mt-1">From $HYDRA trading fees</h3></div>
              <Status text={tradingStatus} />
            </div>
            <p className="mt-4 text-[15.5px] max-w-3xl">HYPE distributions through Montra's native holder mechanism. Token buys and sells carry {E.tokenTradeFee}% Montra tax fees. HYDRA’s received share of those fees is split {E.platformShare}% to the platform, {E.tokenHolderShare}% to holders, {E.buyAndBurnShare}% to buy and burn $HYDRA, and {E.treasuryShare}% to treasury.</p>
            <p className="mt-3 text-[15px] text-muted-foreground max-w-3xl">Buy and burn: Planned. The allocated HYPE must first buy $HYDRA, then the purchased tokens must be burned. A fee recipient wallet alone does not perform either step. Execution and burn records are not yet verified on this website.</p>
            <p className="mt-3 text-[15px] text-muted-foreground max-w-3xl">Montra documents that a token paired with HYPE pays rewards in HYPE, with funds streamed over about one hour. Holders can claim directly, paying gas only. An optional keeper push deducts a 0.25% delivery fee and may not happen automatically for small payouts. The feature is documented by Montra; routing for HYDRA is not yet verified.</p>
            <Amounts s={T.trading} />
            <ul className="mt-5 grid gap-2 text-[15px] min-w-0">
              <li className="min-w-0 break-words"><span className="text-muted-foreground">Verified token address: </span>{T.verifiedTokenAddress ? <span className="mono break-all" data-testid="text-token-address">{T.verifiedTokenAddress}</span> : <span data-testid="text-token-address">Not available</span>}</li>
              <li><span className="text-muted-foreground">Montra token page: </span>{T.montraTokenUrl ? <a href={T.montraTokenUrl} target="_blank" rel="noopener noreferrer" className={ext} data-testid="link-montra-token">Open <ArrowUpRight className="h-4 w-4" /></a> : "Not available"}</li>
              <li><span className="text-muted-foreground">Distributions: </span>{T.distributionsUrl ? <a href={T.distributionsUrl} target="_blank" rel="noopener noreferrer" className={ext} data-testid="link-distributions">Open <ArrowUpRight className="h-4 w-4" /></a> : "Not available"}</li>
              <li><a href={T.montraDocsUrl} target="_blank" rel="noopener noreferrer" className={ext} data-testid="link-montra-docs">Montra holder rewards documentation <ArrowUpRight className="h-4 w-4" /></a></li>
            </ul>
          </article>

          <article className="panel p-6 md:p-9 min-w-0 border-accent/30" data-testid="row-stream-vault">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 min-w-0">
              <div className="min-w-0"><div className="mono text-sm text-accent">Stream 2</div><h3 className="font-display-sm text-2xl md:text-3xl mt-1">From vault performance fees</h3></div>
              <Status text={T.vault.status} />
            </div>
            <p className="mt-4 text-[15.5px] max-w-3xl">The vault fee is {E.performanceFee}% of actual HYPE redemption proceeds above the cost basis allocated to the redeemed shares, after pool execution costs. {E.performanceHolderShare}% of the performance fee actually collected is allocated to holders. That is {E.performanceHolderShare}% of the fee, not {E.performanceHolderShare}% of profit.</p>
            <p className="mt-3 text-[15px] text-muted-foreground max-w-3xl">The vault sends 30% of collected performance fees to the designated holder wallet for manual distribution. This is separate from Montra's native token rewards and is not an automatic claim contract. Distribution status stays Planned until actual holder payout records are published; funding the wallet alone is not a holder payment.</p>
            <Amounts s={T.vault} />
          </article>
        </div>
      </section>

      <section className="mt-16 border-t hairline pt-10 flex flex-col md:flex-row md:items-center justify-between gap-6 min-w-0">
        <p className="text-muted-foreground max-w-xl">This page has no wallet connection, token sale, purchase or claim action.</p>
        <div className="flex flex-wrap gap-x-6 gap-y-3 text-[15px] font-semibold">
          {[["/docs/tokenomics", "Tokenomics"], ["/docs/holder-rewards", "Holder rewards"], ["/docs/fees", "Fees"], ["/docs/contracts", "Contracts"]].map(([h, l]) => (
            <Link key={h} href={h} className="text-primary link-u inline-flex items-center gap-1" data-testid={`link-token-${h.split("/").pop()}`}>{l} <ArrowRight className="h-4 w-4" /></Link>
          ))}
        </div>
      </section>
      </div>
    </div>
  );
}
