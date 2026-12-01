import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { PageHead } from "@/components/bits";
import { HowItWorks } from "@/components/how-it-works";
import { EconomicsOverview } from "@/components/economics-overview";
import { ChoicePaths, GainExample } from "@/components/participation-choices";
import { ECONOMICS as E } from "@/lib/economics";
import { useSeo } from "@/lib/format";

const wrap = "mx-auto max-w-[1280px] px-5 md:px-10";

function Next({ items }: { items: [string, string][] }) {
  return (
    <nav aria-label="Continue reading" className={`${wrap} pt-16 flex flex-wrap gap-x-8 gap-y-3`}>
      {items.map(([h, l]) => (
        <Link key={h} href={h} className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-primary link-u" data-testid={`link-next-${h.replace(/\//g, "")}`}>{l} <ArrowRight className="h-4 w-4" /></Link>
      ))}
    </nav>
  );
}

export function HowPage() {
  useSeo("How it works", "How HYDRA works: deposit HYPE into one shared vault, or hold $HYDRA for HYPE rewards. Steps, examples and common questions.");
  return (
    <div>
      <PageHead eyebrow="How it works" title="One platform," accent="two ways to earn.">
        Deposit HYPE and let the strategy manage pool positions, or hold $HYDRA for a share of fees paid in HYPE. The two are separate choices.
      </PageHead>
      <section id="choices" className={`${wrap} py-14 md:py-20 scroll-mt-28`} aria-labelledby="choices-title">
        <h2 id="choices-title" className="eyebrow">Two ways to earn</h2>
        <ChoicePaths />
      </section>
      <section id="steps" className={`${wrap} py-14 md:py-20 scroll-mt-28`}>
        <HowItWorks />
      </section>
      <Next items={[["/fees", "See the fee example"], ["/strategy", "Read the strategy rules"], ["/docs/withdrawals", "How withdrawals work"]]} />
    </div>
  );
}

export function FeesPage() {
  useSeo("Fees and economics", `HYDRA fees: a ${E.performanceFee}% fee on realized HYPE gains above redeemed share cost basis, ${E.tokenTradeFee}% Montra tax fees, and a worked 100 HYPE example.`);
  return (
    <div>
      <PageHead eyebrow="Fees" title="Two roles," accent="one revenue model.">
        Every split, shown with 100 HYPE so the numbers are easy to follow.
      </PageHead>
      <section className={`${wrap} py-14 md:py-20`}>
        <div className="space-y-4 text-muted-foreground max-w-3xl">
          <p><span className="text-foreground font-medium">Depositors</span> put HYPE into the vault and let HYDRA manage pool positions. No HYDRA token purchase is required, and depositors keep {100 - E.performanceFee}% of qualifying gains.</p>
          <p><span className="text-foreground font-medium">HYDRA token holders</span> participate in a separate revenue model: HYPE rewards funded by HYDRA’s share of the {E.tokenTradeFee}% Montra tax fees and the allocated share of vault performance fees.</p>
          <p>HYDRA’s received share of Montra tax fees is split {E.platformShare}% to the platform, {E.tokenHolderShare}% to holders, {E.buyAndBurnShare}% to buy and burn $HYDRA, and {E.treasuryShare}% to treasury. The treasury builds capital owned by HYDRA. Purchases and burns require their own execution process; they are not automatic just because fees reach a wallet.</p>
        </div>
        <div id="example" className="mt-8 scroll-mt-28"><GainExample /></div>
      </section>
      <section id="economics" className={`${wrap} py-14 md:py-20 scroll-mt-28`}>
        <EconomicsOverview />
        <p className="label mt-6">Fee schedule and strategy settings live in <Link href="/docs/parameters" className="text-primary link-u">Parameters</Link>.</p>
      </section>
      <Next items={[["/token", "Hold $HYDRA"], ["/docs/tokenomics", "Read the full tokenomics"], ["/how", "How it works"]]} />
    </div>
  );
}
