import { useCallback, useEffect, useState } from "react";

export interface TrackedTx { hash: string; account: string; action: string; submittedAt: number }
const KEY = "hydra:tracked-elysium-tx:v1";

function load(): Record<string, TrackedTx> {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
function save(map: Record<string, TrackedTx>) { try { localStorage.setItem(KEY, JSON.stringify(map)); } catch { /* storage unavailable */ } }

/** Stores only the public Elysium transaction hash per account. */
export function useTrackedTx(account: string | null) {
  const [tx, setTx] = useState<TrackedTx | null>(null);
  useEffect(() => {
    if (!account) { setTx(null); return; }
    const t = load()[account.toLowerCase()];
    setTx(t && /^0x[0-9a-f]{64}$/i.test(t.hash) ? t : null);
  }, [account]);
  const track = useCallback((hash: string, action: string) => {
    if (!account) return;
    const t = { hash, account, action, submittedAt: Date.now() };
    const m = load(); m[account.toLowerCase()] = t; save(m); setTx(t);
  }, [account]);
  const clear = useCallback(() => {
    if (!account) return;
    const m = load(); delete m[account.toLowerCase()]; save(m); setTx(null);
  }, [account]);
  return { tx, track, clear };
}
