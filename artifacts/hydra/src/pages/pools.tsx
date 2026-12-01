import { useMemo, useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, ArrowUpRight, Check, Minus, Search, X } from "lucide-react";
import { PageHead, PreviewCaption, Empty, riskColor } from "@/components/bits";
import { POOLS, type PreviewPool } from "@/lib/preview-data";
import { APPROVED_BASKET } from "@/lib/vault-references";
import { addressUrl } from "@/lib/vault-chain";
import { useSeo } from "@/lib/format";

const STATUSES = ["All", "Candidate", "Under review", "Excluded"] as const;
const statusTone = (s: PreviewPool["status"]) => s === "Excluded" ? "text-destructive" : s === "Candidate" ? "text-primary" : "text-accent";

function StatusBadge({ p, large }: { p: PreviewPool; large?: boolean }) {
  return <span className={`inline-flex items-center gap-2 border rounded-full ${large ? "px-4 py-1.5 text-[15px]" : "px-3 py-0.5 text-[13px]"} font-semibold ${riskColor[p.risk]}`} data-testid={`status-pool-${p.id}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{p.status}</span>;
}

export function Pools() {
  useSeo("Pools", "Candidate HYPE pools and how HYDRA's eligibility rules treat them.");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("All");
  const list = useMemo(() => {
    const s = search.toLowerCase();
    return POOLS.filter((p) => (status === "All" || p.status === status) && `${p.pair} ${p.category} ${p.reason}`.toLowerCase().includes(s));
  }, [search, status]);
  return (
    <div>
      <PageHead eyebrow="Pools" title="The approved basket," accent="and pool rules.">
        The deployed strategy uses ATH, YTR, UNSEEN and LiquidV pools paired with HYPE. Check the Vault page for actual assets and your position. Educational assessments below are not live holdings or yield reports.
      </PageHead>
      <div className="mx-auto max-w-[1280px] px-5 md:px-10 py-10">
        <section className="mb-10" aria-label="Approved strategy basket">
          <h2 className="font-display-sm text-2xl">Deployed strategy basket</h2>
          <dl className="mt-4 divide-y divide-border border-y hairline">
            {APPROVED_BASKET.map(pool => <div key={pool.symbol} className="py-3 flex flex-wrap justify-between gap-2">
              <dt>{pool.symbol} / HYPE</dt><dd className="min-w-0"><a href={addressUrl(pool.token)} target="_blank" rel="noreferrer" className="mono text-sm text-primary break-all link-u">{pool.token}</a></dd>
            </div>)}
          </dl>
          <p className="mt-3 text-sm text-muted-foreground">The manager does not automatically rotate into the illustrative candidates below. Changing the basket requires a separately reviewed deployment.</p>
        </section>
        <div className="flex flex-col lg:flex-row gap-4 lg:items-center">
          <div className="flex-1 min-w-0 flex items-center border hairline rounded-full px-4 focus-within:border-primary">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search pair or category" aria-label="Search pools" className="bg-transparent px-3 py-3 outline-none w-full min-w-0" data-testid="input-search-pools" />
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by assessment">
            {STATUSES.map((r) => <button key={r} type="button" onClick={() => setStatus(r)} aria-pressed={status === r} data-on={status === r} className="chip" data-testid={`filter-status-${r.toLowerCase().replace(/ /g, "-")}`}>{r}</button>)}
          </div>
        </div>
        <div className="mt-6"><PreviewCaption>Educational assessments only. These examples do not report current vault allocations or live pool metrics.</PreviewCaption></div>
        <div className="mt-6">
          {list.length === 0 ? <Empty title="No pool matches" body="Clear the search or filters to see every candidate." /> : (
            <div className="grid md:grid-cols-2 gap-5">
              {list.map((p) => (
                <Link key={p.id} href={`/pools/${p.id}`} className="group panel p-6 md:p-7 min-w-0 hover:border-primary/50 transition-colors" data-testid={`card-pool-${p.id}`}>
                  <div className="flex items-center justify-between gap-3"><StatusBadge p={p} /><ArrowUpRight className="h-5 w-5 shrink-0 text-muted-foreground group-hover:text-primary transition-colors" /></div>
                  <p className="text-[15.5px] text-foreground/90 mt-4">{p.reason}</p>
                  <div className="mt-5 pt-4 border-t hairline flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-display text-2xl md:text-3xl break-words">{p.pair}</span>
                    <span className="label">{p.category} example</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function PoolDetail() {
  const { id } = useParams<{ id: string }>();
  const p = POOLS.find((x) => x.id === id);
  useSeo(p ? `${p.pair} pool` : "Pool", "HYDRA pool eligibility, allocation criteria and exposure.");
  return (
    <div className="mx-auto max-w-[1280px] px-5 md:px-10 py-14">
      <Link href="/pools" className="text-[15px] font-medium text-muted-foreground hover:text-primary flex items-center gap-2 w-fit" data-testid="link-back-pools"><ArrowLeft className="h-4 w-4" /> All pools</Link>
      {!p ? <div className="mt-8"><Empty title="Unknown pool" body={`No pool has the id "${id}".`} action={{ href: "/pools", label: "Back to pools" }} /></div> : (
        <div className="mt-10 min-w-0">
          <div className="flex flex-wrap items-center gap-3"><StatusBadge p={p} large /><PreviewCaption>Illustrative assessment, not a position</PreviewCaption></div>
          <p className={`mt-5 text-xl md:text-2xl max-w-3xl leading-snug ${statusTone(p.status)}`} data-testid="text-pool-reason">{p.reason}</p>
          <h1 className="font-display text-5xl md:text-8xl mt-8 leading-none break-words" data-testid="text-pool-pair">{p.pair}</h1>
          <div className="label mt-3 text-base">{p.category}</div>
          <div className="mt-10 grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-6">
            <div className="panel p-6 md:p-8 min-w-0">
              <div className="eyebrow">Eligibility checks</div>
              <ul className="mt-4 border-t hairline divide-y divide-border">
                {p.checks.map(([k, v]) => (
                  <li key={k} className="flex items-center justify-between gap-3 py-3 text-[15px]"><span className="min-w-0">{k}</span>
                    {v === true ? <span className="flex items-center gap-1.5 label text-primary"><Check className="h-4 w-4" /> Met</span> : v === false ? <span className="flex items-center gap-1.5 label text-destructive"><X className="h-4 w-4" /> Not met</span> : <span className="flex items-center gap-1.5 label"><Minus className="h-4 w-4" /> Pending</span>}
                  </li>
                ))}
              </ul>
              <p className="label mt-4">Pool metrics will be shown here once live data is connected.</p>
            </div>
            <div className="panel p-6 md:p-8 min-w-0">
              <div className="eyebrow">Limits that apply</div>
              <ul className="mt-4 space-y-3 text-[15px] text-muted-foreground">
                <li>New allocations must preserve a 30% HYPE reserve. Market movements can change the ratio afterward.</li>
                <li>No single non-HYPE asset may exceed 20% of vault value.</li>
                <li>Capital moves out only when the expected benefit beats exit and entry costs.</li>
              </ul>
              <Link href="/strategy" className="inline-block mt-6 text-sm font-semibold text-primary link-u">How scoring works</Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
