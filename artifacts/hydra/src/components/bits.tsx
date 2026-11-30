import type { ReactNode } from "react";
import { Link } from "wouter";
import { Mark } from "@/components/shell";

export function PageHead({ eyebrow, title, accent, children }: { eyebrow: string; title: string; accent?: string; children?: ReactNode }) {
  return (
    <section className="mx-auto max-w-[1280px] px-5 md:px-10 pt-16 md:pt-24 pb-12 border-b hairline">
      <div className="eyebrow rise">{eyebrow}</div>
      <h1 className="font-display text-[2.6rem] sm:text-6xl md:text-[4.5rem] mt-5 leading-[1.02] max-w-4xl rise" style={{ animationDelay: "80ms" }}>
        {title}{accent && <> <span className="hl">{accent}</span></>}
      </h1>
      {children && <div className="mt-6 max-w-2xl lede rise" style={{ animationDelay: "160ms" }}>{children}</div>}
    </section>
  );
}

/** Quiet caption marking example content. */
export function PreviewCaption({ children = "Illustrative examples" }: { children?: ReactNode }) {
  return <span className="label inline-flex items-center gap-2" data-testid="caption-preview"><span className="h-1 w-4 rounded-full bg-primary/40" />{children}</span>;
}

export function Empty({ title, body, action }: { title: string; body: string; action?: { href: string; label: string } }) {
  return (
    <div className="panel dot-grid p-10 text-center flex flex-col items-center" data-testid="status-empty">
      <Mark className="h-9 w-9 text-primary/50" />
      <div className="font-display text-2xl md:text-3xl mt-4">{title}</div>
      <p className="text-muted-foreground mt-2 max-w-md">{body}</p>
      {action && <Link href={action.href} className="mt-5 text-sm font-semibold text-primary link-u">{action.label}</Link>}
    </div>
  );
}

export function Prose({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-[44rem] px-5 md:px-8 py-14 space-y-10 text-muted-foreground leading-[1.75] [&_h2]:font-display-sm [&_h2]:text-2xl [&_h2]:text-foreground [&_h2]:mb-3 [&_li]:ml-5 [&_li]:list-disc [&_li]:mb-1.5">{children}</div>;
}

export const riskColor: Record<string, string> = {
  moderate: "text-primary border-primary/40",
  elevated: "text-accent border-accent/40",
  excluded: "text-destructive border-destructive/40",
};

export function Dash() {
  return <span className="text-muted-foreground/70" aria-label="Not available">—</span>;
}
