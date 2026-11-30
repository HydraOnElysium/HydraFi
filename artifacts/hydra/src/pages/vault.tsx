import { useState } from "react";
import { Link } from "wouter";
import { Lock } from "lucide-react";
import { Empty } from "@/components/bits";
import { useSeo } from "@/lib/format";
import { EconomicsOverview } from "@/components/economics-overview";
import { ECONOMICS as E, splitPerformanceGain } from "@/lib/economics";
import { WithdrawalPolicy } from "@/components/withdrawal-policy";

const STRUCTURE = [
  { label: "HYPE reserve", sub: "Minimum 30%", w: 30, c: "hsl(42 70% 66%)" },
  { label: "Liquidity positions", sub: "Up to 70%, no single non-HYPE asset above 20%", w: 70, c: "hsl(158 78% 72%)" },
];
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function DepositWalkthrough() {
  const g = splitPerformanceGain(100);
  const steps: [string, string][] = [
    ["You deposit 100 HYPE", "This is your principal. No deposit fee and no $HYDRA purchase are part of the design. Network and execution costs can apply."],
    ["You receive vault shares", "Shares record your portion of the whole vault. The number you receive depends on the share price at that moment, which is not set until the vault exists."],
    ["The vault works as one pool", "At least 30% stays in HYPE; the rest is allocated across eligible pools by the published rules. The value of your shares rises or falls with the vault."],
    ["You choose when to request a withdrawal", "There is no fixed lockup. Redeem shares for their current value in HYPE, which can be more or less than 100 HYPE. Settlement depends on liquidity and network conditions."],
  ];
  return (
    <section className="mt-10 panel p-6 md:p-9 min-w-0" aria-labelledby="walk-title" data-testid="panel-walkthrough">
      <div className="flex flex-wrap items-center gap-3"><span className="label border hairline rounded-full px-3 py-0.5">Example only, not your balance</span></div>
      <h2 id="walk-title" className="font-display text-3xl md:text-4xl mt-4">Walk through a deposit</h2>
      <p className="mt-3 text-muted-foreground max-w-2xl">No live vault value, share price, position or return exists yet. Here is what would happen with an example deposit.</p>
      <ol className="content-group mt-7 grid sm:grid-cols-2">
        {steps.map(([t, d], i) => (
          <li key={t} className="bg-background/90 p-5 md:p-6 min-w-0">
            <div className="mono text-sm text-primary">Step {i + 1}</div>
            <div className="font-display-sm text-xl mt-2">{t}</div>
            <p className="text-[15px] text-muted-foreground mt-2">{d}</p>
          </li>
        ))}
      </ol>
      <div className="content-note mt-6 p-5 md:p-6 min-w-0" data-testid="text-gain-example">
        <div className="label text-accent">Separate example: gains, not principal</div>
        <p className="mt-2 text-[15.5px]">Suppose the whole vault later earned 100 HYPE of qualifying new gains after costs. Depositors together keep {fmt(g.depositors)} HYPE of that gain; the {E.performanceFee}% fee ({fmt(g.fee)} HYPE) splits into {fmt(g.platform)} to the platform and {fmt(g.holders)} to token holders. Your 100 HYPE principal is never charged a performance fee.</p>
        <Link href="/docs/fees" className="inline-block mt-3 text-sm font-semibold text-primary link-u">Fees and worked examples</Link>
      </div>
    </section>
  );
}

function ActionPanel() {
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  return (
    <div className="panel p-6 md:p-8 min-w-0" data-testid="panel-actions">
      <div className="grid grid-cols-2 border hairline rounded-full p-1" role="tablist" aria-label="Vault action">
        {(["deposit", "withdraw"] as const).map((t) => (
          <button key={t} type="button" role="tab" id={`tab-${t}`} aria-controls="action-panel" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`py-2 rounded-full text-[15px] font-semibold capitalize transition-colors ${tab === t ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`} data-testid={`tab-${t}`}>{t}</button>
        ))}
      </div>
      <div id="action-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <p className="mt-6 text-[15px] text-muted-foreground">
          {tab === "deposit"
            ? "When open, you would enter an amount of HYPE and receive vault shares for it. No $HYDRA is needed."
            : "Once the vault opens, you can request a withdrawal at any time, with no fixed lockup. Redeem shares for HYPE using the available reserve first. Larger requests may require selling positions, so settlement depends on liquidity and network conditions."}
        </p>
        <label className="block mt-6 label" htmlFor="amt">Amount (disabled)</label>
        <div className="mt-2 flex items-center border hairline rounded-xl opacity-60 min-w-0">
          <input id="amt" disabled placeholder="0.00" className="flex-1 bg-transparent px-4 py-4 font-display text-3xl outline-none min-w-0 cursor-not-allowed" data-testid="input-amount" />
          <span className="px-4 text-[15px] font-semibold text-muted-foreground">{tab === "deposit" ? "HYPE" : "Shares"}</span>
        </div>
        <button type="button" disabled className="mt-6 w-full rounded-full py-3.5 text-[15px] font-semibold bg-muted text-muted-foreground flex items-center justify-center gap-2 cursor-not-allowed" data-testid="button-submit-tx">
          <Lock className="h-4 w-4" /> {tab === "deposit" ? "Deposits" : "Withdrawals"} not open yet
        </button>
        <p className="mt-4 text-[14.5px] text-muted-foreground">The vault is not deployed and this website cannot move funds. <Link href={tab === "deposit" ? "/docs/how-it-works" : "/docs/withdrawals"} className="text-primary link-u">{tab === "deposit" ? "How deposits work" : "How withdrawals work"}</Link></p>
      </div>
    </div>
  );
}

export default function Vault() {
  useSeo("Vault", "The HYDRA HYPE vault: shared liquidity on Elysium, with clear allocation rules, fees and withdrawals.");
  return (
    <div className="mx-auto max-w-[1280px] px-5 md:px-10 py-14 md:py-20 overflow-x-clip">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b hairline pb-10 min-w-0">
        <div className="min-w-0">
          <div className="eyebrow">Vault preview</div>
          <h1 className="font-display text-[2.6rem] sm:text-5xl md:text-7xl mt-4 leading-[1.02] break-words">HYDRA <span className="hl">HYPE Vault</span></h1>
          <p className="lede mt-4 max-w-xl">One shared vault. Deposit HYPE, receive shares, and let allocation follow the published rules.</p>
        </div>
        <div className="flex items-center gap-2.5 text-[15px] border hairline rounded-full px-4 py-2 w-fit" data-testid="status-vault">
          <span className="h-2 w-2 rounded-full bg-accent/80" /> Deposits are not open yet
        </div>
      </div>

      <WithdrawalPolicy className="mt-8 max-w-2xl" />
      <DepositWalkthrough />

      <div className="mt-10 grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] gap-6">
        <ActionPanel />
        <div className="panel p-6 md:p-8 min-w-0">
          <div className="font-display-sm text-2xl">Allocation structure</div>
          <p className="text-[15px] text-muted-foreground mt-2">Proposed strategy defaults for reserve and concentration.</p>
          <div className="mt-7 flex h-3 rounded-full overflow-hidden gap-0.5">
            {STRUCTURE.map((s) => <div key={s.label} style={{ width: `${s.w}%`, background: s.c, opacity: 0.85 }} />)}
          </div>
          <div className="mt-6 grid sm:grid-cols-2 gap-5">
            {STRUCTURE.map((s) => (
              <div key={s.label} className="flex gap-3 min-w-0"><span className="h-2.5 w-2.5 shrink-0 rounded-full mt-2" style={{ background: s.c }} /><div className="min-w-0"><div className="font-medium">{s.label}</div><div className="label">{s.sub}</div></div></div>
            ))}
          </div>
          <dl className="mt-8 border-t hairline divide-y divide-border">
            {[["Performance fee", `${E.performanceFee}% of new net gains above the per-share high-water mark`], ["Collected fee split", `${E.performancePlatformShare}% platform / ${E.performanceHolderShare}% holders`], ["Deposit and withdrawal service fees", "None; execution and network costs can apply"], ["Rebalancing", "Rule-based position management"], ["Your controls", "Deposit amount and withdrawal requests"]].map(([k, v]) => (
              <div key={k} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-1 sm:gap-4 py-3.5 text-[15px]"><dt className="text-muted-foreground">{k}</dt><dd className="sm:text-right break-words">{v}</dd></div>
            ))}
          </dl>
          <Link href="/docs/parameters" className="inline-block mt-5 text-sm font-semibold text-primary link-u">All parameters and implementation status</Link>
        </div>
      </div>

      <section className="mt-16 min-w-0" aria-label="Fees and token holder revenue">
        <div className="eyebrow">Fees and rewards</div>
        <h2 className="font-display text-4xl md:text-5xl mt-4 mb-7">Know where <span className="hl">the fees go.</span></h2>
        <p className="text-muted-foreground max-w-2xl mb-8">Depositing HYPE and holding HYDRA are separate ways to participate. These percentages divide actual fees, not your deposited capital or a promised annual return.</p>
        <div className="min-w-0 [&_dl]:min-w-0 [&_dd]:break-words"><EconomicsOverview compact /></div>
      </section>

      <div className="mt-14">
        <h2 className="font-display-sm text-2xl border-b hairline pb-4">Your activity</h2>
        <div className="mt-6"><Empty title="Your position and activity" body="This area will record deposits, withdrawals and collected fees once the vault opens." action={{ href: "/docs/how-it-works", label: "How the vault works" }} /></div>
      </div>
    </div>
  );
}
