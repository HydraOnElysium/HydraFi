import { getAddress, verifyMessage } from "ethers";

export function relayCancellationMessage(hash: string, account: string, expiresAt: number): string {
  if (!/^0x[0-9a-f]{64}$/i.test(hash) || !Number.isSafeInteger(expiresAt)) throw new Error("Invalid cancellation request.");
  return [
    "Cancel an unposted HYDRA transaction",
    "Chain: Elysium 99901",
    `Account: ${getAddress(account)}`,
    `Transaction: ${hash.toLowerCase()}`,
    `Expires at Unix time: ${expiresAt}`,
    "Remove only this unposted transaction from the HYDRA queue.",
    "This does not revoke its signature onchain. A new confirmed transaction using the same nonce supersedes it.",
  ].join("\n");
}

export function assertRelayCancellation(hash: string, account: string, expiresAt: number, signature: string, now = Math.floor(Date.now() / 1000)) {
  if (!Number.isSafeInteger(expiresAt) || expiresAt < now || expiresAt > now + 600) {
    throw new Error("Cancellation approval expired. Review and sign a fresh cancellation.");
  }
  try {
    if (getAddress(verifyMessage(relayCancellationMessage(hash, account, expiresAt), signature)) === getAddress(account)) return;
  } catch { /* Never expose signature parsing errors or values. */ }
  throw new Error("Only this transaction's wallet can approve removing it from the queue");
}
