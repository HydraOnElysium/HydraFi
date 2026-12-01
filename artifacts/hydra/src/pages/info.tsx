import { useState } from "react";
import { PageHead, PreviewCaption, Empty } from "@/components/bits";
import { ENTRIES } from "@/lib/preview-data";
import { useSeo } from "@/lib/format";
import { ECONOMICS as E } from "@/lib/economics";
export { Docs, FaqPage } from "@/pages/docs";

const BLOCKS = [
  { n: "01", t: "Eligibility", d: ["The pool contains HYPE and pays active outside-LP fees.", "Depth and volume are sustained, not a short spike.", "The paired token is assessed for supply, liquidity and contract exposure.", "A Montra pool must have reached LP fee activation; a token’s own Montra tax allocation is not income for outside liquidity providers."] },
  { n: "02", t: "Pool basket", d: ["The initial adapter holds a fixed basket of verified Montra pools.", "Each pool must quote native HYPE and pay active LP fees.", "The registry, hook, token and pool identities are checked against actual contracts.", "There is no automatic rotation into other tokens."] },
  { n: "03", t: "Limits", d: ["Operator allocations must retain at least 30% HYPE reserve.", "Allocation to any one asset other than HYPE is capped at 20%.", "The adapter limits its ownership of an individual pool’s active liquidity to 5%.", `The ${E.performanceFee}% fee applies only to actual redemption proceeds above the redeemed shares’ cost basis.`] },
  { n: "04", t: "Basket management", d: ["The designated operator can add or reduce the basket proportionally.", "Execution must meet the vault’s reserve, exposure and loss bounds.", "Each user withdrawal unwinds its own proportional LP positions and cash share.", "Changing the pool basket requires a separately reviewed deployment."] },
];

const IDS: Record<string, string> = { "03": "rules", "04": "rebalancing" };

const STEPS = [
  ["Verify", "Check the registry, hook, token and pool identities."],
  ["Check fees", "Require active LP fees and native HYPE quotes."],
  ["Limit exposure", "Apply reserve, token exposure and pool ownership bounds."],
  ["Execute", "Add or reduce the configured basket proportionally."],
  ["Measure", "Read actual collateral and executable HYPE exit proceeds."],
];

const PARAMS: [string, string, "Fee schedule" | "Allocation limit"][] = [
  ["Performance fee", `${E.performanceFee}% of realized proceeds above redeemed share cost basis`, "Fee schedule"],
  ["Collected performance fee", `${E.performancePlatformShare}% platform / ${E.performanceHolderShare}% holders`, "Fee schedule"],
  ["Token buy and sell tier", `${E.tokenTradeFee}% each, including Montra components`, "Fee schedule"],
  ["HYDRA’s received Montra tax share", `${E.platformShare}% platform / ${E.tokenHolderShare}% holders / ${E.buyAndBurnShare}% buy and burn / ${E.treasuryShare}% treasury`, "Fee schedule"],
  ["Minimum HYPE reserve", "30%", "Allocation limit"], ["Per-token exposure cap", "20%", "Allocation limit"],
];

export function Strategy() {
  useSeo("Strategy", "How HYDRA verifies Montra pools, preserves proportional ownership and limits allocation exposure.");
  return (
    <div>
      <PageHead eyebrow="Strategy" title="One strategy," accent="applied to every share.">
        One basket of verified Montra pools, shared by every depositor. Allocation checks apply to actual positions, HYPE reserves and execution costs.
      </PageHead>
      <div className="mx-auto max-w-[1280px] px-5 md:px-10">
        {BLOCKS.map((b) => (
          <section key={b.n} id={IDS[b.n]} className="scroll-mt-28 grid md:grid-cols-[8rem_1fr_1.4fr] gap-5 md:gap-12 py-14 border-b hairline group">
            <div className="mono text-lg text-primary/60 group-hover:text-primary transition-colors">{b.n}</div>
            <h2 className="font-display text-4xl md:text-5xl">{b.t}</h2>
            <ul className="space-y-3">{b.d.map((x) => <li key={x} className="flex gap-3 text-muted-foreground"><span className="mt-[11px] h-px w-3 bg-primary shrink-0" />{x}</li>)}</ul>
          </section>
        ))}
        <section aria-labelledby="cycle-title" className="py-16 border-b hairline">
          <h2 id="cycle-title" className="font-display text-4xl md:text-5xl max-w-3xl">Move only when the benefit <span className="hl">exceeds the cost.</span></h2>
          <ol className="mt-10 grid sm:grid-cols-2 md:grid-cols-5 gap-8">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="group">
                <div className="mono text-sm text-primary">0{i + 1}</div>
                <div className="font-display-sm text-2xl mt-4">{t}</div>
                <p className="text-[15px] text-muted-foreground mt-2">{d}</p>
                <div className="h-px bg-primary mt-5 w-6 group-hover:w-full transition-all duration-500" />
              </li>
            ))}
          </ol>
        </section>
        <section className="py-16 grid lg:grid-cols-[1fr_1.4fr] gap-10">
          <div>
            <h2 className="font-display text-4xl">Parameters</h2>
            <p className="text-muted-foreground mt-3 max-w-sm">The fee schedule and allocation limits are shown below. See Docs for operational parameters and contract references.</p>
          </div>
          <table className="w-full text-[15px]" data-testid="table-parameters">
            <tbody className="divide-y divide-border border-y hairline">
              {PARAMS.map(([k, v, s]) => (
                <tr key={k}><td className="py-3.5 pr-3">{k}</td><td className="py-3.5 pr-3 text-muted-foreground">{v}</td><td className="py-3.5 text-right text-[13px] font-medium text-primary">{s}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

export function Activity() {
  useSeo("Example vault decisions", "Illustrative HYDRA decisions: why a position stays, changes or is excluded.");
  const [type, setType] = useState("All");
  const types = ["All", ...Array.from(new Set(ENTRIES.map((a) => a.type)))];
  const list = ENTRIES.filter((a) => type === "All" || a.type === type);
  return (
    <div>
      <PageHead eyebrow="Decision ledger" title="Example vault" accent="decisions.">
        Illustrative decisions show how the strategy evaluates a move, including when lower activity does not justify switching pools. These are examples, not executed transactions.
      </PageHead>
      <div className="mx-auto max-w-[1280px] px-5 md:px-10 py-10">
        <div className="flex flex-wrap gap-2">
          {types.map((t) => <button key={t} onClick={() => setType(t)} data-on={type === t} className="chip" data-testid={`filter-type-${t.toLowerCase()}`}>{t}</button>)}
        </div>
        <div className="mt-6"><PreviewCaption>Illustrative decisions, not executed transactions.</PreviewCaption></div>
        <div className="mt-10">
          {list.length === 0 ? <Empty title="No matching entries" body="No entries match this filter." /> : (
            <ol className="relative border-l hairline ml-1.5">
              {list.map((a) => (
                <li key={a.id} className="pl-8 pb-12 relative" data-testid={`row-activity-${a.id}`}>
                  <span className="absolute -left-[5px] top-2.5 h-2.5 w-2.5 rounded-full bg-primary" />
                  <span className="text-[13px] font-semibold text-accent">{a.type}</span>
                  <div className="font-display-sm text-2xl md:text-3xl mt-1">{a.title}</div>
                  <p className="text-muted-foreground mt-2 max-w-2xl">{a.detail}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
