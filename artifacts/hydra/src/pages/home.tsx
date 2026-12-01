import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { ArrowRight } from "lucide-react";
import { useSeo } from "@/lib/format";
import { HydraEmblem } from "@/components/hydra-emblem";
import { ECONOMICS as E } from "@/lib/economics";
import { WithdrawalPolicy } from "@/components/withdrawal-policy";
import { useVaultAvailability } from "@/hooks/use-vault-availability";

/** Old homepage anchors now live on dedicated pages. */
const MOVED: Record<string, string> = {
  economics: "/fees",
  fees: "/fees",
  how: "/how",
  choices: "/how",
  rules: "/strategy#rules",
  rebalancing: "/strategy#rebalancing",
  pools: "/pools",
  ledger: "/activity",
};

export default function Home() {
  const availability = useVaultAvailability();
  useSeo("Shared HYPE liquidity vault", "HYDRA is a shared HYPE liquidity vault for Elysium holders, allocating across eligible pools by published rules.");
  const [, navigate] = useLocation();
  useEffect(() => {
    const to = MOVED[window.location.hash.slice(1)];
    if (to) navigate(to, { replace: true });
  }, [navigate]);
  return (
    <div>
      <section id="hero" className="relative -mt-[4.25rem] pt-[4.25rem] overflow-hidden scroll-mt-[7.5rem] md:scroll-mt-[4.25rem]">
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
              <Link href="/app" className="btn-primary group" data-testid="link-hero-vault">{availability.actionLabel} <ArrowRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" /></Link>
              <Link href="/token" className="py-3 text-[15px] font-medium text-primary link-u inline-flex items-center gap-1" data-testid="link-hero-token">Hold $HYDRA <ArrowRight className="h-4 w-4" /></Link>
            </div>
            <p className="mt-4 label inline-flex items-center gap-2" data-testid="status-deposits"><span className={`h-2 w-2 rounded-full ${availability.open ? "bg-primary" : "bg-accent/80"}`} />{availability.text}</p>
            <WithdrawalPolicy className="mt-5 max-w-xl" />
          </div>
          <div className="relative flex justify-center md:justify-end">
            <HydraEmblem className="w-[min(88vw,420px)] md:w-[min(46vw,600px)]" />
          </div>
        </div>
      </section>

      <section aria-labelledby="earn-title" className="mx-auto max-w-[1280px] px-5 md:px-10 pb-8 md:pb-16">
        <h2 id="earn-title" className="eyebrow">Two ways to earn</h2>
        <div className="mt-8 grid md:grid-cols-2 gap-10 md:gap-16">
          <div data-testid="summary-deposit">
            <div className="flex items-baseline gap-4"><span className="mono text-sm text-primary">A</span><h3 className="font-display text-3xl md:text-4xl">Deposit HYPE</h3></div>
            <p className="mt-3 text-muted-foreground max-w-md">Deposit HYPE to earn from liquidity pool trading fees. Depositors keep {100 - E.performanceFee}% of qualifying net gains after costs. No $HYDRA purchase required.</p>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
              <Link href="/how" className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-primary link-u" data-testid="link-summary-how">How it works <ArrowRight className="h-4 w-4" /></Link>
              <Link href="/fees" className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-primary link-u" data-testid="link-summary-fees">Fees <ArrowRight className="h-4 w-4" /></Link>
            </div>
          </div>
          <div data-testid="summary-hold">
            <div className="flex items-baseline gap-4"><span className="mono text-sm text-accent">B</span><h3 className="font-display text-3xl md:text-4xl">Hold $HYDRA</h3></div>
            <p className="mt-3 text-muted-foreground max-w-md">Holder allocation: {E.tokenHolderShare}% of HYDRA’s share of the {E.tokenTradeFee}% Montra tax fees, plus {E.performanceHolderShare}% of the vault’s {E.performanceFee}% performance fee. Rewards in HYPE.</p>
            <div className="mt-4">
              <Link href="/token" className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-primary link-u" data-testid="link-summary-token">See HYPE rewards <ArrowRight className="h-4 w-4" /></Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
