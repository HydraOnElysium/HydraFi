import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { PreviewCaption, riskColor } from "@/components/bits";
import { HowItWorks } from "@/components/how-it-works";
import { POOLS, ENTRIES } from "@/lib/preview-data";
import { useSeo } from "@/lib/format";
import { HydraEmblem } from "@/components/hydra-emblem";
import { EconomicsOverview } from "@/components/economics-overview";
import { ECONOMICS } from "@/lib/economics";
import { ParticipationChoices } from "@/components/participation-choices";
import { WithdrawalPolicy } from "@/components/withdrawal-policy";

function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setOn(true); io.disconnect(); } }, { threshold: 0.12 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`${className} transition-[opacity,transform] duration-[900ms] ease-[cubic-bezier(.2,.7,.1,1)] ${on ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

function Section({ id, num, label, children }: { id: string; num: string; label: string; children: ReactNode }) {
  return (
    <section id={id} className="mx-auto max-w-[1280px] px-5 md:px-10 py-20 md:py-28 border-t hairline scroll-mt-28">
      <div className="flex items-baseline gap-4 mb-10"><span className="mono text-sm text-primary">{num}</span><span className="eyebrow text-muted-foreground">{label}</span></div>
      {children}
    </section>
  );
}

export default function Home() {
  useSeo("Shared HYPE liquidity vault", "HYDRA is a shared HYPE liquidity vault for Elysium holders, allocating across eligible pools by published rules.");
  return (
    <div>
      <section id="hero" className="relative -mt-[4.25rem] pt-[4.25rem] overflow-hidden">
        <div className="relative mx-auto max-w-[1280px] px-5 md:px-10 grid md:grid-cols-[1.05fr_1fr] items-center gap-6 md:gap-4 min-h-[calc(100dvh-4.25rem)] pt-10 pb-10 md:py-14">
          <div className="relative z-10 max-w-2xl">
            <div className="eyebrow">HYPE liquidity on Elysium</div>
            <h1 className="font-display carved-headline leading-[1.02] mt-6">
              <span className="block">Your HYPE,</span>
              <span className="block">working in</span>
              <span className="hl block">one shared vault.</span>
            </h1>
            <p className="mt-7 lede max-w-xl">
              HYDRA’s vault strategy allocates HYPE across trading pools on Elysium. It aims to earn a share of swap fees while keeping HYPE in reserve for withdrawal requests.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link href="/app" className="btn-primary group" data-testid="link-hero-vault">Preview the vault <ArrowRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" /></Link>
              <Link href="/token" className="py-3 text-[15px] font-medium text-primary link-u inline-flex items-center gap-1" data-testid="link-hero-token">Hold $HYDRA <ArrowRight className="h-4 w-4" /></Link>
            </div>
            <p className="mt-4 label inline-flex items-center gap-2" data-testid="status-deposits"><span className="h-2 w-2 rounded-full bg-accent/80" />Deposits are not open yet.</p>
            <WithdrawalPolicy className="mt-5 max-w-xl" />
          </div>
          <div className="relative flex justify-center md:justify-end">
            <HydraEmblem className="w-[min(88vw,420px)] md:w-[min(46vw,600px)]" />
          </div>
        </div>
      </section>

      <ParticipationChoices />

      <Section id="economics" num="01" label="Economics">
        <div className="grid lg:grid-cols-[1fr_1.1fr] gap-10 mb-12">
          <h2 className="font-display text-4xl md:text-6xl leading-[1.04]">Two roles, <span className="hl">one revenue model.</span></h2>
          <div className="space-y-4 text-muted-foreground">
            <p><span className="text-foreground font-medium">Depositors</span> put HYPE into the vault and let HYDRA manage pool positions. No HYDRA token purchase is required, and depositors keep {100 - ECONOMICS.performanceFee}% of qualifying gains.</p>
            <p><span className="text-foreground font-medium">HYDRA token holders</span> participate in a separate revenue model: HYPE rewards funded by creator fees on token trades and the allocated share of vault performance fees.</p>
            <p>Received token creator fees are split {ECONOMICS.platformShare}% to the platform, {ECONOMICS.tokenHolderShare}% to holders, {ECONOMICS.buyAndBurnShare}% to buy and burn $HYDRA, and {ECONOMICS.treasuryShare}% to treasury. The treasury builds capital owned by HYDRA. Purchases and burns require their own execution process; they are not automatic just because fees reach a wallet.</p>
          </div>
        </div>
        <Reveal><EconomicsOverview /></Reveal>
      </Section>

      <Section id="how" num="02" label="How it works"><HowItWorks /></Section>

      <Section id="rules" num="03" label="Vault rules">
        <div className="content-group grid md:grid-cols-[1.3fr_1fr]">
          <Reveal className="bg-background/90 p-8 md:p-12 md:row-span-2">
            <div className="font-display text-[7rem] md:text-[10rem] leading-none text-primary">30<span className="text-5xl align-top">%</span></div>
            <div className="font-display-sm text-2xl mt-3">Minimum HYPE reserve</div>
            <p className="text-muted-foreground mt-3 max-w-md">The proposed strategy keeps at least 30% of vault value in HYPE. Larger withdrawals may require selling positions.</p>
          </Reveal>
          <Reveal delay={100} className="bg-background/90 p-8 md:p-10">
            <div className="font-display text-6xl text-accent">20%</div>
            <div className="font-display-sm text-xl mt-2">Per non-HYPE token</div>
            <p className="text-[15px] text-muted-foreground mt-2">No paired asset may exceed a fifth of vault value.</p>
          </Reveal>
          <Reveal delay={200} className="bg-background/90 p-8 md:p-10">
            <div className="font-display text-6xl">{ECONOMICS.performanceFee}%</div>
            <div className="font-display-sm text-xl mt-2">Above high-water only</div>
            <p className="text-[15px] text-muted-foreground mt-2">Charged only on new net gains above the prior high, after costs. Nothing on deposits, withdrawals or recovered losses.</p>
          </Reveal>
        </div>
        <p className="label mt-5">Read the fee schedule and strategy settings in <Link href="/docs/parameters" className="text-primary link-u">Parameters</Link>.</p>
      </Section>

      <Section id="pools" num="04" label="Pool eligibility">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
          <h2 className="font-display text-4xl md:text-6xl leading-[1.04] max-w-2xl">Clear criteria for <span className="hl">every candidate pool.</span></h2>
          <div className="flex items-center gap-5"><PreviewCaption /><Link href="/pools" className="text-[15px] font-semibold text-primary link-u flex items-center gap-1" data-testid="link-all-pools">All pools <ArrowUpRight className="h-4 w-4" /></Link></div>
        </div>
        <div className="border-t hairline">
          {POOLS.map((p, i) => (
            <Reveal key={p.id} delay={i * 60}>
              <Link href={`/pools/${p.id}`} className="group grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[2fr_1fr_1fr_2.2fr_auto] gap-4 md:gap-8 items-center py-6 border-b hairline px-2 hover:bg-primary/[0.03] transition-colors" data-testid={`row-pool-${p.id}`}>
                <div className="flex items-center gap-4">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
                  <div><div className="font-display-sm text-2xl group-hover:text-primary transition-colors">{p.pair}</div><div className="label">{p.category}</div></div>
                </div>
                <span className={`hidden md:inline-block w-fit text-[13px] font-medium border rounded-full px-3 py-0.5 ${riskColor[p.risk]}`}>{p.status}</span>
                <span className="hidden md:block label">Assessment, not a position</span>
                <p className="hidden md:block text-[14.5px] text-muted-foreground line-clamp-2">{p.reason}</p>
                <ArrowUpRight className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
              </Link>
            </Reveal>
          ))}
        </div>
      </Section>

      <Section id="rebalancing" num="05" label="Rebalancing">
        <h2 className="font-display text-4xl md:text-6xl leading-[1.04] max-w-3xl mb-12">Move only when the benefit <span className="hl">exceeds the cost.</span></h2>
        <ol className="content-group grid md:grid-cols-5">
          {[
            ["Observe", "Read depth, volume and volatility for approved pools."],
            ["Screen", "Exclude pools that fail eligibility."],
            ["Score", "Expected fees net of an impermanent loss penalty."],
            ["Compare", "Proceed only if the gap beats exit and entry costs."],
            ["Cool down", "Wait before the next move to limit turnover."],
          ].map(([t, d], i) => (
            <li key={t} className="bg-background/90 p-6 group hover:bg-card transition-colors">
              <div className="mono text-sm text-primary">0{i + 1}</div>
              <div className="font-display-sm text-2xl mt-6">{t}</div>
              <p className="text-[15px] text-muted-foreground mt-2">{d}</p>
              <div className="h-px bg-primary mt-6 w-6 group-hover:w-full transition-all duration-500" />
            </li>
          ))}
        </ol>
      </Section>

      <Section id="ledger" num="06" label="Decision ledger">
        <div className="grid lg:grid-cols-[1fr_1.4fr] gap-12">
          <div>
            <h2 className="font-display text-4xl md:text-6xl leading-[1.04]">Every decision, <span className="hl">on the record.</span></h2>
            <p className="mt-5 text-muted-foreground max-w-md">Allocations, holds, rebalances and exclusions are published with their reasoning, including the times the vault chose not to move.</p>
            <div className="mt-6 flex items-center gap-5"><PreviewCaption /><Link href="/activity" className="text-[15px] font-semibold text-primary link-u inline-flex items-center gap-1" data-testid="link-ledger">Open the ledger <ArrowUpRight className="h-4 w-4" /></Link></div>
          </div>
          <div>
            {ENTRIES.slice(0, 4).map((a) => (
              <div key={a.id} className="grid grid-cols-[6rem_1fr] gap-5 py-5 border-b hairline">
                <span className="text-[13px] font-semibold text-accent pt-0.5">{a.type}</span>
                <div><div className="font-medium text-[16.5px]">{a.title}</div><p className="text-[15px] text-muted-foreground mt-1">{a.detail}</p></div>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <section className="mx-auto max-w-[1280px] px-5 md:px-10 py-28 text-center border-t hairline">
        <h2 className="font-display text-5xl md:text-7xl leading-[1.02]">Know exactly <span className="hl">how it works.</span></h2>
        <p className="lede mt-6 max-w-xl mx-auto">Explore the vault, the token and every fee split. Clear rules and worked examples explain how your HYPE participates.</p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link href="/docs/tokenomics" className="btn-primary" data-testid="link-cta-tokenomics">Read tokenomics <ArrowRight className="h-4 w-4" /></Link>
          <Link href="/app" className="btn-ghost" data-testid="link-cta-vault">Preview the vault</Link>
          <Link href="/docs" className="btn-ghost" data-testid="link-cta-docs">All docs</Link>
        </div>
      </section>
    </div>
  );
}
