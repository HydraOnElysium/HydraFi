import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hexlify, toUtf8Bytes } from "ethers";
import { AlertTriangle, Check, Copy, ExternalLink, Loader2, Wallet, X } from "lucide-react";
import {
  useGetHydraChainStatus, getGetHydraChainStatusQueryKey,
  useGetHydraChainPortfolio, getGetHydraChainPortfolioQueryKey,
  useGetHydraChainActivity, getGetHydraChainActivityQueryKey,
  useGetHydraChainTransaction, getGetHydraChainTransactionQueryKey,
  cancelHydraChainTransaction,
  type HydraChainStatus, type HydraChainPortfolio, type HydraChainActivity,
} from "@workspace/api-client-react";
import {
   quoteDeposit, quoteWithdrawalAmount, prepareUnquotedWithdrawal, readPendingRequest, requestIntent, setupElysium, sendVaultIntent,
   GatewaySetupError, parseAmount, relayCancellationMessage, ELYSIUM_CHAIN_HEX,
} from "@workspace/hydra-relay/browser";
import { useWallet, type WalletState } from "@/hooks/use-wallet";
import { useTrackedTx } from "@/hooks/use-tracked-tx";
import {
  vaultReader, hydraRpcUrl, txUrl, addressUrl, sameAddress, shortHash, fmtAmount, errorText,
  HYPE_DECIMALS, SHARE_DECIMALS, type Intent,
} from "@/lib/vault-chain";

/* ---------- small primitives ---------- */

const card = "border-t hairline pt-5 md:pt-7 min-w-0";
const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function Amt({ value, decimals, unit, testId, big }: { value: string; decimals: number; unit: string; testId?: string; big?: boolean }) {
  const f = fmtAmount(value, decimals);
  return (
    <span className={big ? "font-display text-3xl md:text-4xl" : "mono"} title={`${f.exact} ${unit}`} data-testid={testId}>
      {f.short} <span className="text-[0.55em] font-sans font-semibold text-muted-foreground tracking-wide">{unit}</span>
    </span>
  );
}

function Unavailable({ children = "Unavailable", testId }: { children?: ReactNode; testId?: string }) {
  return <span className="text-muted-foreground italic" data-testid={testId}>{children}</span>;
}

function Notice({ tone = "info", children, testId }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode; testId?: string }) {
  const c = tone === "error" ? "border-destructive/50 text-destructive-foreground"
    : tone === "warn" ? "border-accent/60" : tone === "ok" ? "border-primary/60" : "hairline";
  return <div role={tone === "error" ? "alert" : "status"} className={`border-l-2 pl-4 py-2 text-[14.5px] ${c} animate-in fade-in duration-300`} data-testid={testId}>{children}</div>;
}

function Skel({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-secondary/70 ${className}`} />;
}

function Row({ k, children, testId }: { k: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-[15px]">
      <dt className="text-muted-foreground">{k}</dt><dd className="text-right break-all" data-testid={testId}>{children}</dd>
    </div>
  );
}

function Btn({ children, onClick, disabled, variant = "primary", testId, type = "button" }: { children: ReactNode; onClick?: () => void; disabled?: boolean; variant?: "primary" | "ghost"; testId: string; type?: "button" | "submit" }) {
  const base = variant === "primary" ? "btn-primary justify-center" : "btn-ghost justify-center";
  return (
    <button type={type} onClick={onClick} disabled={disabled} data-testid={testId}
      className={`${base} ${focus} disabled:opacity-45 disabled:cursor-not-allowed disabled:filter-none`}>{children}</button>
  );
}

/* ---------- wallet ---------- */

function WalletBar({ w, status, onSetup, setupBusy }: { w: WalletState; status?: HydraChainStatus; onSetup: () => void; setupBusy: boolean }) {
  const onElysium = w.chainId === ELYSIUM_CHAIN_HEX;
  if (w.account && w.active) {
    return (
      <div className={`${card} flex flex-col md:flex-row md:items-center gap-4 justify-between`} data-testid="panel-wallet">
        <div className="flex items-center gap-3 min-w-0">
          {w.active.icon ? <img src={w.active.icon} alt="" className="h-9 w-9 rounded-lg" /> : <span className="h-9 w-9 rounded-lg bg-secondary grid place-items-center"><Wallet className="h-4 w-4" /></span>}
          <div className="min-w-0">
            <div className="label">{w.active.name}</div>
            <a href={addressUrl(w.account)} target="_blank" rel="noreferrer" className="mono text-[15px] link-u break-all" data-testid="text-account">{w.account}</a>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <span className={`chip flex items-center gap-2 ${onElysium ? "text-foreground" : ""}`} data-testid="status-network">
            <span className={`h-2 w-2 rounded-full ${onElysium ? "bg-primary" : "bg-accent"}`} />{onElysium ? "Elysium" : "Not on Elysium"}
          </span>
          <Btn variant="ghost" onClick={onSetup} disabled={!status?.ready || setupBusy} testId="button-setup-elysium">
            {setupBusy && <Loader2 className="h-4 w-4 animate-spin" />}Use HYDRA RPC on Elysium
          </Btn>
          <Btn variant="ghost" onClick={w.disconnect} testId="button-disconnect">Disconnect</Btn>
        </div>
      </div>
    );
  }
  return (
    <div className={card} data-testid="panel-wallet">
      <div className="font-display-sm text-2xl">Connect a wallet to view your position</div>
      <p className="text-[15px] text-muted-foreground mt-2 max-w-2xl">Connecting only shares your public address. There is no login and no message to sign. HYDRA will never ask for your recovery phrase or private key.</p>
      {!w.discovered ? (
        <div className="mt-5 flex gap-3"><Skel className="h-11 w-40 rounded-full" /><Skel className="h-11 w-40 rounded-full" /></div>
      ) : w.wallets.length === 0 ? (
        <div className="mt-5" data-testid="panel-no-wallet">
          <Notice tone="warn">
            <div className="font-semibold">No browser wallet found</div>
            <p className="mt-1">Install MetaMask from the official site, create or import a wallet inside the extension, then reload this page. Only download wallets from their official sources.</p>
            <a href="https://metamask.io/download/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 mt-2 font-semibold text-primary link-u" data-testid="link-install-metamask">Get MetaMask <ExternalLink className="h-3.5 w-3.5" /></a>
          </Notice>
        </div>
      ) : (
        <div className="mt-5 flex flex-wrap gap-3" role="group" aria-label="Choose a wallet">
          {w.wallets.map((x) => (
            <button key={x.id} type="button" onClick={() => w.connect(x)} disabled={!!w.connecting}
              className={`btn-ghost ${focus} disabled:opacity-50`} data-testid={`button-connect-${x.id}`}>
              {w.connecting === x.id ? <Loader2 className="h-4 w-4 animate-spin" /> : x.icon ? <img src={x.icon} alt="" className="h-5 w-5 rounded" /> : <Wallet className="h-4 w-4" />}
              {w.connecting === x.id ? "Check your wallet" : x.name}
            </button>
          ))}
        </div>
      )}
      {w.error && <div className="mt-4"><Notice tone="error" testId="text-wallet-error">{w.error}</Notice></div>}
    </div>
  );
}

function GatewayHelp({ rpcUrl, onClose }: { rpcUrl: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Notice tone="warn" testId="panel-gateway-help">
      <div className="flex items-start justify-between gap-3">
        <div className="font-semibold">Your wallet is not using the HYDRA RPC yet</div>
        <button type="button" onClick={onClose} aria-label="Dismiss" className={`rounded ${focus}`} data-testid="button-dismiss-gateway"><X className="h-4 w-4" /></button>
      </div>
      <p className="mt-1">Automatic setup did not complete. If Elysium was already in your wallet, it may still use its previous RPC. To fix it:</p>
      <ol className="list-decimal pl-5 mt-2 space-y-1">
        <li>Open your wallet network settings and select Elysium (chain ID 99901).</li>
        <li>Add this RPC URL and make it the selected RPC for Elysium.</li>
        <li>Return here and send again.</li>
      </ol>
      <div className="mt-3 flex items-center gap-2 rounded-lg border hairline bg-background/60 px-3 py-2">
        <code className="mono text-[13.5px] break-all flex-1" data-testid="text-rpc-url">{rpcUrl}</code>
        <button type="button" className={`chip shrink-0 flex items-center gap-1.5 ${focus}`} data-testid="button-copy-rpc"
          onClick={() => { void navigator.clipboard?.writeText(rpcUrl).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800); }); }}>
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
    </Notice>
  );
}

/* ---------- position ---------- */

function PositionPanel({ account, vault, q, act }: { account: string | null; vault: string | null; q: { data?: HydraChainPortfolio; isLoading: boolean; error: unknown; refetch: () => void }; act?: HydraChainActivity }) {
  const pf = q.data && sameAddress(q.data.account, account) ? q.data : undefined;
  return (
    <section className={card} aria-labelledby="pos-title" data-testid="panel-position">
      <div className="flex items-center justify-between gap-3">
        <h2 id="pos-title" className="font-display-sm text-2xl">Your position</h2>
        {pf && <a href={`${addressUrl(pf.vault)}`} target="_blank" rel="noreferrer" className="label link-u" data-testid="text-block">Block {pf.block.number.toLocaleString()}</a>}
      </div>
      {!account ? (
        <p className="mt-4 text-[15px] text-muted-foreground">Connect a wallet to read your shares directly from the vault.</p>
      ) : !vault ? (
        <div className="mt-4"><Notice testId="text-no-vault">No vault contract is configured, so there is no position to read. Balances are unavailable, not zero.</Notice></div>
      ) : q.isLoading ? (
        <div className="mt-5 space-y-3"><Skel className="h-10 w-48" /><Skel className="h-5 w-full" /><Skel className="h-5 w-full" /><Skel className="h-5 w-2/3" /></div>
      ) : !pf ? (
        <div className="mt-4"><Notice tone="error" testId="text-portfolio-error">
          Your position could not be read{q.error ? `: ${errorText(q.error)}` : "."} Balances are unavailable, not zero.
          <button type="button" onClick={() => q.refetch()} className={`ml-2 font-semibold text-primary link-u ${focus}`} data-testid="button-retry-portfolio">Retry</button>
        </Notice></div>
      ) : (
        <div className="animate-in fade-in duration-500">
          <div className="mt-5 grid sm:grid-cols-2 gap-5">
            <div><div className="label">Estimated position value after exit costs and fee</div><div className="mt-1"><Amt value={pf.currentNetHype} decimals={HYPE_DECIMALS} unit="HYPE" big testId="text-net-hype" /></div></div>
            <div><div className="label">Deposited HYPE still in the vault (cost basis)</div><div className="mt-1"><Amt value={pf.feeBasisHype} decimals={HYPE_DECIMALS} unit="HYPE" big testId="text-basis-hype" /></div></div>
          </div>
          <dl className="mt-5 border-t hairline divide-y divide-border">
            <Row k="Estimated gain or loss if you exited now (not paid out)" testId="text-position-result"><Amt value={pf.netResultHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Deposits in indexed history" testId="text-lifetime-deposited">{act?.depositedHype != null ? <Amt value={act.depositedHype} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable>{act && !act.complete ? "History still indexing" : "Unavailable"}</Unavailable>}</Row>
            <Row k="Withdrawals in indexed history" testId="text-lifetime-withdrawn">{act?.withdrawnHype != null ? <Amt value={act.withdrawnHype} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable>{act && !act.complete ? "History still indexing" : "Unavailable"}</Unavailable>}</Row>
            <Row k="Realized result in indexed history" testId="text-position-realized">{act?.realizedNetResultHype != null ? <Amt value={act.realizedNetResultHype} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable>{act && !act.complete ? "History still indexing" : "Unavailable"}</Unavailable>}</Row>
            <Row k="Available shares" testId="text-available-shares"><Amt value={pf.availableShares} decimals={SHARE_DECIMALS} unit="shares" /></Row>
            <Row k="Shares in a pending request" testId="text-pending-shares"><Amt value={pf.pendingShares} decimals={SHARE_DECIMALS} unit="shares" /></Row>
            <Row k="Gross value"><Amt value={pf.currentGrossHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Estimated performance fee"><Amt value={pf.estimatedPerformanceFeeHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Vault liquid HYPE now"><Amt value={pf.vaultState.availableLiquidityHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
          </dl>
          {act?.indexedThroughBlock != null && <p className="mt-3 text-sm text-muted-foreground">History totals cover confirmed events through block {act.indexedThroughBlock.toLocaleString()}.{!act.complete && " Newer blocks are still indexing; these are not current lifetime totals."}</p>}
          <p className="mt-4 text-[13.5px] text-muted-foreground">Shares are your portion of the actual collateral. HYPE figures simulate an exit at block {pf.block.number.toLocaleString()} ({new Date(pf.block.timestamp * 1000).toLocaleString()}); they are not guaranteed payouts. The cost basis is what remains of your deposits after earlier withdrawals, so it can be lower than your lifetime deposits. Your Elysium execution gas is separate.</p>
        </div>
      )}
    </section>
  );
}

/* ---------- actions ---------- */

type Sender = (intent: Intent, action: string) => Promise<void>;

function DepositForm({ account, vault, walletId, canWrite, depositsOpen, serviceReady, send, sending }: { account: string; vault: string; walletId: string; canWrite: boolean; depositsOpen: boolean | null | undefined; serviceReady: boolean; send: Sender; sending: boolean }) {
  const [amount, setAmount] = useState("");
  const [quote, setQuote] = useState<{ key: string; q: Awaited<ReturnType<typeof quoteDeposit>> } | null>(null);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const key = `${walletId}|${account}|${vault}|${amount}`;
  const current = quote?.key === key ? quote.q : null;
  const open = depositsOpen === true && serviceReady;
  useEffect(() => { setErr(null); }, [key]);

  const getQuote = async () => {
    setBusy(true); setErr(null); setConfirmed(null);
    try { const q = await quoteDeposit(vaultReader, vault, account, amount.trim()); setQuote({ key, q }); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      {!open && <Notice tone="warn" testId="text-deposits-closed">{!serviceReady ? "New deposits are paused until management and transaction history are ready. This does not change withdrawal availability." : depositsOpen === false ? "Deposits are closed on the vault right now." : "Deposit availability is unknown, so deposits are disabled."}</Notice>}
      <div>
        <label htmlFor="deposit-amount" className="label">Amount of HYPE to deposit</label>
        <div className="mt-2 flex items-center rounded-xl border hairline bg-background/50 focus-within:border-primary/70 transition-colors">
          <input id="deposit-amount" inputMode="decimal" autoComplete="off" placeholder="0.0" value={amount} onChange={(e) => setAmount(e.target.value)}
            className="flex-1 min-w-0 bg-transparent px-4 py-3.5 font-display text-3xl outline-none" data-testid="input-deposit-amount" />
          <span className="px-4 text-[15px] font-semibold text-muted-foreground">HYPE</span>
        </div>
      </div>
      <Btn variant="ghost" onClick={getQuote} disabled={!amount || busy || !open} testId="button-quote-deposit">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Get quote</Btn>
      {err && <Notice tone="error" testId="text-deposit-error">{err}</Notice>}
      {current && (
        <div className="border-t hairline pt-4 animate-in fade-in slide-in-from-bottom-1 duration-300" data-testid="panel-deposit-quote">
          <dl className="divide-y divide-border">
            <Row k="Maximum HYPE budget"><Amt value={BigInt(current.intent.value).toString()} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Quoted share capacity" testId="text-expected-shares"><Amt value={current.expectedShares} decimals={SHARE_DECIMALS} unit="shares" /></Row>
            <Row k="Shares to purchase" testId="text-min-shares"><Amt value={current.minimumShares} decimals={SHARE_DECIMALS} unit="shares" /></Row>
            <Row k="Estimated HYPE spent"><Amt value={current.estimatedSpentHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Estimated HYPE refunded"><Amt value={current.estimatedRefundHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
          </dl>
          <label className="mt-3 flex gap-3 items-start text-[14.5px] cursor-pointer">
            <input type="checkbox" checked={confirmed === key} onChange={(e) => setConfirmed(e.target.checked ? key : null)} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" data-testid="checkbox-confirm-deposit" />
            <span>I am buying this quantity of proportional position shares within my HYPE budget. Unspent HYPE is refunded, execution gas is separate, and my holdings can lose value. No token approval is needed.</span>
          </label>
          <div className="mt-4"><Btn onClick={() => send(current.intent, "deposit")} disabled={confirmed !== key || !canWrite || !open || sending} testId="button-send-deposit">{sending && <Loader2 className="h-4 w-4 animate-spin" />}Deposit in wallet</Btn></div>
        </div>
      )}
    </div>
  );
}

function WithdrawForm({ account, vault, walletId, canWrite, pf, send, sending }: { account: string; vault: string; walletId: string; canWrite: boolean; pf?: HydraChainPortfolio; send: Sender; sending: boolean }) {
  const [amount, setAmount] = useState("");
  const [selection, setSelection] = useState<"amount" | "all" | "gains">("amount");
  const [quote, setQuote] = useState<{ key: string; q: Awaited<ReturnType<typeof quoteWithdrawalAmount>> } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const key = `${walletId}|${account}|${vault}|${selection}|${amount}`;
  const current = quote?.key === key ? quote.q : null;
  useEffect(() => { setErr(null); setConfirmed(false); }, [key]);
  const liquidity = pf ? BigInt(pf.vaultState.availableLiquidityHype) : null;
  const canRedeem = current !== null;

  const getQuote = async () => {
    setBusy(true); setErr(null); setConfirmed(false); setQuote(null);
    try { const q = await quoteWithdrawalAmount(vaultReader, vault, account, selection, amount.trim()); setQuote({ key, q }); }
    catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Withdrawal amount">
        {([["amount", "Choose HYPE amount"], ["gains", "Estimated gains"], ["all", "Withdraw all"]] as const).map(([value, title]) =>
          <button key={value} type="button" aria-pressed={selection === value} onClick={() => setSelection(value)}
            className={`chip ${focus} ${selection === value ? "text-primary border-primary/60" : ""}`}
            data-testid={`button-withdraw-${value}`}>{title}</button>)}
      </div>
      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="withdraw-amount" className="label">{selection === "amount" ? "Target HYPE to withdraw" : selection === "all" ? "Withdraw your available position" : "Withdraw estimated gains"}</label>
          <span className="label">Available: {pf ? <Amt value={pf.availableShares} decimals={SHARE_DECIMALS} unit="shares" /> : <Unavailable />}</span>
        </div>
        {selection === "amount" && <div className="mt-2 flex items-center rounded-xl border hairline bg-background/50 focus-within:border-primary/70 transition-colors">
          <input id="withdraw-amount" inputMode="decimal" autoComplete="off" placeholder="0.0" value={amount} onChange={(e) => setAmount(e.target.value)}
            className="flex-1 min-w-0 bg-transparent px-4 py-3.5 font-display text-3xl outline-none" data-testid="input-withdraw-amount" />
          <button type="button" disabled={!pf || pf.availableShares === "0"} onClick={() => setSelection("all")}
            className={`chip mr-2 disabled:opacity-40 ${focus}`} data-testid="button-max-shares">Max</button>
          <span className="pr-4 text-[15px] font-semibold text-muted-foreground">HYPE</span>
        </div>}
        <p className="mt-3 text-sm text-muted-foreground">{selection === "all"
          ? "Redeems every available share. Shares already in a pending request are handled separately below."
          : selection === "gains"
            ? "Targets the available position value above its remaining deposit cost basis. Gains are not a separate reward balance and principal is not guaranteed."
            : "HYPE is an estimated target. Your quote shows the actual shares to redeem and the minimum HYPE you approve."}</p>
      </div>
      <Btn variant="ghost" onClick={getQuote} disabled={(selection === "amount" && !amount) || busy || sending} testId="button-quote-withdraw">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Get quote</Btn>
      {err && <Notice tone="error" testId="text-withdraw-error">{err}</Notice>}
      {current && (
        <div className="border-t hairline pt-4 animate-in fade-in slide-in-from-bottom-1 duration-300" data-testid="panel-withdraw-quote">
          <dl className="divide-y divide-border">
            <Row k="Target HYPE"><Amt value={current.targetHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Shares to redeem"><Amt value={current.shares} decimals={SHARE_DECIMALS} unit="shares" /></Row>
            <Row k="Gross value now"><Amt value={current.grossHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Performance fee"><Amt value={current.feeHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Net to you now" testId="text-quote-net"><Amt value={current.netHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Minimum HYPE accepted" testId="text-quote-min"><Amt value={current.minimumHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
            <Row k="Vault liquid HYPE">{liquidity !== null ? <Amt value={liquidity.toString()} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable />}</Row>
          </dl>
          <label className="mt-4 flex items-start gap-3 text-sm">
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-1 h-4 w-4" data-testid="checkbox-confirm-withdraw" />
            <span>I reviewed these shares and the minimum HYPE accepted. This reduces my position, execution gas is additional, and settlement depends on pool liquidity and network conditions.</span>
          </label>
          <div className="mt-4 grid sm:grid-cols-2 gap-3">
            <Btn onClick={() => send(current.redeemIntent, "redeem")} disabled={!confirmed || !canRedeem || !canWrite || sending} testId="button-send-redeem">Withdraw in wallet</Btn>
            <Btn variant="ghost" onClick={() => send(current.requestIntent, "request")} disabled={!confirmed || !canWrite || sending} testId="button-send-request">Request withdrawal</Btn>
          </div>
          <p className="mt-3 text-[13.5px] text-muted-foreground">
            Redemption unwinds your proportional LP holdings and cash share. Pool trading fees and Elysium execution gas apply.
            {" "}A request does not fix its value. Settlement must meet your minimum using the actual proceeds available then.
          </p>
        </div>
      )}
      <UnquotedWithdrawal account={account} vault={vault} walletId={walletId} canWrite={canWrite} sending={sending} send={send} />
    </div>
  );
}

function UnquotedWithdrawal({ account, vault, walletId, canWrite, sending, send }: {
  account: string; vault: string; walletId: string; canWrite: boolean; sending: boolean; send: Sender;
}) {
  const [minimum, setMinimum] = useState("");
  const [prepared, setPrepared] = useState<{ key: string; review: Awaited<ReturnType<typeof prepareUnquotedWithdrawal>> } | null>(null);
  const key = `${account}|${vault}|${walletId}|${minimum}`;
  const review = prepared?.key === key ? prepared.review : null;
  const [ack, setAck] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setPrepared(null); setAck(false); setError(null); }, [key]);
  return <details className="border-t hairline pt-4" data-testid="panel-unquoted-withdrawal">
    <summary className="cursor-pointer text-sm font-semibold">Request an exit when a quote is unavailable</summary>
    <p className="mt-3 text-sm text-muted-foreground">You can request all available shares without pricing the pools. Enter your own minimum HYPE. This records a request, not an immediate payment. Claiming still requires sufficient actual proceeds; you can change the minimum or cancel later.</p>
    <label className="label block mt-3" htmlFor="unquoted-minimum">Your minimum HYPE for all available shares</label>
    <input id="unquoted-minimum" value={minimum} onChange={e => setMinimum(e.target.value)} inputMode="decimal" placeholder="0.0"
      className={`mt-2 w-full border hairline rounded-xl bg-background/50 p-3 mono ${focus}`} data-testid="input-unquoted-minimum" />
    <div className="mt-3"><Btn variant="ghost" testId="button-prepare-unquoted" disabled={!minimum || busy || sending} onClick={async () => {
      setBusy(true); setError(null); setAck(false); setPrepared(null);
      try { setPrepared({ key, review: await prepareUnquotedWithdrawal(vaultReader, vault, account, minimum.trim()) }); }
      catch(e) { setError(errorText(e)); } finally { setBusy(false); }
    }}>{busy ? "Reading available shares" : "Prepare request"}</Btn></div>
    {review && <div className="mt-4">
      <dl><Row k="Shares in this request"><Amt value={review.shares} decimals={SHARE_DECIMALS} unit="shares" /></Row>
        <Row k="Minimum HYPE accepted"><Amt value={review.minimumHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row></dl>
      <label className="flex gap-3 text-sm mt-3"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)} data-testid="checkbox-confirm-unquoted" />
        <span>I chose this minimum without an exit quote. This moves all available shares into a pending request and does not guarantee when or how much HYPE can be paid.</span></label>
      <div className="mt-3"><Btn testId="button-send-unquoted" disabled={!ack || !canWrite || sending}
        onClick={() => send(review.requestIntent, "request")}>Request in wallet</Btn></div>
    </div>}
    {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
  </details>;
}

function ActionsPanel(props: { account: string | null; vault: string | null; walletId: string; status?: HydraChainStatus; pf?: HydraChainPortfolio; send: Sender; sending: boolean }) {
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  const { account, vault, status } = props;
  const canWrite = status?.ready === true;
  return (
    <section className={card} aria-label="Deposit or withdraw" data-testid="panel-actions">
      <div className="grid grid-cols-2 border hairline rounded-full p-1" role="tablist" aria-label="Vault action">
        {(["deposit", "withdraw"] as const).map((t) => (
          <button key={t} type="button" role="tab" id={`tab-${t}`} aria-controls="action-panel" aria-selected={tab === t} onClick={() => setTab(t)}
            className={`py-2 rounded-full text-[15px] font-semibold capitalize transition-colors ${focus} ${tab === t ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`} data-testid={`tab-${t}`}>{t}</button>
        ))}
      </div>
      <div id="action-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="mt-5">
        <p className="text-[14.5px] text-muted-foreground mb-4">{tab === "deposit" ? "You send HYPE and receive vault shares. No $HYDRA and no token approval are needed." : "You return shares and receive HYPE at their current value, after any performance fee on gains. Requests can be made anytime with no lockup, but settlement is not guaranteed to be instant."}</p>
        {!canWrite && <div className="mb-4"><Notice tone="warn" testId="text-writes-disabled">Transactions are disabled because the HYDRA relay is not ready. You can still view your position.</Notice></div>}
        {!account ? <p className="text-[15px]">Connect a wallet first.</p>
          : !vault ? <Notice testId="text-actions-no-vault">No vault contract is configured, so quotes are unavailable.</Notice>
          : tab === "deposit"
            ? <DepositForm key={`${account}${vault}`} account={account} vault={vault} walletId={props.walletId} canWrite={canWrite} depositsOpen={status?.depositsOpen} serviceReady={status?.depositsReady === true} send={props.send} sending={props.sending} />
            : <WithdrawForm key={`${account}${vault}`} account={account} vault={vault} walletId={props.walletId} canWrite={canWrite} pf={props.pf} send={props.send} sending={props.sending} />}
      </div>
    </section>
  );
}

/* ---------- pending request ---------- */

function PendingPanel({ account, vault, canWrite, pf, send, sending }: { account: string; vault: string; canWrite: boolean; pf?: HydraChainPortfolio; send: Sender; sending: boolean }) {
  const q = useQuery({ queryKey: ["hydra-pending-request", vault, account], queryFn: () => readPendingRequest(vaultReader, vault, account), refetchInterval: 30_000 });
  const [minText, setMinText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const req = q.data;
  const live = req && pf?.pending && pf.pending.id === req.id ? pf.pending : null;

  if (q.isLoading) return <section className={card}><Skel className="h-6 w-48" /><Skel className="h-5 w-full mt-4" /></section>;
  if (q.error) return <section className={card} data-testid="panel-pending"><Notice tone="error">Your pending request could not be read: {errorText(q.error)} <button type="button" onClick={() => q.refetch()} className="font-semibold text-primary link-u">Retry</button></Notice></section>;
  if (!req) return null;

  const act = (fn: () => Intent, action: string) => { setErr(null); try { void send(fn(), action); } catch (e) { setErr(errorText(e)); } };
  return (
    <section className={`${card} border-accent/40`} aria-labelledby="pending-title" data-testid="panel-pending">
      <div className="eyebrow">Withdrawal request #{req.id}</div>
      <h2 id="pending-title" className="font-display-sm text-2xl mt-2">Pending withdrawal</h2>
      <dl className="mt-4 border-t hairline divide-y divide-border">
        <Row k="Shares" testId="text-request-shares"><Amt value={req.shares} decimals={SHARE_DECIMALS} unit="shares" /></Row>
        <Row k="Your minimum" testId="text-request-min"><Amt value={req.minHype} decimals={HYPE_DECIMALS} unit="HYPE" /></Row>
        <Row k="Net value now">{live ? <Amt value={live.currentNetHype} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable>Valuation unavailable</Unavailable>}</Row>
        <Row k="Claimable now">{live ? (live.hasLiquidity && live.minimumMet ? "Yes" : !live.hasLiquidity ? "Waiting for liquidity" : "Below your minimum") : <Unavailable />}</Row>
      </dl>
      <p className="mt-3 text-[13.5px] text-muted-foreground">The amount paid is set when you claim, not when you requested. You can cancel to get your shares back, or change the minimum, even if valuation is unavailable.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Btn onClick={() => act(() => requestIntent(vault, account, "claim", req.id), "claim")} disabled={!canWrite || sending || !!live && (!live.hasLiquidity || !live.minimumMet)} testId="button-claim">Claim in wallet</Btn>
        <Btn variant="ghost" onClick={() => act(() => requestIntent(vault, account, "cancel", req.id), "cancel")} disabled={!canWrite || sending} testId="button-cancel-request">Cancel request</Btn>
      </div>
      <div className="mt-5">
        <label htmlFor="new-min" className="label">New minimum HYPE</label>
        <div className="mt-2 flex flex-col sm:flex-row gap-3">
          <input id="new-min" inputMode="decimal" value={minText} onChange={(e) => { setMinText(e.target.value); setErr(null); }} placeholder="0.0"
            className={`flex-1 min-w-0 rounded-xl border hairline bg-background/50 px-4 py-2.5 mono ${focus}`} data-testid="input-new-minimum" />
          <Btn variant="ghost" disabled={!canWrite || sending || !minText} testId="button-update-minimum"
            onClick={() => act(() => { parseAmount(minText.trim()); return requestIntent(vault, account, "minimum", req.id, minText.trim()); }, "minimum")}>Update minimum</Btn>
        </div>
      </div>
      {err && <div className="mt-3"><Notice tone="error" testId="text-pending-error">{err}</Notice></div>}
    </section>
  );
}

/* ---------- transaction tracker ---------- */

const UNKNOWN_AFTER_MS = 10 * 60_000;

function TxTracker({ tx, onClear, onLanded, onCancel, cancelling }: { tx: { hash: string; action: string; submittedAt: number }; onClear: () => void; onLanded: () => void; onCancel: () => Promise<void>; cancelling: boolean }) {
  const q = useGetHydraChainTransaction(tx.hash, {
    query: {
      queryKey: getGetHydraChainTransactionQueryKey(tx.hash),
      retry: false,
      refetchInterval: (query) => (query.state.data?.executionSucceeded != null || query.state.data?.status === "cancelled" ? false : 4000),
    },
  });
  const landedFor = useRef<string | null>(null);
  const d = q.data;
  useEffect(() => {
    if (d?.executionSucceeded === true && landedFor.current !== tx.hash) { landedFor.current = tx.hash; onLanded(); }
  }, [d?.executionSucceeded, tx.hash, onLanded]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(t); }, []);
  const stale = now - tx.submittedAt > UNKNOWN_AFTER_MS;

  let tone: "ok" | "error" | "warn" | "info" = "info"; let title: string; let body: string;
  if (d?.executionSucceeded === true) { tone = "ok"; title = "Landed on Elysium"; body = "The transaction executed successfully. Your balances have been refreshed."; }
  else if (d?.executionSucceeded === false) { tone = "error"; title = "Execution failed on Elysium"; body = `The transaction was included but did not succeed${d.errorCode ? ` (${d.errorCode})` : ""}. No vault change took effect.`; }
  else if (d && d.status === "held") { tone = "warn"; title = "Awaiting posting"; body = d.errorCode === "posting_budget"
    ? "The shared 0.03 HYPE sponsorship budget is exhausted or reserved for exits. Your signed transaction is waiting for the next UTC day. Adding gas funds does not increase this daily limit. Do not sign it again."
    : d.errorCode === "gas_wallet_unfunded"
      ? "The platform posting wallet needs HYPE on HyperEVM. Your signed transaction is waiting; contact the operator and do not sign it again."
      : d.errorCode === "simulation_failed"
        ? "The approved call does not currently simulate successfully. Pool liquidity or your approved minimum may have changed. Do not sign another transaction with this nonce before resolving its status."
        : `The relay is holding this transaction${d.errorCode ? ` (${d.errorCode})` : ""}. It has not executed. Check its status before signing again.`; }
  else if (d?.status === "cancelled") { tone = "warn"; title = "Removed from the HYDRA queue"; body = "HYDRA will not post this transaction. Its signature is not revoked onchain. Prepare a fresh transaction; confirmation using the same nonce supersedes the old signature."; }
  else if (d && /fail|reject/i.test(d.status)) { tone = "error"; title = "Not executed"; body = `Relay status: ${d.status}${d.errorCode ? ` (${d.errorCode})` : ""}. It has not executed on Elysium.`; }
  else if (stale) { tone = "warn"; title = "Outcome not known yet"; body = "This is taking longer than usual. It has not been confirmed as succeeded or failed. Check the explorer before trying again."; }
  else { title = "Waiting for Elysium execution"; body = d ? `Relay status: ${d.status}.` : q.error ? "The relay has not reported this transaction yet." : "Checking status."; }

  return (
    <Notice tone={tone} testId="panel-tx-status">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 font-semibold">
          {tone === "info" && <Loader2 className="h-4 w-4 animate-spin" />}{tone === "error" && <AlertTriangle className="h-4 w-4" />}{tone === "ok" && <Check className="h-4 w-4 text-primary" />}
          <span data-testid="text-tx-status">{title}</span>
        </div>
        <button type="button" onClick={onClear} aria-label="Dismiss" className={`rounded ${focus}`} data-testid="button-clear-tx"><X className="h-4 w-4" /></button>
      </div>
      <p className="mt-1">{body}</p>
      <div className="mt-2 grid gap-1 text-[13.5px]">
        <div>Action: <span className="capitalize">{tx.action}</span></div>
        <div>Elysium transaction: <a href={txUrl(tx.hash)} target="_blank" rel="noreferrer" className="mono text-primary link-u" data-testid="link-tx-explorer">{shortHash(tx.hash)}</a></div>
        {d && <div>HyperEVM posting: {d.postingHash ? <span className="mono">{shortHash(d.postingHash)}</span> : "not posted yet"}{d.postingHash && (d.postingConfirmed ? ", confirmed" : ", awaiting confirmation")}. Posting is separate from execution.</div>}
      </div>
      {d?.canCancel && <div className="mt-4">
        <p className="text-sm">If you no longer want this unposted call, you can approve removing it from HYDRA with a wallet message. This does not revoke the original signature onchain. Removal is blocked once posting has been reserved.</p>
        <button type="button" onClick={() => void onCancel()} disabled={cancelling} className={`btn-ghost mt-3 ${focus} disabled:opacity-50`} data-testid="button-cancel-unposted">
          {cancelling ? "Check your wallet" : "Remove unposted transaction"}</button>
      </div>}
    </Notice>
  );
}

/* ---------- activity ---------- */

function ActivityPanel({ account, q, pf }: { account: string | null; q: { data?: HydraChainActivity; isLoading: boolean; error: unknown; refetch: () => void }; pf?: HydraChainPortfolio }) {
  const a = q.data;
  return (
    <section className="mt-14" aria-labelledby="act-title" data-testid="panel-activity">
      <h2 id="act-title" className="font-display-sm text-2xl border-b hairline pb-4">Your activity</h2>
      {!account ? <p className="mt-6 text-muted-foreground">Connect a wallet to see your confirmed vault history.</p>
        : q.isLoading ? <div className="mt-6 space-y-3"><Skel className="h-16 w-full" /><Skel className="h-12 w-full" /><Skel className="h-12 w-full" /></div>
        : !a ? <div className="mt-6"><Notice tone="error" testId="text-activity-error">History could not be loaded{q.error ? `: ${errorText(q.error)}` : "."} <button type="button" onClick={() => q.refetch()} className="font-semibold text-primary link-u" data-testid="button-retry-activity">Retry</button></Notice></div>
        : (
          <div className="mt-6 grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)] gap-6 animate-in fade-in duration-500">
            <div className={card}>
              <div className="label">Confirmed totals through the indexed block</div>
              {a.indexedThroughBlock !== null ? (
                <dl className="mt-3 divide-y divide-border">
                  <Row k="Deposited" testId="text-total-deposited">{a.depositedHype != null ? <Amt value={a.depositedHype} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable />}</Row>
                  <Row k="Withdrawn" testId="text-total-withdrawn">{a.withdrawnHype != null ? <Amt value={a.withdrawnHype} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable />}</Row>
                  <Row k="Performance fees paid">{a.performanceFeesHype != null ? <Amt value={a.performanceFeesHype} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable />}</Row>
                  <Row k="Realized net result" testId="text-realized-result">{a.realizedNetResultHype != null ? <Amt value={a.realizedNetResultHype} decimals={HYPE_DECIMALS} unit="HYPE" /> : <Unavailable />}</Row>
                </dl>
              ) : (
                <p className="mt-3 text-[15px]" data-testid="text-activity-syncing">History has not yet been indexed. Unavailable history is not the same as zero.</p>
              )}
              {!a.complete && a.indexedThroughBlock !== null && <p className="mt-3 text-sm text-muted-foreground" data-testid="text-activity-syncing">Newer blocks are still indexing. These totals cover confirmed events through block {a.indexedThroughBlock.toLocaleString()}, not current lifetime totals. Target: {a.confirmedTargetBlock.toLocaleString()}.</p>}
              <p className="mt-4 text-[13.5px] text-muted-foreground">Realized result{a.indexedThroughBlock != null ? ` through block ${a.indexedThroughBlock.toLocaleString()}` : ""} and current position result{pf ? ` at block ${pf.block.number.toLocaleString()}` : ""} are separate snapshots. They are not added together as an exact all time return.</p>
            </div>
            <div className="min-w-0">
              <div className="label mb-3">Latest {Math.min(a.events.length, 50)} confirmed events</div>
              {a.events.length === 0 ? (
                <div className="border-t hairline py-8" data-testid="text-no-events">
                  <div className="font-display-sm text-xl">No confirmed vault events yet</div>
                  <p className="text-[14.5px] text-muted-foreground mt-2">Deposits, withdrawals and requests from this address will appear here once confirmed. <Link href="/docs/how-it-works" className="text-primary link-u">How the vault works</Link></p>
                </div>
              ) : (
                <ul className="divide-y divide-border border-y hairline">
                  {a.events.slice(0, 50).map((e) => (
                    <li key={e.id} className="py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1" data-testid={`row-event-${e.id}`}>
                      <div className="min-w-0">
                        <div className="font-medium capitalize">{e.kind.replace(/[_-]+/g, " ")}{e.requestId ? ` #${e.requestId}` : ""}</div>
                        <div className="label">{new Date(e.timestamp).toLocaleString()} · block {e.blockNumber.toLocaleString()}</div>
                      </div>
                      <div className="text-right text-[14.5px] grid">
                        {e.amountHype != null && <Amt value={e.amountHype} decimals={HYPE_DECIMALS} unit="HYPE" />}
                        {e.shares != null && <Amt value={e.shares} decimals={SHARE_DECIMALS} unit="shares" />}
                        {e.feeHype != null && e.feeHype !== "0" && <span className="label">fee <Amt value={e.feeHype} decimals={HYPE_DECIMALS} unit="HYPE" /></span>}
                        <a href={txUrl(e.transactionHash)} target="_blank" rel="noreferrer" className="mono text-[13px] text-primary link-u" data-testid={`link-event-${e.id}`}>{shortHash(e.transactionHash)}</a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
    </section>
  );
}

/* ---------- dashboard ---------- */

export function useChainStatus() {
  return useGetHydraChainStatus({ query: { queryKey: getGetHydraChainStatusQueryKey(), refetchInterval: 30_000 } });
}

export function VaultDashboard() {
  const w = useWallet();
  const qc = useQueryClient();
  const statusQ = useChainStatus();
  const status = statusQ.data;
  const vault = status?.vaultAddress ?? null;
  const account = w.account;
  const acct = account ?? "";

  const portfolioQ = useGetHydraChainPortfolio(acct, { query: { enabled: !!account && !!vault, queryKey: getGetHydraChainPortfolioQueryKey(acct), refetchInterval: 30_000, retry: false } });
  const activityQ = useGetHydraChainActivity(acct, { query: { enabled: !!account, queryKey: getGetHydraChainActivityQueryKey(acct), refetchInterval: 60_000, retry: false } });
  const pf = portfolioQ.data && sameAddress(portfolioQ.data.account, account) ? portfolioQ.data : undefined;
  const { tx, track, clear } = useTrackedTx(account);

  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState<string | null>(null);
  const [gatewayUrl, setGatewayUrl] = useState<string | null>(null);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupOk, setSetupOk] = useState(false);
  useEffect(() => { setSendErr(null); setGatewayUrl(null); setSetupOk(false); }, [account, w.active]);

  const accountRef = useRef(account); accountRef.current = account;
  const refreshAll = useRef(() => {
    const a = accountRef.current; if (!a) return;
    void qc.invalidateQueries({ queryKey: getGetHydraChainPortfolioQueryKey(a) });
    void qc.invalidateQueries({ queryKey: getGetHydraChainActivityQueryKey(a) });
    void qc.invalidateQueries({ queryKey: ["hydra-pending-request"] });
  }).current;

  const send: Sender = async (intent, action) => {
    if (!w.active || !account) return;
    if (!status?.ready) { setSendErr("The HYDRA relay is not ready, so transactions are disabled."); return; }
    setSending(true); setSendErr(null); setGatewayUrl(null);
    try {
      const hash = await sendVaultIntent(w.active.provider, intent, hydraRpcUrl());
      track(hash, action);
    } catch (e) {
      if (e instanceof GatewaySetupError) setGatewayUrl(e.rpcUrl); else setSendErr(errorText(e));
    } finally { setSending(false); }
  };
  const cancelUnposted = async () => {
    if (!w.active || !account || !tx || !sameAddress(tx.account, account) || sending) return;
    setSending(true); setSendErr(null);
    const hash = tx.hash;
    try {
      const accounts = await w.active.provider.request({ method: "eth_accounts" });
      if (!Array.isArray(accounts) || !sameAddress(accounts[0], account)) throw new Error("Your selected wallet changed. Reconnect before approving removal.");
      const expiresAt = Math.floor(Date.now() / 1000) + 300;
      const signature = await w.active.provider.request({ method: "personal_sign",
        params: [hexlify(toUtf8Bytes(relayCancellationMessage(hash, account, expiresAt))), account] });
      if (typeof signature !== "string") throw new Error("The wallet did not return a cancellation signature.");
      await cancelHydraChainTransaction(hash, { account, expiresAt, signature });
      await qc.invalidateQueries({ queryKey: getGetHydraChainTransactionQueryKey(hash) });
      refreshAll();
    } catch(e) { setSendErr(errorText(e)); }
    finally { setSending(false); }
  };

  const setup = async () => {
    if (!w.active || !status?.ready) return;
    setSetupBusy(true); setSendErr(null); setGatewayUrl(null); setSetupOk(false);
    try { await setupElysium(w.active.provider, hydraRpcUrl()); setSetupOk(true); }
    catch (e) { if (e instanceof GatewaySetupError) setGatewayUrl(e.rpcUrl); else setSendErr(errorText(e)); }
    finally { setSetupBusy(false); void w.refreshChain(); }
  };

  return (
    <div className="mt-8 space-y-6" data-testid="vault-dashboard">
      {statusQ.isLoading ? <Skel className="h-12 w-full rounded-xl" />
        : statusQ.error || !status ? (
          <Notice tone="error" testId="text-status-error">Relay status could not be loaded{statusQ.error ? `: ${errorText(statusQ.error)}` : "."} Transactions are disabled. <button type="button" onClick={() => statusQ.refetch()} className="font-semibold text-primary link-u" data-testid="button-retry-status">Retry</button></Notice>
        ) : !status.ready ? (
          <Notice tone="warn" testId="text-relay-not-ready">
            <div className="font-semibold">Live transactions are not enabled</div>
            <p className="mt-1">You can connect and view, but deposits and withdrawals are switched off until the relay is ready.{!vault ? " No vault contract is configured yet." : ""}</p>
            {status.blockers.length > 0 && <ul className="mt-2 list-disc pl-5 text-[13.5px]">{status.blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
          </Notice>
        ) : null}

      <WalletBar w={w} status={status} onSetup={setup} setupBusy={setupBusy} />
      {setupOk && <Notice tone="ok" testId="text-setup-ok">Your wallet is on Elysium and the HYDRA RPC identity was verified.</Notice>}
      {gatewayUrl && <GatewayHelp rpcUrl={gatewayUrl} onClose={() => setGatewayUrl(null)} />}
      {sendErr && <Notice tone="error" testId="text-send-error">{sendErr}</Notice>}
      {sending && <Notice testId="text-sending"><span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Confirm the transaction in your wallet.</span></Notice>}
      {tx && sameAddress(tx.account, account) && <TxTracker key={tx.hash} tx={tx} onClear={clear} onLanded={refreshAll} onCancel={cancelUnposted} cancelling={sending} />}

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-6 items-start">
        <div className="space-y-6 min-w-0">
          <PositionPanel account={account} vault={vault} q={portfolioQ} act={activityQ.data} />
          {account && vault && <PendingPanel key={`${account}${vault}`} account={account} vault={vault} canWrite={status?.ready === true} pf={pf} send={send} sending={sending} />}
        </div>
        <ActionsPanel account={account} vault={vault} walletId={w.active?.id ?? ""} status={status} pf={pf} send={send} sending={sending} />
      </div>

      <ActivityPanel account={account} q={activityQ} pf={pf} />
    </div>
  );
}
