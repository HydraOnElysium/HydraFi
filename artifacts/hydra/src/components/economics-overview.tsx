import { Link } from "wouter";
import { ArrowUpRight } from "lucide-react";
import { ECONOMICS as E, splitPerformanceGain, splitCreatorRevenue } from "@/lib/economics";

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function Bar({ parts }: { parts: { label: string; value: number; tone: string }[] }) {
  return (
    <div>
      <div className="flex h-3 rounded-full overflow-hidden gap-px bg-border" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}%`).join(", ")}>
        {parts.map((p) => <span key={p.label} style={{ width: `${p.value}%`, background: p.tone }} />)}
      </div>
      <dl className={`mt-4 grid gap-3 ${parts.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2"}`}>
        {parts.map((p) => (
          <div key={p.label}>
            <dt className="label flex items-start gap-2"><span className="h-2 w-2 rounded-full shrink-0 mt-1" style={{ background: p.tone }} />{p.label}</dt>
            <dd className="font-display text-3xl md:text-4xl mt-1">{p.value}<span className="text-lg">%</span></dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Reusable summary of the agreed HYDRA economics. Figures come from @/lib/economics. */
export function EconomicsOverview({ compact = false }: { compact?: boolean }) {
  const perf = splitPerformanceGain(100);
  const creator = splitCreatorRevenue(100);
  return (
    <div className="content-group grid min-w-0 grid-cols-1 lg:grid-cols-2" data-testid="economics-overview">
      <article className="min-w-0 bg-background/90 p-7 md:p-10">
        <div className="eyebrow">Vault performance fee</div>
        <div className="mt-4 flex flex-wrap items-baseline gap-3">
          <span className="font-display text-7xl md:text-8xl leading-none text-primary">{E.performanceFee}<span className="text-4xl align-top">%</span></span>
          <span className="text-muted-foreground max-w-[14rem] text-[15px]">of new net HYPE gains after costs, above the previous peak used to calculate fees for each share</span>
        </div>
        <p className="label mt-6 mb-3">How the collected fee is split (100% = the fee)</p>
        <Bar parts={[
          { label: "Platform", value: E.performancePlatformShare, tone: "hsl(var(--primary))" },
          { label: "Token holders", value: E.performanceHolderShare, tone: "hsl(var(--accent))" },
        ]} />
        <div className="content-note mt-7 p-5">
          <div className="label">Example: {fmt(100)} HYPE of qualifying gains</div>
          <ul className="mt-3 space-y-1.5 text-[15px]">
            <li className="flex justify-between"><span>Depositors keep</span><span className="mono">{fmt(perf.depositors)} HYPE</span></li>
            <li className="flex justify-between"><span>Platform</span><span className="mono">{fmt(perf.platform)} HYPE</span></li>
            <li className="flex justify-between"><span>HYDRA token holders</span><span className="mono">{fmt(perf.holders)} HYPE</span></li>
          </ul>
          <p className="text-[13.5px] text-muted-foreground mt-3">{E.performanceHolderShare}% is a share of fees collected, not an APY. No performance fee applies to deposits, withdrawals or recovery below the previous peak used for fee calculations. Execution costs can still apply.</p>
        </div>
        <p className="text-[13.5px] text-muted-foreground mt-4 border-l-2 border-accent/60 pl-3">
          Token trading rewards and rewards from vault fees use separate distribution streams.{" "}
          <Link href="/docs/holder-rewards" className="text-primary link-u" data-testid="link-econ-holder-rewards">Holder rewards</Link>
        </p>
      </article>

      <article className="min-w-0 bg-background/90 p-7 md:p-10">
        <div className="eyebrow">HYDRA token trading</div>
        <div className="mt-4 flex flex-wrap items-baseline gap-3">
          <span className="font-display text-7xl md:text-8xl leading-none text-accent">{E.tokenTradeFee}<span className="text-4xl align-top">%</span></span>
          <span className="text-muted-foreground max-w-[14rem] text-[15px]">Montra tax fees on buys and sells, including HYDRA’s share, not an extra charge</span>
        </div>
        {!compact && (
          <div className="mt-6 grid grid-cols-2 gap-3 text-[15px]">
            <div className="py-4"><div className="label">HYDRA share before LP</div><div className="font-display text-3xl mt-1">~{E.creatorBeforeLp}%</div><div className="label mt-1">of trade volume</div></div>
            <div className="py-4"><div className="label">HYDRA share after LP</div><div className="font-display text-3xl mt-1">~{E.creatorAfterLp}%</div><div className="label mt-1">of trade volume</div></div>
          </div>
        )}
        <p className="label mt-6 mb-3">How HYDRA’s received share of Montra tax fees is split (100% = HYDRA’s share, in HYPE)</p>
        <Bar parts={[
          { label: "Platform", value: E.platformShare, tone: "hsl(var(--chart-2))" },
          { label: "Holders", value: E.tokenHolderShare, tone: "hsl(var(--accent))" },
          { label: "Buy and burn", value: E.buyAndBurnShare, tone: "hsl(var(--chart-3))" },
          { label: "Treasury", value: E.treasuryShare, tone: "hsl(var(--chart-4))" },
        ]} />
        <div className="content-note mt-7 p-5">
          <div className="label">Example: HYDRA receives 100 HYPE from Montra tax fees</div>
          <ul className="mt-3 space-y-1.5 text-[15px]">
            <li className="flex justify-between"><span>Platform</span><span className="mono">{fmt(creator.platform)} HYPE</span></li>
            <li className="flex justify-between"><span>Token holders</span><span className="mono">{fmt(creator.holders)} HYPE</span></li>
            <li className="flex justify-between"><span>Buy and burn allocation</span><span className="mono">{fmt(creator.buyAndBurn)} HYPE</span></li>
            <li className="flex justify-between"><span>Treasury</span><span className="mono">{fmt(creator.treasury)} HYPE</span></li>
          </ul>
          <p className="text-[13.5px] text-muted-foreground mt-3">Published rates for HYDRA’s share are approximate because fees compound within each trade.</p>
          <p className="text-[13.5px] text-muted-foreground mt-3">Buy and burn: Planned. This allocation funds purchases of $HYDRA followed by burns. Sending HYPE to a recipient does not automate those steps.</p>
        </div>
        <Link href="/docs/tokenomics" className="mt-5 inline-flex items-center gap-1 text-[15px] font-semibold text-primary link-u" data-testid="link-econ-tokenomics">Read the full tokenomics <ArrowUpRight className="h-4 w-4" /></Link>
      </article>
    </div>
  );
}

export default EconomicsOverview;
