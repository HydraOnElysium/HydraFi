import { useGetHydraChainStatus, getGetHydraChainStatusQueryKey } from "@workspace/api-client-react";

/** Public copy follows actual contract and service readiness, never a launch date. */
export function useVaultAvailability() {
  const query = useGetHydraChainStatus({ query: {
    queryKey: getGetHydraChainStatusQueryKey(), staleTime: 10_000, refetchInterval: 20_000, retry: false,
  } });
  const status = query.isError ? undefined : query.data;
  const open = status?.ready === true && status.depositsReady === true && status.depositsOpen === true;
  const text = query.isError ? "Vault availability temporarily unavailable. Check the Vault page."
    : !status ? "Checking deposit availability."
    : open ? "Deposits are open on Elysium."
    : status.depositsOpen === false ? "Deposits are currently closed."
    : "New deposits are paused. Check the Vault page.";
  return { ...query, status, open, text, actionLabel: open ? "Open the vault" : "Preview the vault" };
}
