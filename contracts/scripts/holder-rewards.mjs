import { AbiCoder, ZeroAddress, concat, getAddress, keccak256, toUtf8Bytes } from "ethers";

const abi = AbiCoder.defaultAbiCoder();
const maximum = (1n << 256n) - 1n;
function uint(value, label, positive = false) {
  if (typeof value === "number" && !Number.isSafeInteger(value)) throw new Error(`Unsafe ${label}`);
  if (!/^[0-9]+$/.test(String(value))) throw new Error(`Invalid ${label}`);
  const result = BigInt(value);
  if (result > maximum || (positive && result === 0n)) throw new Error(`Invalid ${label}`);
  return result;
}
function hash(value, label) {
  if (!/^0x[0-9a-f]{64}$/i.test(value) || /^0x0{64}$/i.test(value)) throw new Error(`Invalid ${label}`);
  return value.toLowerCase();
}
function address(value) {
  const result = getAddress(value);
  if (result === ZeroAddress) throw new Error("Zero holder or deployment address");
  return result;
}
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const pair = (a, b) => keccak256(concat([a, b].sort(compare)));

export function holderRewardLeaf({ chainId, distributor, holderToken, epochId, account, amount }) {
  return keccak256(keccak256(abi.encode(
    ["uint256", "address", "address", "uint256", "address", "uint256"],
    [uint(chainId, "chain", true), address(distributor), address(holderToken),
      uint(epochId, "epoch", true), address(account), uint(amount, "amount", true)],
  )));
}

/**
 * Deterministic allocation and standard OpenZeppelin compatible Merkle proofs.
 * Input balances must come from a separately verified, finalized token snapshot.
 * This function neither fetches prices nor signs, publishes or transfers funds.
 */
export function buildHolderRewards(input) {
  const chainId = uint(input.chainId, "chain", true).toString();
  const distributor = address(input.distributor);
  const holderToken = address(input.holderToken);
  if (distributor === holderToken) throw new Error("Token and distributor must differ");
  const epochId = uint(input.epochId, "epoch", true).toString();
  const funding = uint(input.fundingWei, "funding", true);
  const snapshotBlock = uint(input.snapshotBlock, "snapshot block", true).toString();
  const snapshotHash = hash(input.snapshotHash, "snapshot hash");
  if (!Array.isArray(input.balances) || input.balances.length === 0) throw new Error("Empty eligible holder snapshot");
  const seen = new Set();
  const balances = input.balances.map(row => {
    const account = address(row.account);
    const key = account.toLowerCase();
    if (seen.has(key)) throw new Error("Duplicate holder");
    if (account === distributor) throw new Error("Distributor cannot receive its own rewards");
    seen.add(key);
    return { account, balance: uint(row.balance, "holder balance") };
  }).filter(row => row.balance > 0n).sort((a, b) => compare(a.account.toLowerCase(), b.account.toLowerCase()));
  const supply = balances.reduce((sum, row) => sum + row.balance, 0n);
  if (supply === 0n || supply > maximum) throw new Error("Invalid eligible supply");
  const allocations = balances.map(row => ({
    ...row, amount: funding * row.balance / supply, remainder: funding * row.balance % supply,
  }));
  let remaining = funding - allocations.reduce((sum, row) => sum + row.amount, 0n);
  // Largest remainder rounding distributes every wei without favoring input order.
  const ranked = [...allocations].sort((a, b) =>
    compare(b.remainder, a.remainder) || compare(a.account.toLowerCase(), b.account.toLowerCase()));
  for (const row of ranked) {
    if (remaining === 0n) break;
    row.amount++;
    remaining--;
  }
  const manifest = {
    schema: "hydra.holderRewards.v1", chainId, distributor, holderToken, epochId,
    snapshotBlock, snapshotHash, fundingWei: funding.toString(), eligibleSupply: supply.toString(),
    balances: allocations.map(row => ({
      account: row.account, balance: row.balance.toString(), amountWei: row.amount.toString(),
    })),
  };
  const payable = allocations.filter(row => row.amount > 0n);
  const leaves = payable.map(row => holderRewardLeaf({
    chainId, distributor, holderToken, epochId, account: row.account, amount: row.amount,
  }));
  const layers = [leaves];
  while (layers.at(-1).length > 1) {
    const previous = layers.at(-1);
    const next = [];
    for (let i = 0; i < previous.length; i += 2) {
      next.push(i + 1 < previous.length ? pair(previous[i], previous[i + 1]) : previous[i]);
    }
    layers.push(next);
  }
  const claims = payable.map((row, index) => {
    const proof = [];
    for (let level = 0; level < layers.length - 1; level++) {
      const sibling = index ^ 1;
      if (sibling < layers[level].length) proof.push(layers[level][sibling]);
      index = Math.floor(index / 2);
    }
    return { account: row.account, amountWei: row.amount.toString(), proof };
  });
  return {
    manifest, manifestHash: keccak256(toUtf8Bytes(JSON.stringify(manifest))),
    root: layers.at(-1)[0], claims,
  };
}

/**
 * Validate the full manifest against values read from the deployed contract.
 * Rebuild proofs from allocations instead of trusting API supplied proof arrays.
 * This verifies publication integrity, not the truth of token holder balances.
 */
export function verifyHolderRewards(bundle, expected) {
  if (!expected) throw new Error("Onchain epoch and deployment values are required");
  const m = bundle?.manifest;
  if (!m || m.schema !== "hydra.holderRewards.v1") throw new Error("Unknown reward manifest");
  if (
    uint(m.chainId, "chain", true) !== uint(expected.chainId, "expected chain", true) ||
    address(m.distributor) !== address(expected.distributor) ||
    address(m.holderToken) !== address(expected.holderToken) ||
    uint(m.epochId, "epoch", true) !== uint(expected.epochId, "expected epoch", true) ||
    uint(m.fundingWei, "funding", true) !== uint(expected.amountWei, "epoch budget", true) ||
    uint(m.snapshotBlock, "snapshot block", true) !== uint(expected.snapshotBlock, "epoch snapshot", true) ||
    hash(m.snapshotHash, "snapshot hash") !== hash(expected.snapshotHash, "epoch snapshot hash")
  ) throw new Error("Reward manifest does not match the deployed epoch");
  const rebuilt = buildHolderRewards({
    ...m, balances: m.balances.map(row => ({ account: row.account, balance: row.balance })),
  });
  const manifestHash = keccak256(toUtf8Bytes(JSON.stringify(m)));
  if (
    manifestHash !== rebuilt.manifestHash ||
    manifestHash !== hash(bundle.manifestHash, "manifest hash") ||
    manifestHash !== hash(expected.manifestHash, "published manifest hash") ||
    rebuilt.root !== hash(bundle.root, "root") ||
    rebuilt.root !== hash(expected.root, "published root")
  ) throw new Error("Reward publication integrity failed");
  return rebuilt;
}
