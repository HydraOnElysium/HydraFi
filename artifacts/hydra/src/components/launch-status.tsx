import { useVaultAvailability } from "@/hooks/use-vault-availability";
import { VAULT_REFERENCES as V } from "@/lib/vault-references";
import { addressUrl } from "@/lib/vault-chain";

export function LaunchStatus() {
  const { status, text, isError } = useVaultAvailability();
  const rows = [
    ["Asset network", "HYPE on Elysium, chain ID 99901"],
    ["Vault deployment", "Existing deployed proportional vault, listed below"],
    ["New deposits", text],
    ["Withdrawal delivery", status?.ready ? "Relay available; settlement depends on liquidity, execution and your minimum" : "Check the Vault page for current relay readiness"],
    ["Independent security audit", "No independent audit is claimed"],
    ["Vault holder payouts", "30% of collected performance fees goes to the manual holder wallet; funding is not proof of holder payments"],
    ["HYDRA token", "Launched separately through Montra; verify its official address when published"],
  ];
  return <section className="panel min-w-0 p-6 md:p-8" aria-labelledby="launch-status-title" data-testid="launch-status">
    <div className="eyebrow">Contract references and current access</div>
    <h2 id="launch-status-title" className="font-display-sm text-3xl mt-3">Vault status</h2>
    <p className="text-muted-foreground mt-3 text-[15px]">Contract deployment, deposit opening and holder distributions are separate. Availability below follows the latest successful service check, not an announced launch time.</p>
    {isError && <p role="status" className="mt-3 text-sm">The current status could not be read. Contract references remain listed; availability is unknown, not assumed open.</p>}
    <dl className="mt-6 divide-y divide-border border-y hairline">
      {rows.map(([label, value]) => <div key={label} className="grid min-w-0 gap-2 py-4 sm:grid-cols-2 sm:gap-6 text-[15px]">
        <dt className="font-medium">{label}</dt><dd className="text-muted-foreground break-words">{value}</dd>
      </div>)}
      {([["Vault", V.vault], ["Strategy", V.strategy], ["Assigned dedicated operator", V.operator],
        ["Platform fee recipient", V.platform], ["Manual holder fee recipient", V.holders]] as const).map(([label, address]) =>
        <div key={label} className="grid min-w-0 gap-2 py-4 sm:grid-cols-2 sm:gap-6 text-[15px]">
          <dt className="font-medium">{label}</dt><dd className="min-w-0"><a href={addressUrl(address)} target="_blank" rel="noreferrer" className="mono break-all text-primary link-u">{address}</a></dd>
        </div>)}
    </dl>
    <p className="mt-4 text-sm text-muted-foreground">Users pay Elysium execution gas. HYDRA sponsors HyperEVM posting under one shared 0.03 HYPE UTC daily cap. A posting receipt is not an Elysium execution confirmation.</p>
  </section>;
}
