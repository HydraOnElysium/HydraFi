import { Link } from "wouter";

const STEPS = [
  { title: "Deposit HYPE, receive shares", detail: "One deposit joins the shared liquidity strategy. Your shares track your portion of its HYPE value. You do not need to buy HYDRA tokens to participate." },
  { title: "Earn from eligible trading pools", detail: "The strategy keeps HYPE in reserve and allocates eligible capital to approved pools with active fees paid to liquidity providers. It evaluates the whole position, not just advertised trading volume." },
  { title: "Manage the positions automatically", detail: "The strategy compares trading activity, available liquidity, asset exposure and costs. Positions change only when a qualifying improvement justifies the move." },
];

const QUESTIONS = [
  { q: "Who manages the positions?", a: "The execution model uses a keeper to monitor opportunities and submit management transactions. Pool permissions and allocation limits define which actions are allowed. The Contracts chapter is the reference point for addresses, permissions and transaction availability." },
  { q: "What causes a pool switch?", a: "An alternative must meet eligibility requirements and offer a worthwhile improvement after costs and asset exposure. Lower volume is one input, not an automatic trigger. A move can resize one position rather than relocate the whole vault." },
  { q: "What do I control?", a: "You choose how much HYPE to deposit and when to request a withdrawal. All depositors share the strategy and its allocation limits. Buying the HYDRA token is a separate choice." },
  { q: "How are the service fees shared?", a: "The performance fee is 10% of qualifying new net HYPE gains above the previous peak used to calculate fees. Of that collected fee, 70% goes to the platform and 30% is allocated to token holders. For 100 HYPE of qualifying gains: 90 stays with depositors, 7 goes to the platform and 3 to holders collectively. The HYPE rewards chapter explains the separate distribution streams and availability." },
];

export function HowItWorks() {
  return (
    <div data-testid="section-how-it-works">
      <div className="max-w-3xl">
        <h2 className="font-display text-4xl md:text-6xl leading-[1.04]">One vault. <span className="hl">One set of rules.</span></h2>
        <p className="mt-6 lede">For HYPE holders who want to provide liquidity without choosing and monitoring each pool themselves.</p>
      </div>

      <ol className="content-group mt-14 grid md:grid-cols-3">
        {STEPS.map((step, i) => (
          <li key={step.title} className="bg-background/90 p-8">
            <span className="mono text-sm text-primary">0{i + 1}</span>
            <h3 className="font-display-sm text-2xl mt-5">{step.title}</h3>
            <p className="mt-3 text-[15.5px] text-muted-foreground">{step.detail}</p>
          </li>
        ))}
      </ol>

      <div className="py-12 grid lg:grid-cols-[0.6fr_1fr] gap-6 lg:gap-14 border-b hairline">
        <div>
          <h3 className="font-display-sm text-2xl">A simple example</h3>
          <p className="label mt-2">Conceptual</p>
        </div>
        <div className="text-muted-foreground space-y-4 max-w-2xl">
          <p>Trading in Pool A declines. Pool B has steadier activity, enough depth to enter and exit, and an acceptable risk profile. The keeper compares the expected benefit with the cost of moving.</p>
          <p>If Pool B qualifies and the improvement is large enough, part of the allocation moves. If not, nothing moves, and capital can stay in reserve rather than enter an unsuitable pool.</p>
        </div>
      </div>

      <div className="mt-12 grid lg:grid-cols-[0.6fr_1fr] gap-6 lg:gap-14">
        <div>
          <h3 className="font-display-sm text-2xl">Common questions</h3>
          <Link href="/docs/allocation" className="inline-block mt-4 text-sm font-semibold text-primary link-u">Read the allocation rules</Link>
        </div>
        <div>
          {QUESTIONS.map(({ q, a }, i) => (
            <details key={q} open={i === 0 ? true : undefined} className="border-b hairline py-5 first:pt-0 group">
              <summary className="cursor-pointer text-[17px] font-medium list-none flex justify-between gap-4">{q}<span className="text-primary group-open:rotate-45 transition-transform">+</span></summary>
              <p className="mt-3 text-[15.5px] text-muted-foreground max-w-2xl">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}
