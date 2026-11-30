import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import { Menu, X } from "lucide-react";
import { SiX, SiGithub } from "react-icons/si";
import { NAV, SOCIAL } from "@/lib/content";
import { HydraEmblem, StoneLayer } from "@/components/hydra-emblem";
import { useVaultAvailability } from "@/hooks/use-vault-availability";

const IntroCtx = createContext<{ replay: () => void }>({ replay: () => {} });
export const useIntro = () => useContext(IntroCtx);
const KEY = "hydra-intro-seen";

export function Mark({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}images/hydra-emblem.png`}
      alt=""
      aria-hidden="true"
      width="391"
      height="400"
      className={`hydra-mark shrink-0 object-contain ${className}`}
    />
  );
}

function Intro({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 8800);
    const k = (e: KeyboardEvent) => e.key === "Escape" && onDone();
    window.addEventListener("keydown", k);
    return () => { clearTimeout(t); window.removeEventListener("keydown", k); };
  }, [onDone]);
  return (
    <motion.div
      className="fixed inset-0 z-[80] bg-background overflow-hidden"
      exit={{ opacity: 0 }}
      transition={{ duration: 0.8, ease: [0.7, 0, 0.2, 1] }}
      role="dialog"
      aria-label="HYDRA introduction"
      data-testid="intro-overlay"
    >
      <StoneLayer className="absolute inset-0 opacity-90" />
      <motion.div className="absolute inset-x-0 top-[8%] flex justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1.6, ease: [0.2, 0.7, 0.1, 1] }}>
        <HydraEmblem className="w-[min(78vw,48dvh)]" />
      </motion.div>
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-background via-background/70 to-transparent" />
      <div className="absolute inset-x-0 bottom-[9%] text-center px-6 pointer-events-none">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.0, duration: 0.9 }} className="eyebrow">
          HYPE liquidity vault for Elysium
        </motion.div>
        <motion.h1 initial={{ opacity: 0, letterSpacing: "0.32em" }} animate={{ opacity: 1, letterSpacing: "0.14em" }} transition={{ delay: 1.3, duration: 1.4, ease: [0.2, 0.7, 0.1, 1] }} className="font-display text-6xl md:text-8xl mt-4">
          HYDRA
        </motion.h1>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 2.0, duration: 0.9 }} className="mt-4 text-lg text-muted-foreground">
          Shared HYPE liquidity, allocated by published rules.
        </motion.p>
      </div>
      <button onClick={onDone} className="absolute top-5 right-5 text-sm font-semibold border border-primary/40 text-primary px-4 py-2 rounded-full hover:bg-primary hover:text-primary-foreground transition-colors" data-testid="button-skip-intro" autoFocus>
        Skip intro
      </button>
      <div className="absolute bottom-0 left-0 h-px w-full jade-line origin-left" style={{ animation: "introbar 8.8s linear both" }} />
      <style>{`@keyframes introbar{from{transform:scaleX(0)}to{transform:scaleX(1)}}`}</style>
    </motion.div>
  );
}

function Socials({ size = "h-4 w-4", where }: { size?: string; where: string }) {
  const items = [
    { href: SOCIAL.x, label: "HYDRA on X", Icon: SiX, id: "x" },
    { href: SOCIAL.github, label: "HYDRA source on GitHub, private repository", Icon: SiGithub, id: "github" },
  ];
  return (
    <>
      {items.map(({ href, label, Icon, id }) => (
        <a key={id} href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label} (opens in a new tab)`} title={label}
          className="inline-flex h-9 w-9 items-center justify-center text-muted-foreground hover:text-primary transition-colors" data-testid={`link-${where}-${id}`}>
          <Icon className={size} aria-hidden="true" />
        </a>
      ))}
    </>
  );
}

function NavLinks({ mobile, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const [loc] = useLocation();
  return (
    <>
      {NAV.map((n) => {
        const active = loc === n.href || loc.startsWith(n.href + "/");
        const slug = n.href.slice(1);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} onClick={onNavigate}
            className={mobile
              ? `block py-3 border-b hairline font-display-sm text-2xl transition-colors ${active ? "text-primary" : "text-foreground hover:text-primary"}`
              : `relative shrink-0 py-1 text-[14.5px] font-medium transition-colors ${active ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}
            data-testid={`link-${mobile ? "mobile" : "nav"}-${slug}`}>
            {n.label}
            {!mobile && active && <span aria-hidden="true" className="absolute -bottom-0.5 left-0 right-0 mx-auto h-px w-4 bg-primary" />}
          </Link>
        );
      })}
    </>
  );
}

function Ctas({ mobile }: { mobile?: boolean }) {
  const { actionLabel } = useVaultAvailability();
  const sz = mobile ? "!py-2 !px-3 !text-sm justify-center min-w-0 whitespace-nowrap" : "!py-2 !px-4 !text-sm whitespace-nowrap";
  return (
    <>
      <Link href="/app" className={`btn-primary ${sz}`} data-testid={mobile ? "link-open-vault-mobile" : "link-open-vault"}>{actionLabel}</Link>
      <Link href="/token" className={`btn-ghost !border-accent/50 text-accent hover:!text-accent hover:!border-accent ${sz}`} data-testid={mobile ? "link-hold-token-mobile" : "link-hold-token"}>Hold $HYDRA</Link>
    </>
  );
}

function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [loc] = useLocation();
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 24);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  useEffect(() => { setOpen(false); }, [loc]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btnRef.current?.focus(); } };
    const r = () => { if (window.innerWidth >= 1280) setOpen(false); };
    window.addEventListener("keydown", k);
    window.addEventListener("resize", r);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("resize", r); };
  }, [open]);
  return (
    <header className={`sticky top-0 z-50 transition-[background-color,backdrop-filter] duration-500 ${scrolled || open ? "bg-background/90 backdrop-blur-md" : "bg-transparent"}`}>
      <div className="mx-auto max-w-[1440px] px-5 md:px-10 h-[4.25rem] flex items-center gap-3 xl:gap-8">
        <Link href="/" aria-label="HYDRA home" className="shrink-0 flex items-center gap-2.5 text-primary" data-testid="link-home">
          <Mark />
          <span className="hidden sm:inline font-display text-[22px] tracking-[0.14em] text-foreground">HYDRA</span>
        </Link>
        <nav className="hidden xl:flex flex-1 min-w-0 justify-center items-center gap-5 2xl:gap-8 whitespace-nowrap" aria-label="Main navigation"><NavLinks /></nav>
        <div className="ml-auto xl:ml-0 flex shrink-0 items-center gap-1.5">
          <div className="hidden sm:flex items-center"><Socials where="header" /></div>
          <div className="hidden md:flex items-center gap-2 ml-1"><Ctas /></div>
          <button ref={btnRef} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}
            className="xl:hidden ml-1 inline-flex items-center gap-1.5 rounded-full border hairline px-3 py-2 text-sm font-semibold text-foreground hover:border-primary/60 transition-colors" data-testid="button-menu">
            {open ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}<span>{open ? "Close" : "Menu"}</span>
          </button>
        </div>
      </div>
      <div className="md:hidden mx-auto max-w-[1280px] px-5 pb-3 grid grid-cols-2 gap-2"><Ctas mobile /></div>
      <div id="mobile-menu" hidden={!open} className="xl:hidden max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain">
        <nav className="mx-auto max-w-[1280px] px-5 md:px-10 pb-4" aria-label="Mobile navigation">
          <NavLinks mobile onNavigate={() => setOpen(false)} />
        </nav>
        <div className="mx-auto max-w-[1280px] px-5 md:px-10 pb-6 flex items-center gap-2">
          <span className="label mr-2">Follow HYDRA</span><Socials size="h-5 w-5" where="mobile" />
        </div>
      </div>
    </header>
  );
}

function Footer() {
  const { replay } = useIntro();
  const cols: [string, [string, string][]][] = [
    ["Product", [["/app", "Vault"], ["/token", "$HYDRA"], ["/how", "How it works"], ["/fees", "Fees"], ["/pools", "Pools"], ["/strategy", "Strategy"], ["/activity", "Decision ledger"]]],
    ["Learn", [["/docs", "Documentation"], ["/faq", "FAQ"], ["/docs/glossary", "Glossary"]]],
    ["Information", [["/docs/withdrawals", "Withdrawals"], ["/terms", "Terms"], ["/privacy", "Privacy"]]],
  ];
  return (
    <footer className="border-t hairline mt-24 relative bg-background/60 backdrop-blur-sm">
      <div className="mx-auto max-w-[1280px] px-5 md:px-10 py-16 grid gap-12 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5 text-primary"><Mark className="h-11 w-11" /><span className="font-display text-2xl text-foreground tracking-[0.14em]">HYDRA</span></div>
          <p className="mt-4 text-[15px] text-muted-foreground max-w-sm">A shared HYPE liquidity vault for Elysium holders, allocated across eligible pools by published rules.</p>
          <div className="mt-5 -ml-2.5 flex items-center"><Socials size="h-[18px] w-[18px]" where="footer" /></div>
          <p className="mt-2 text-sm text-muted-foreground">
            <a href={SOCIAL.github} target="_blank" rel="noopener noreferrer" className="text-primary link-u" aria-label="GitHub source, private repository (opens in a new tab)" data-testid="link-footer-source">GitHub source</a>
            {" "}is private. Repository access is required.
          </p>
          <button onClick={replay} className="mt-4 text-sm font-semibold text-primary link-u" data-testid="button-replay-intro">Replay intro</button>
        </div>
        {cols.map(([t, links]) => (
          <div key={t}>
            <div className="eyebrow mb-4 text-muted-foreground">{t}</div>
            <ul className="space-y-2.5">
              {links.map(([h, l]) => (
                <li key={h}><Link href={h} className="text-[15px] text-muted-foreground hover:text-foreground link-u" data-testid={`link-footer-${h.replace(/\//g, "") || "home"}`}>{l}</Link></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t hairline">
        <div className="mx-auto max-w-[1280px] px-5 md:px-10 py-5 text-[13px] text-muted-foreground">
          Check the Vault page for current deposit and withdrawal availability. Educational pool and ledger examples are not executed positions. Holder payouts are separate from vault deposits. Returns vary.
        </div>
      </div>
    </footer>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [loc, navigate] = useLocation();
  const [intro, setIntro] = useState(() => {
    if (typeof window === "undefined") return false;
    const path = window.location.pathname.replace(import.meta.env.BASE_URL.replace(/\/$/, ""), "") || "/";
    return (path === "/" || path === "") && !window.location.hash && !sessionStorage.getItem(KEY);
  });
  const done = useCallback(() => { sessionStorage.setItem(KEY, "1"); setIntro(false); }, []);
  const replay = useCallback(() => { if (loc !== "/") navigate("/"); window.scrollTo(0, 0); setIntro(true); }, [loc, navigate]);
  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    const target = anchor ? document.getElementById(anchor) : null;
    if (target) target.scrollIntoView({ behavior: "instant", block: "start" });
    else window.scrollTo(0, 0);
  }, [loc]);
  return (
    <IntroCtx.Provider value={{ replay }}>
      <StoneLayer className="site-stone" />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[90] bg-primary text-primary-foreground px-3 py-2 rounded">Skip to content</a>
      <AnimatePresence>{intro && <Intro key="intro" onDone={done} />}</AnimatePresence>
      <div className="relative z-10 min-h-[100dvh] flex flex-col">
        <Header />
        <main id="main" className="flex-1">
          <motion.div key={loc} initial={false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.2, 0.7, 0.1, 1] }}>
            {children}
          </motion.div>
        </main>
        <Footer />
      </div>
    </IntroCtx.Provider>
  );
}
