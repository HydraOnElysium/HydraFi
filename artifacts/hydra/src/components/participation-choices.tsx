import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { ECONOMICS as E, splitPerformanceGain } from "@/lib/economics";
import { WithdrawalPolicy } from "@/components/withdrawal-policy";

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Two participation paths, then the worked 100 HYPE gain example. */
export function ParticipationChoices() {
  return (
    <section aria-labelledby="choices-title">
      <div className="mx-auto max-w-[1280px] px-5 md:px-10 py-14 md:py-20">
        <h2 id="choices-title" className="eyebrow">Two ways to earn</h2>
        <ChoicePaths />
        <GainExample />
      </div>
    </section>
  );
}

/** The two participation paths, deposit and hold. */
export function ChoicePaths() {
  return (
        <div className="content-group mt-6 grid md:grid-cols-2">
          <article className="bg-background/90 p-7 md:p-10 min-w-0" data-testid="card-choice-deposit">
            <div className="mono text-sm text-primary">A</div>
            <h3 className="font-display text-4xl md:text-5xl mt-3">Deposit HYPE</h3>
            <p className="mt-4 text-muted-foreground max-w-md">Put your HYPE to work across trading pools on Elysium. The strategy aims to earn trading fees, and depositors keep {100 - E.performanceFee}% of qualifying net gains after costs. No $HYDRA purchase required.</p>
            <WithdrawalPolicy className="mt-5 max-w-md" showLink={false} />
            <Link href="/docs/withdrawals" className="mt-6 inline-flex items-center gap-1.5 text-[15px] font-semibold text-primary link-u" data-testid="link-choice-deposits">See how deposits and withdrawals work <ArrowRight className="h-4 w-4 shrink-0" /></Link>
          </article>
          <article className="bg-background/90 p-7 md:p-10 min-w-0" data-testid="card-choice-hold">
            <div className="mono text-sm text-accent">B</div>
            <h3 className="font-display text-4xl md:text-5xl mt-3">Hold $HYDRA</h3>
            <p className="mt-4 text-muted-foreground max-w-md">Every $HYDRA buy and sell carries {E.tokenTradeFee}% Montra tax fees. Eligible holders are allocated {E.tokenHolderShare}% of HYDRA’s received share of those fees, plus {E.performanceHolderShare}% of the performance fees collected by the vault. Rewards are denominated in HYPE.</p>
            <p className="mt-4 label text-accent" data-testid="status-choice-vault-rewards">Vault holder payouts are manual. See payout availability in Docs.</p>
            <Link href="/token" className="mt-6 inline-flex items-center gap-1.5 text-[15px] font-semibold text-primary link-u" data-testid="link-choice-rewards">Hold $HYDRA: see HYPE rewards <ArrowRight className="h-4 w-4 shrink-0" /></Link>
          </article>
        </div>
  );
}

/** Worked 100 HYPE performance gain example with holder payout status. */
export function GainExample() {
  const ex = splitPerformanceGain(100);
  return (
        <div className="mt-6 grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-6">
          <div className="panel p-7 md:p-9 min-w-0" data-testid="panel-gain-example">
            <div className="label">Worked fee example, not an earnings forecast</div>
            <p className="mt-3 text-lg md:text-xl leading-relaxed">If the strategy generates <span className="text-foreground font-semibold">100 HYPE of qualifying new gains</span> after costs, depositors keep <span className="hl font-semibold">{fmt(ex.depositors)} HYPE</span>. The platform receives {fmt(ex.platform)}, and {fmt(ex.holders)} is allocated to token holders.</p>
            <div className="mt-6 flex h-3 rounded-full overflow-hidden gap-px bg-border" role="img" aria-label={`Depositors ${fmt(ex.depositors)} HYPE, platform ${fmt(ex.platform)} HYPE, holders ${fmt(ex.holders)} HYPE`}>
              <span style={{ width: `${ex.depositors}%`, background: "hsl(var(--primary))" }} />
              <span style={{ width: `${ex.platform}%`, background: "hsl(var(--chart-2))" }} />
              <span style={{ width: `${ex.holders}%`, background: "hsl(var(--accent))" }} />
            </div>
            <p className="mt-4 text-[14px] text-muted-foreground">The {E.performanceFee}% fee applies only to actual redemption proceeds above the cost basis allocated to the redeemed shares, after pool execution costs. It is split {E.performancePlatformShare}% platform / {E.performanceHolderShare}% holders. Not an APY, and no return is guaranteed.</p>
            <Link href="/docs/fees" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary link-u" data-testid="link-fees-examples">Fees and worked examples <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <aside className="panel p-7 md:p-9 min-w-0 border-accent/30" data-testid="status-holder-payout">
            <div className="flex items-center gap-2 label"><span className="h-2 w-2 rounded-full bg-accent/80" />Status: Planned</div>
            <div className="font-display-sm text-2xl mt-3">Holder rewards from vault fees</div>
            <p className="mt-3 text-[15px] text-muted-foreground">The {fmt(ex.holders)} HYPE holder share in this example depends on actual qualifying gains and collected fees. Payments from the holder wallet are manual; this example is not proof that a distribution has occurred.</p>
            <Link href="/docs/holder-rewards" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary link-u" data-testid="link-payout-status">Holder rewards <ArrowRight className="h-4 w-4" /></Link>
          </aside>
        </div>
  );
}
