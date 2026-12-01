import { Link } from "wouter";

export function WithdrawalPolicy({ className = "", showLink = true }: { className?: string; showLink?: boolean }) {
  return (
    <aside className={`min-w-0 ${className}`} aria-label="Withdrawal policy">
      <p className="text-[15px] font-semibold text-primary">No fixed lockup. Request a withdrawal at any time.</p>
      <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
        Withdrawals are paid in HYPE. Settlement depends on liquidity and network conditions.
      </p>
      {showLink && <Link href="/docs/withdrawals" className="mt-3 inline-block text-sm font-semibold text-primary link-u">How withdrawals work</Link>}
    </aside>
  );
}
