import { Link } from "wouter";
import { PageHead, Prose } from "@/components/bits";
import { Mark } from "@/components/shell";
import { useSeo } from "@/lib/format";
import { LaunchStatus } from "@/components/launch-status";

const RISKS: [string, string][] = [
  ["Impermanent loss", "Liquidity positions can end with less HYPE than was supplied when prices diverge."],
  ["Paired asset failure", "A paired token, staking token or stablecoin can lose its peg. The 20% cap limits this exposure but does not remove it."],
  ["Smart contract risk", "Contract bugs can cause loss of funds."],
  ["Keeper risk", "Automation can fail or act late. The design uses contract permission checks; the effectiveness of those checks depends on implementation."],
  ["Venue and network risk", "Pools and network infrastructure can halt or behave unexpectedly."],
  ["No guarantees", "Returns are not guaranteed and principal is not protected."],
];

export function Security() {
  useSeo("Security and risk", "Current security status and the principal risks of the HYDRA vault.");
  return (
    <div>
      <PageHead eyebrow="Security and risk" title="Clear limits." accent="Visible decisions.">
        Understand the strategy controls, the implementation status and the trade-offs of supplying liquidity.
      </PageHead>
      <div className="mx-auto max-w-[1280px] px-5 md:px-10 pt-10"><LaunchStatus /></div>
      <div className="mx-auto max-w-[1280px] px-5 md:px-10 py-14 grid lg:grid-cols-[1fr_1.4fr] gap-12">
        <div>
          <h2 className="font-display text-3xl md:text-4xl">Strategy controls</h2>
          <p className="text-muted-foreground mt-5">The design combines eligible HYPE-paired pools with active LP fees, a 30% HYPE reserve, a 20% per-token exposure cap and cost-aware rebalancing. The decision ledger explains why positions change.</p>
          <Link href="/docs/contracts" className="inline-block mt-5 text-sm font-semibold text-primary link-u">Launch status and official contracts</Link>
          <Link href="/docs/risks" className="inline-block mt-5 text-sm font-semibold text-primary link-u">Read the strategy trade-offs</Link>
        </div>
        <div>
          <h2 className="font-display text-3xl md:text-4xl">Principal risks</h2>
          <div className="mt-6 border-t hairline">
            {RISKS.map(([t, d]) => (
              <div key={t} className="grid sm:grid-cols-[13rem_1fr] gap-2 sm:gap-6 py-5 border-b hairline"><div className="font-medium">{t}</div><p className="text-[15px] text-muted-foreground">{d}</p></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Terms() {
  useSeo("Terms", "Terms of use for the HYDRA website.");
  return (
    <div>
      <PageHead eyebrow="Terms" title="Terms of use." />
      <Prose>
        <section><h2>This website</h2><p>This website provides the HYDRA vault interface, token information and fee schedule. Check the Vault page for current transaction availability and review every wallet request. Labeled pool profiles and decision examples are educational, not executed transactions or reported returns. See Launch status and contracts for addresses and permissions. Holder distributions are separate from vault deposits and withdrawals.</p></section>
        <section><h2>No advice</h2><p>Nothing here is financial, legal or tax advice. Example pools and ledger entries illustrate how rules would apply; they are not quotes or forecasts.</p></section>
        <section><h2>Wallet transactions</h2><p>The Vault page supports wallet connection and explicitly approved transactions. Review the account, Elysium network, contract, amount, minimum proceeds and gas before signing. A successful HyperEVM posting is not confirmation of successful Elysium execution. Deposits can lose value and withdrawals can be delayed by liquidity, gas budgets or network conditions.</p></section>
        <section><h2>Changes</h2><p>Website information can change as the service and network conditions change. Review the current contract references, permissions and transaction details before using the vault. Published source is not a guarantee against loss or proof of an independent audit.</p></section>
      </Prose>
    </div>
  );
}

export function Privacy() {
  useSeo("Privacy", "What the HYDRA website stores and why.");
  return (
    <div>
      <PageHead eyebrow="Privacy" title="Privacy." />
      <Prose>
        <section><h2>Local preferences</h2><p>Your browser’s session storage remembers that you have seen the intro during the current session. HYDRA does not send that preference to a server.</p></section>
        <section><h2>Published-site analytics</h2><p>The published website loads Replit’s analytics script from i.replit.com. The current script reports page views with the page URL, title, referrer, hostname, browser language and screen size. URLs can include query strings and fragments, so do not put personal or sensitive information in them.</p><p className="mt-3">Replit’s hosting and analytics services also receive network request information, including IP address and browser request headers. Replit documents approximate visitor counts, pages, referrers, countries, browsers and devices derived from network and browser data. This is analytics, not a statement that the website has no tracking.</p></section>
        <section><h2>Cookies and browser storage</h2><p>The app does not set advertising cookies. The analytics script currently served does not write browser cookies; it reads an optional local-storage analytics-disable preference if present. This does not mean that hosting providers receive no request data or that their server-side processing has been independently audited.</p></section>
        <section><h2>Fonts and hosting</h2><p>Fonts are loaded from Google Fonts, which receives standard request information such as your IP address. Replit hosts the site and provides its published-site analytics. These providers process requests under their respective policies.</p></section>
        <section><h2>Wallets and financial data</h2><p>No website login account is required. Connecting a wallet shares its public address. The app sends your public address, contract reads and explicitly approved signed transactions to the HYDRA API and blockchain RPC providers. Signed transactions and their delivery status can be stored in the relay database; confirmed activity is public onchain. HYDRA never asks visitors for private keys or recovery phrases. The browser stores transaction hashes locally so delivery status can survive a reload. Review wallet prompts carefully; connection alone does not authorize a deposit.</p></section>
      </Prose>
    </div>
  );
}

export function NotFoundPage() {
  useSeo("Not found", "This page does not exist.");
  return (
    <div className="mx-auto max-w-3xl px-5 py-28 text-center">
      <Mark className="h-14 w-14 mx-auto text-primary/60" />
      <div className="eyebrow mt-8">404</div>
      <h1 className="font-display text-5xl md:text-7xl mt-4">Page <span className="hl">not found.</span></h1>
      <p className="lede mt-5">The page you followed does not exist.</p>
      <div className="mt-10 flex flex-wrap justify-center gap-3">
        {[["/", "Home"], ["/app", "Vault"], ["/pools", "Pools"], ["/docs", "Docs"], ["/faq", "FAQ"]].map(([h, l]) => (
          <Link key={h} href={h} className="btn-ghost !py-2 !px-4" data-testid={`link-404-${l.toLowerCase()}`}>{l}</Link>
        ))}
      </div>
    </div>
  );
}
