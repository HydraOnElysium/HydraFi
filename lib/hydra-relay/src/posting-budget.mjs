export const POSTING_POLICY = Object.freeze({
  dailyCapHype: "0.03",
  dailyCapWei: 30_000_000_000_000_000n,
  chainId: 999,
  resetTimezone: "UTC",
  liveSpendingEnabled: false,
});

function amount(value) {
  if (typeof value !== "bigint" && (typeof value !== "string" || !/^(0|[1-9][0-9]{0,77})$/.test(value))) {
    throw new Error("Gas amounts must be integer wei strings or bigint values");
  }
  const result = BigInt(value);
  if (result < 0n || result >= 2n ** 256n) throw new Error("Invalid gas amount");
  return result;
}
function utcDay(timestamp) {
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > 253402300799999) throw new Error("Invalid budget timestamp");
  return new Date(timestamp).toISOString().slice(0, 10);
}
function transactionId(value) {
  if (typeof value !== "string" || !/^0x[0-9a-f]{64}$/i.test(value)) throw new Error("Invalid posting transaction hash");
  return value.toLowerCase();
}
export function maximumPostingCost(gasLimit, maxFeePerGas) {
  const gas = amount(gasLimit);
  const fee = amount(maxFeePerGas);
  if (gas === 0n || fee === 0n) throw new Error("Posting gas and fee cap must be positive");
  return amount(gas * fee);
}

/** Pending reservations are global across UTC days and never time out. */
export function assessPostingBudget({ pending, settled, newCostWei, nowMs = Date.now() }) {
  const day = utcDay(nowMs);
  const cost = amount(newCostWei);
  if (cost === 0n) throw new Error("A positive posting reservation is required");
  const seen = new Set();
  const remember = row => {
    const id = transactionId(row.id);
    if (seen.has(id)) throw new Error("Duplicate posting in budget ledger");
    seen.add(id);
  };
  let reservedWei = 0n;
  let spentWei = 0n;
  for (const row of pending) {
    remember(row);
    reservedWei += amount(row.maxCostWei);
  }
  for (const row of settled) {
    remember(row);
    if (row.blockTimeMs > nowMs) throw new Error("A receipt cannot be dated in the future");
    const receiptDay = utcDay(row.blockTimeMs);
    const paid = amount(row.gasUsed) * amount(row.effectiveGasPrice);
    if (paid > amount(row.maxCostWei)) throw new Error("Receipt exceeds the reserved transaction maximum");
    if (receiptDay === day) spentWei += paid;
  }
  const committed = reservedWei + spentWei;
  const remainingWei = committed >= POSTING_POLICY.dailyCapWei ? 0n : POSTING_POLICY.dailyCapWei - committed;
  return { day, spentWei, reservedWei, remainingWei, withinBudget: cost <= remainingWei, liveSpendingEnabled: false };
}

/** The supplied transaction store must be atomic and durable across workers. */
export async function reservePostingGas({ store, id, maxCostWei, nowMs = Date.now() }) {
  if (!store || typeof store.transact !== "function") throw new Error("An atomic durable budget store is required");
  const hash = transactionId(id);
  const cost = amount(maxCostWei);
  if (cost === 0n) throw new Error("A positive posting reservation is required");
  utcDay(nowMs);
  return store.transact(async ledger => {
    const existing = ledger.pending.find(row => transactionId(row.id) === hash);
    if (existing) {
      if (amount(existing.maxCostWei) !== cost) throw new Error("An existing reservation cannot change its maximum");
      return { state: "already_reserved", liveSpendingEnabled: false };
    }
    if (ledger.settled.some(row => transactionId(row.id) === hash)) return { state: "already_settled", liveSpendingEnabled: false };
    const allowance = assessPostingBudget({ ...ledger, newCostWei: cost, nowMs });
    if (!allowance.withinBudget) throw new Error("Daily posting gas budget exhausted");
    ledger.pending.push({ id: hash, maxCostWei: cost.toString(), reservedAtMs: nowMs });
    return { state: "reserved", day: allowance.day, liveSpendingEnabled: false };
  });
}
