import { Link } from "wouter";
import { ArrowUpRight } from "lucide-react";

const PATHS = [
  ["/docs/how-it-works", "I want to deposit HYPE", "Shares, strategy and withdrawal requests."],
  ["/docs/holder-rewards", "I want to understand $HYDRA rewards", "The two fee streams and HYPE distributions."],
  ["/docs/contracts", "What’s live today?", "Deployment, addresses and payout availability."],
] as const;

export function EntryPaths() {
  return (
    <nav aria-label="Choose your starting point" className="grid min-w-0 gap-3 md:grid-cols-3" data-testid="learning-starting-points">
      {PATHS.map(([href, title, description]) => (
        <Link key={href} href={href} className="panel min-w-0 p-5 transition-colors hover:border-primary/50 group">
          <div className="flex items-start gap-3">
            <span className="font-display-sm text-xl leading-tight group-hover:text-primary">{title}</span>
            <ArrowUpRight aria-hidden className="h-4 w-4 shrink-0 mt-1 ml-auto text-primary" />
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{description}</p>
        </Link>
      ))}
    </nav>
  );
}
