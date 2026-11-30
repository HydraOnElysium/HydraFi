import { useCallback, useEffect, useState } from "react";
import { getAddress } from "ethers";
import type { WalletProvider } from "@workspace/hydra-relay/browser";
import { errorText } from "@/lib/vault-chain";

export interface DiscoveredWallet { id: string; name: string; icon?: string; provider: WalletProvider }
interface Eip6963Detail { info?: { uuid?: string; name?: string; icon?: string }; provider?: WalletProvider }

export function useWallet() {
  const [wallets, setWallets] = useState<DiscoveredWallet[]>([]);
  const [discovered, setDiscovered] = useState(false);
  const [active, setActive] = useState<DiscoveredWallet | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const found = new Map<string, DiscoveredWallet>();
    const publish = () => setWallets(Array.from(found.values()));
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent<Eip6963Detail>).detail;
      if (!d?.info?.uuid || !d.provider || typeof d.provider.request !== "function") return;
      found.set(d.info.uuid, { id: d.info.uuid, name: d.info.name || "Browser wallet", icon: d.info.icon, provider: d.provider });
      publish();
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const timer = window.setTimeout(() => {
      const eth = (window as unknown as { ethereum?: WalletProvider & { isMetaMask?: boolean } }).ethereum;
      if (found.size === 0 && eth && typeof eth.request === "function") {
        found.set("injected", { id: "injected", name: eth.isMetaMask ? "MetaMask" : "Browser wallet", provider: eth });
        publish();
      }
      setDiscovered(true);
    }, 600);
    return () => { window.removeEventListener("eip6963:announceProvider", onAnnounce); window.clearTimeout(timer); };
  }, []);

  const disconnect = useCallback(() => { setActive(null); setAccount(null); setChainId(null); setError(null); }, []);

  useEffect(() => {
    const p = active?.provider;
    if (!p?.on) return;
    const onAccounts = (...args: unknown[]) => {
      const list = args[0];
      if (!Array.isArray(list) || typeof list[0] !== "string") { disconnect(); return; }
      try { setAccount(getAddress(list[0])); } catch { disconnect(); }
    };
    const onChain = (...args: unknown[]) => { if (typeof args[0] === "string") setChainId(args[0].toLowerCase()); };
    const onDisconnect = () => disconnect();
    p.on("accountsChanged", onAccounts);
    p.on("chainChanged", onChain);
    p.on("disconnect", onDisconnect);
    return () => {
      p.removeListener?.("accountsChanged", onAccounts);
      p.removeListener?.("chainChanged", onChain);
      p.removeListener?.("disconnect", onDisconnect);
    };
  }, [active, disconnect]);

  const connect = useCallback(async (w: DiscoveredWallet) => {
    setConnecting(w.id); setError(null);
    try {
      const accounts = await w.provider.request({ method: "eth_requestAccounts" });
      if (!Array.isArray(accounts) || typeof accounts[0] !== "string") throw new Error("The wallet did not share an account.");
      const cid = await w.provider.request({ method: "eth_chainId" });
      setActive(w);
      setAccount(getAddress(accounts[0]));
      setChainId(typeof cid === "string" ? cid.toLowerCase() : null);
    } catch (e) {
      setError(errorText(e));
    } finally { setConnecting(null); }
  }, []);

  const refreshChain = useCallback(async () => {
    if (!active) return;
    try { const cid = await active.provider.request({ method: "eth_chainId" }); if (typeof cid === "string") setChainId(cid.toLowerCase()); } catch { /* listener will update */ }
  }, [active]);

  return { wallets, discovered, active, account, chainId, connecting, error, connect, disconnect, refreshChain };
}
export type WalletState = ReturnType<typeof useWallet>;
