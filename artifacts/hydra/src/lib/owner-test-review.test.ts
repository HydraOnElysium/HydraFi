import assert from "node:assert/strict";
import test from "node:test";
import { Interface } from "ethers";
import type { HydraOwnerTestTransaction } from "@workspace/api-client-react";
import { preserveReviewedOwnerTestIntent } from "./owner-test-review";

const abi = new Interface(["function redeem(uint256 shares,uint256 minHype)"]);
const make = (minimum: bigint): HydraOwnerTestTransaction => ({
  action: "withdraw", intentId: `quote${minimum}`,
  owner: "0x1111111111111111111111111111111111111111",
  vault: "0x2222222222222222222222222222222222222222",
  transaction: {
    from: "0x1111111111111111111111111111111111111111",
    to: "0x2222222222222222222222222222222222222222",
    chainId: "0x1863d", nonce: "0x8", value: "0x0", type: "0x2",
    gas: "0x200000", maxFeePerGas: "0x77359400", maxPriorityFeePerGas: "0x0",
    data: abi.encodeFunctionData("redeem", [10n ** 21n, minimum]),
  },
});
test("moving quotes preserve the exact reviewed minimum with current fees", () => {
  const reviewed = make(988400000000000n);
  for (const minimum of [987700000000000n, 987600000000000n, 990000000000000n]) {
    const fresh = make(minimum);
    fresh.transaction.maxFeePerGas = "0x776c8280";
    const actual = preserveReviewedOwnerTestIntent(reviewed, fresh);
    assert.equal(actual.data, reviewed.transaction.data);
    assert.equal(actual.maxFeePerGas, fresh.transaction.maxFeePerGas);
    assert.equal(abi.decodeFunctionData("redeem", actual.data)[1], 988400000000000n);
  }
});
test("changed nonce, shares, chain, value or recipient still block signing", () => {
  const reviewed = make(988400000000000n);
  for (const mutation of [
    { nonce: "0x9" }, { chainId: "0x3e7" }, { value: "0x1" },
    { to: "0x3333333333333333333333333333333333333333" },
    { data: abi.encodeFunctionData("redeem", [1n, 980000000000000n]) },
    { data: abi.encodeFunctionData("redeem", [10n ** 21n, 0n]) },
  ]) {
    const fresh = make(987600000000000n);
    Object.assign(fresh.transaction, mutation);
    assert.throws(() => preserveReviewedOwnerTestIntent(reviewed, fresh));
  }
});
