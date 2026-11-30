import type { HydraOwnerTestTransaction } from "@workspace/api-client-react";
import { getAddress, Interface } from "ethers";

const redeem = new Interface(["function redeem(uint256 shares,uint256 minHype)"]);
const changed = () => new Error("The prepared intent changed. Prepare and review it again before signing.");

/** Refresh fees without changing the withdrawal floor the owner actually reviewed. */
export function preserveReviewedOwnerTestIntent(
  reviewed: HydraOwnerTestTransaction, fresh: HydraOwnerTestTransaction,
): HydraOwnerTestTransaction["transaction"] {
  const a = reviewed.transaction, b = fresh.transaction;
  if (reviewed.action !== fresh.action ||
    getAddress(reviewed.owner) !== getAddress(fresh.owner) ||
    getAddress(reviewed.vault) !== getAddress(fresh.vault) ||
    getAddress(a.from) !== getAddress(b.from) || getAddress(a.from) !== getAddress(reviewed.owner) ||
    getAddress(a.to) !== getAddress(b.to) || getAddress(a.to) !== getAddress(reviewed.vault) ||
    BigInt(a.chainId) !== BigInt(b.chainId) || BigInt(a.nonce) !== BigInt(b.nonce) ||
    BigInt(a.value) !== BigInt(b.value)) throw changed();

  if (reviewed.action !== "withdraw") {
    if (reviewed.intentId !== fresh.intentId || a.data.toLowerCase() !== b.data.toLowerCase()) throw changed();
    return { ...b };
  }
  const oldCall = redeem.parseTransaction({ data: a.data });
  const newCall = redeem.parseTransaction({ data: b.data });
  if (BigInt(a.value) !== 0n || !oldCall || !newCall ||
    oldCall.args[0] <= 0n || oldCall.args[1] <= 0n || newCall.args[1] <= 0n ||
    oldCall.args[0] !== newCall.args[0] ||
    redeem.encodeFunctionData("redeem", oldCall.args).toLowerCase() !== a.data.toLowerCase() ||
    redeem.encodeFunctionData("redeem", newCall.args).toLowerCase() !== b.data.toLowerCase()) throw changed();
  return { ...b, data: a.data };
}
