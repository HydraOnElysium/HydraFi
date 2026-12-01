import { useMemo, useState } from "react";
import { Link, useParams } from "wouter";
import { ArrowLeft, ArrowRight, ChevronDown, Hash, Search, X } from "lucide-react";
import { PageHead, Empty } from "@/components/bits";
import { DOCS, FAQS, type DocChapter, type DocSection } from "@/lib/content";
import { useSeo } from "@/lib/format";
import { EntryPaths } from "@/components/entry-paths";
import { LaunchStatus } from "@/components/launch-status";

const ALIASES: Record<string, string> = { "getting-started": "how-it-works", security: "risks", tokenomics: "tokenomics", "fee-sharing": "fees" };
const FEATURED = ["tokenomics", "fees", "holder-rewards", "how-it-works", "allocation", "risks"];

const anchor = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const sectionText = (x: DocSection) => `${x.h} ${x.p.join(" ")} ${x.table ? [x.table.headers.join(" "), ...x.table.rows.map((r) => r.join(" "))].join(" ") : ""}`;
const chapterText = (d: DocChapter) => `${d.title} ${d.summary} ${d.sections.map(sectionText).join(" ")}`.toLowerCase();
const num = (i: number) => String(i + 1).padStart(2, "0");

function resolveSlug(requested: string) {
  if (DOCS.some((d) => d.slug === requested)) return requested;
  const a = ALIASES[requested];
  return a && DOCS.some((d) => d.slug === a) ? a : requested;
}

function DocTable({ table }: { table: NonNullable<DocSection["table"]> }) {
  return (
    <div className="mt-5 overflow-x-auto rounded-xl border hairline bg-card/40">
      <table className="w-full text-[15px] border-collapse">
        <thead>
          <tr>{table.headers.map((h) => <th key={h} scope="col" className="text-left label font-semibold px-4 py-3 border-b hairline whitespace-nowrap">{h}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i} className="border-b hairline last:border-0 hover:bg-primary/[0.03]">
              {r.map((c, j) => j === 0
                ? <th key={j} scope="row" className="text-left font-medium px-4 py-3 align-top">{c}</th>
                : <td key={j} className="px-4 py-3 text-muted-foreground align-top">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SearchBox({ value, onChange, placeholder, id, testid }: { value: string; onChange: (v: string) => void; placeholder: string; id: string; testid: string }) {
  return (
    <div className="flex items-center border hairline rounded-full px-3.5 focus-within:border-primary bg-background/60">
      <Search className="h-4 w-4 text-muted-foreground" aria-hidden />
      <label htmlFor={id} className="sr-only">{placeholder}</label>
      <input id={id} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="bg-transparent px-2 py-2.5 outline-none w-full text-[15px]" data-testid={testid} />
      {value && <button type="button" onClick={() => onChange("")} aria-label="Clear search" className="text-muted-foreground hover:text-foreground" data-testid={`${testid}-clear`}><X className="h-4 w-4" /></button>}
    </div>
  );
}

export function Docs() {
  const params = useParams<{ slug?: string }>();
  const slug = resolveSlug(params.slug ?? "overview");
  const [search, setSearch] = useState("");
  const chapter = DOCS.find((d) => d.slug === slug);
  const idx = DOCS.findIndex((d) => d.slug === slug);
  useSeo(chapter ? `Docs: ${chapter.title}` : "Docs", chapter?.summary ?? "HYDRA documentation.");

  const s = search.trim().toLowerCase();
  const filtered = useMemo(() => DOCS.filter((d) => !s || chapterText(d).includes(s)), [s]);
  const hits = useMemo(() => !s ? [] : DOCS.flatMap((d) => d.sections.filter((x) => sectionText(x).toLowerCase().includes(s)).map((x) => ({ d, x }))).slice(0, 8), [s]);
  const featured = FEATURED.map((f) => DOCS.find((d) => d.slug === f)).filter((d): d is DocChapter => !!d && d.slug !== slug).slice(0, 3);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1280px] px-5 md:px-10 py-14 grid grid-cols-1 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_13rem] gap-10 xl:gap-12">
      <aside className="min-w-0 lg:sticky lg:top-24 self-start lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto no-scrollbar">
        <div className="eyebrow mb-4">Documentation</div>
        <SearchBox value={search} onChange={setSearch} placeholder="Search docs and tables" id="docs-search" testid="input-search-docs" />
        <p className="sr-only" aria-live="polite">{s ? `${filtered.length} chapters match` : ""}</p>
        {hits.length > 0 && (
          <div className="mt-3 rounded-xl border hairline bg-card/60 p-2">
            <div className="label px-2 py-1">Matching sections</div>
            {hits.map(({ d, x }) => (
              <Link key={d.slug + x.h} href={`/docs/${d.slug}#${anchor(x.h)}`} onClick={() => setSearch("")} className="block rounded-lg px-2 py-1.5 text-[14px] hover:bg-primary/10" data-testid={`link-hit-${d.slug}-${anchor(x.h)}`}>
                <span className="text-foreground">{x.h}</span> <span className="text-muted-foreground">in {d.title}</span>
              </Link>
            ))}
          </div>
        )}
        <nav aria-label="Chapters" className="mt-4 flex lg:flex-col gap-1 overflow-x-auto no-scrollbar pb-2">
          {filtered.map((d) => (
            <Link key={d.slug} href={`/docs/${d.slug}`} aria-current={d.slug === slug ? "page" : undefined} className={`shrink-0 flex gap-3 rounded-lg px-3 py-2 text-[15px] transition-colors ${d.slug === slug ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"}`} data-testid={`link-doc-${d.slug}`}>
              <span className="mono text-xs mt-1 opacity-70">{num(DOCS.indexOf(d))}</span>{d.title}
            </Link>
          ))}
          {filtered.length === 0 && <div className="text-sm text-muted-foreground px-3 py-2">No chapter mentions "{search}".</div>}
        </nav>
      </aside>

      <article className="min-w-0">
        {!chapter ? (
          <div>
            <Empty title="Chapter not found" body={`There is no chapter called "${params.slug ?? slug}". Choose one of the chapters below.`} action={{ href: "/docs", label: "Back to overview" }} />
            <div className="content-group mt-10 grid sm:grid-cols-2">
              {DOCS.map((d, i) => (
                <Link key={d.slug} href={`/docs/${d.slug}`} className="bg-background/90 p-5 hover:bg-card group" data-testid={`link-notfound-${d.slug}`}>
                  <span className="mono text-xs text-primary">{num(i)}</span>
                  <div className="font-display-sm text-xl group-hover:text-primary">{d.title}</div>
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <div key={chapter.slug} className="rise">
            <div className="eyebrow">Chapter {num(idx)} of {num(DOCS.length - 1)}</div>
            <h1 className="font-display text-5xl md:text-6xl mt-4">{chapter.title}</h1>
            <p className="lede mt-4 max-w-2xl">{chapter.summary}</p>

            {chapter.slug === "overview" && <div className="mt-8"><EntryPaths /></div>}
            {chapter.slug === "contracts" && <div className="mt-8"><LaunchStatus /></div>}

            {chapter.slug === "overview" && (
              <div className="content-group mt-10 grid sm:grid-cols-3 max-w-[48rem]">
                {DOCS.filter((d) => FEATURED.includes(d.slug)).slice(0, 6).map((d) => (
                  <Link key={d.slug} href={`/docs/${d.slug}`} className="bg-background/90 p-5 hover:bg-card group" data-testid={`link-start-${d.slug}`}>
                    <div className="font-display-sm text-lg group-hover:text-primary">{d.title}</div>
                    <p className="text-[13.5px] text-muted-foreground mt-1 line-clamp-2">{d.summary}</p>
                  </Link>
                ))}
              </div>
            )}

            <div className="mt-12 space-y-12 max-w-[46rem]">
              {chapter.sections.map((sec) => (
                <section key={sec.h} id={anchor(sec.h)} className="scroll-mt-28 group/sec">
                  <h2 className="font-display-sm text-2xl md:text-[28px] flex items-center gap-2">
                    {sec.h}
                    <a href={`#${anchor(sec.h)}`} aria-label={`Link to ${sec.h}`} className="opacity-0 group-hover/sec:opacity-100 focus:opacity-100 text-primary transition-opacity" data-testid={`link-anchor-${anchor(sec.h)}`}><Hash className="h-4 w-4" /></a>
                  </h2>
                  {sec.p.map((p) => <p key={p} className="text-muted-foreground leading-[1.8] mt-3 text-[16.5px]">{p}</p>)}
                  {sec.links?.map((link) => (
                    <p key={link.href} className="mt-3">
                      <a href={link.href} target="_blank" rel="noopener noreferrer" aria-label={`${link.label} (opens in a new tab)`} className="text-primary link-u break-all">{link.label}</a>
                    </p>
                  ))}
                  {sec.table && <DocTable table={sec.table} />}
                </section>
              ))}
            </div>

            {featured.length > 0 && (
              <div className="mt-16 max-w-[46rem]">
                <div className="label mb-3">Related reading</div>
                <div className="flex flex-wrap gap-2">
                  {featured.map((d) => <Link key={d.slug} href={`/docs/${d.slug}`} className="chip" data-testid={`link-related-${d.slug}`}>{d.title}</Link>)}
                  <Link href="/faq" className="chip" data-testid="link-related-faq">FAQ</Link>
                </div>
              </div>
            )}

            <nav aria-label="Chapter navigation" className="mt-10 pt-6 border-t hairline grid grid-cols-2 gap-4 max-w-[46rem]">
              {idx > 0 ? <Link href={`/docs/${DOCS[idx - 1].slug}`} className="group rounded-xl border hairline p-4 hover:border-primary/60" data-testid="link-doc-prev"><div className="label flex items-center gap-1"><ArrowLeft className="h-3.5 w-3.5" />Previous</div><div className="font-display-sm text-xl group-hover:text-primary mt-1">{DOCS[idx - 1].title}</div></Link> : <span />}
              {idx < DOCS.length - 1 ? <Link href={`/docs/${DOCS[idx + 1].slug}`} className="group rounded-xl border hairline p-4 text-right hover:border-primary/60" data-testid="link-doc-next"><div className="label flex items-center justify-end gap-1">Next<ArrowRight className="h-3.5 w-3.5" /></div><div className="font-display-sm text-xl group-hover:text-primary mt-1">{DOCS[idx + 1].title}</div></Link> : <span />}
            </nav>
          </div>
        )}
      </article>

      {chapter && chapter.sections.length > 1 && (
        <aside className="hidden xl:block sticky top-24 self-start" aria-label="On this page">
          <div className="label mb-3">On this page</div>
          <ul className="border-l hairline space-y-1">
            {chapter.sections.map((sec) => (
              <li key={sec.h}><a href={`#${anchor(sec.h)}`} className="block -ml-px border-l border-transparent hover:border-primary pl-3 py-1 text-[14px] text-muted-foreground hover:text-foreground" data-testid={`link-toc-${anchor(sec.h)}`}>{sec.h}</a></li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
}

export function FaqPage() {
  useSeo("FAQ", "Practical answers about depositing HYPE, the HYDRA token, fees and how the vault works.");
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("All");
  const [open, setOpen] = useState<string | null>(FAQS[0]?.q ?? null);
  const cats = useMemo(() => ["All", ...Array.from(new Set(FAQS.map((f) => String(f.cat))))], []);
  const s = search.trim().toLowerCase();
  const list = FAQS.filter((f) => (cat === "All" || f.cat === cat) && `${f.q} ${f.a}`.toLowerCase().includes(s));
  return (
    <div>
      <PageHead eyebrow="FAQ" title="Straight answers," accent="in plain language." />
      <div className="mx-auto max-w-4xl px-5 md:px-10 py-10">
        <div className="mb-8"><EntryPaths /></div>
        <SearchBox value={search} onChange={setSearch} placeholder="Search questions" id="faq-search" testid="input-search-faq" />
        <div className="flex flex-wrap gap-2 mt-4" role="group" aria-label="Filter by category">
          {cats.map((c) => <button key={c} type="button" onClick={() => setCat(c)} aria-pressed={cat === c} data-on={cat === c} className="chip" data-testid={`filter-faq-${c.toLowerCase().replace(/ /g, "-")}`}>{c} <span className="opacity-60 mono text-[11px] ml-1">{c === "All" ? FAQS.length : FAQS.filter((f) => f.cat === c).length}</span></button>)}
        </div>
        <p className="sr-only" aria-live="polite">{list.length} questions shown</p>
        <div className="mt-8 border-t hairline">
          {list.length === 0 ? <div className="py-10"><Empty title="Nothing matches" body="Try a different word, or browse the docs." action={{ href: "/docs", label: "Open docs" }} /></div> : list.map((f) => {
            const i = FAQS.indexOf(f);
            const isOpen = open === f.q;
            return (
              <div key={f.q} className="border-b hairline">
                <h3>
                  <button type="button" id={`faq-q-${i}`} onClick={() => setOpen(isOpen ? null : f.q)} aria-expanded={isOpen} aria-controls={`faq-a-${i}`} className="w-full flex justify-between items-center gap-4 py-5 text-left group" data-testid={`button-faq-${i}`}>
                    <span className="font-display-sm text-xl md:text-[22px] group-hover:text-primary transition-colors">{f.q}</span>
                    <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${isOpen ? "rotate-180 text-primary" : "text-muted-foreground"}`} aria-hidden />
                  </button>
                </h3>
                {isOpen && <div id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`} className="pb-6 text-muted-foreground max-w-2xl leading-[1.75] rise">{f.a}</div>}
              </div>
            );
          })}
        </div>
        <div className="content-group mt-14 grid sm:grid-cols-3">
          {[["/docs/tokenomics", "Tokenomics", "Fees, splits and worked examples."], ["/docs/how-it-works", "How it works", "Deposits, shares and withdrawals."], ["/docs/risks", "Strategy controls", "Allocation limits and liquidity considerations."]].map(([href, t, d]) => (
            <Link key={href} href={href} className="bg-background/90 p-5 hover:bg-card group" data-testid={`link-faq-more-${t.toLowerCase().replace(/ /g, "-")}`}>
              <div className="font-display-sm text-lg group-hover:text-primary flex items-center gap-1">{t}<ArrowRight className="h-4 w-4" /></div>
              <p className="text-[14px] text-muted-foreground mt-1">{d}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
