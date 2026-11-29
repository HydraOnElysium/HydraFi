export const LAUNCH_STATUS = [
  ["Vault deployment", "Not deployed"],
  ["Verified token and vault addresses", "Not published on this website"],
  ["Independent security audit", "Not completed"],
  ["Vault-funded holder rewards", "Not enabled; funding and claim integration pending"],
] as const;

export function LaunchStatus() {
  return (
    <section className="panel min-w-0 p-6 md:p-8" aria-labelledby="launch-status-title" data-testid="launch-status">
      <div className="eyebrow">What’s live today?</div>
      <h2 id="launch-status-title" className="font-display-sm text-3xl mt-3">Launch status</h2>
      <p className="text-muted-foreground mt-3 text-[15px]">The website and documentation are available. Deposits, withdrawals and reward distributions are not enabled here.</p>
      <dl className="mt-6 divide-y divide-border border-y hairline">
        {LAUNCH_STATUS.map(([label, status]) => (
          <div key={label} className="grid min-w-0 gap-2 py-4 sm:grid-cols-2 sm:gap-6 text-[15px]">
            <dt className="font-medium">{label}</dt>
            <dd className="text-muted-foreground break-words">{status}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-sm text-muted-foreground">Verified addresses, operator permissions and enabled payout paths belong alongside this status. A website, token name or ticker alone does not establish an operational vault.</p>
    </section>
  );
}
