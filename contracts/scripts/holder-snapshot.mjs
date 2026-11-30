import { Contract, Interface, ZeroAddress, getAddress, keccak256 } from "ethers";

const tokenAbi = [
  "event Transfer(address indexed from,address indexed to,uint256 value)",
  "function balanceOf(address) view returns(uint256)",
  "function totalSupply() view returns(uint256)",
  "function eligibleSupply() view returns(uint256)",
  "function isExcluded(address) view returns(bool)",
];
const tokenInterface = new Interface(tokenAbi);
const transferTopic = tokenInterface.getEvent("Transfer").topicHash;

/**
 * Read only. Replay the complete token history and independently reconcile it
 * against historical balances and Montra eligibility at a finalized L2 block.
 * Requires historical RPC support; there is deliberately no latest block fallback.
 */
export async function readHolderSnapshot({
  provider, holderToken, deploymentBlock, snapshotBlock, expectedCodeHash,
  expectedChainId = 99901, confirmations = 6, pageSize = 500,
}) {
  const tokenAddress = getAddress(holderToken);
  if (tokenAddress === ZeroAddress || !/^0x[0-9a-f]{64}$/i.test(expectedCodeHash)) throw new Error("Invalid token manifest");
  if (
    !Number.isSafeInteger(deploymentBlock) || deploymentBlock < 1 ||
    !Number.isSafeInteger(snapshotBlock) || snapshotBlock < deploymentBlock ||
    !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 2000 ||
    !Number.isSafeInteger(confirmations) || confirmations < 6
  ) throw new Error("Invalid snapshot range or finality");
  if ((await provider.getNetwork()).chainId !== BigInt(expectedChainId)) throw new Error("Wrong snapshot chain");
  const head = await provider.getBlockNumber();
  if (head - snapshotBlock + 1 < confirmations) throw new Error("Snapshot is not finalized");
  const anchor = await provider.getBlock(snapshotBlock);
  if (!anchor?.hash) throw new Error("Snapshot block is unavailable");
  const code = await provider.getCode(tokenAddress, snapshotBlock);
  if (code === "0x" || keccak256(code).toLowerCase() !== expectedCodeHash.toLowerCase()) throw new Error("Token code mismatch");
  if (await provider.getCode(tokenAddress, deploymentBlock - 1) !== "0x") {
    throw new Error("Token existed before the declared deployment block");
  }
  const balances = new Map();
  const seen = new Set();
  const change = (account, amount) => {
    if (account === ZeroAddress) return;
    const next = (balances.get(account) ?? 0n) + amount;
    if (next < 0n) throw new Error("Incomplete or inconsistent token transfer history");
    balances.set(account, next);
  };
  for (let fromBlock = deploymentBlock; fromBlock <= snapshotBlock; fromBlock += pageSize) {
    const logs = await provider.getLogs({
      address: tokenAddress, topics: [transferTopic],
      fromBlock, toBlock: Math.min(fromBlock + pageSize - 1, snapshotBlock),
    });
    logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);
    for (const log of logs) {
      const key = `${log.transactionHash}:${log.index}`;
      if (
        log.removed || seen.has(key) || getAddress(log.address) !== tokenAddress ||
        log.blockNumber < fromBlock || log.blockNumber > Math.min(fromBlock + pageSize - 1, snapshotBlock)
      ) throw new Error("Invalid or duplicate snapshot log");
      seen.add(key);
      const { from, to, value } = tokenInterface.parseLog(log).args;
      change(getAddress(from), -value);
      change(getAddress(to), value);
    }
  }
  const token = new Contract(tokenAddress, tokenAbi, provider);
  const overrides = { blockTag: snapshotBlock };
  const [totalSupply, eligibleSupply] = await Promise.all([
    token.totalSupply(overrides), token.eligibleSupply(overrides),
  ]);
  const holders = [...balances.entries()].filter(([, balance]) => balance > 0n);
  if (holders.reduce((sum, [, balance]) => sum + balance, 0n) !== totalSupply) {
    throw new Error("Transfer history does not reconcile with total supply");
  }
  const eligible = [];
  // Bounded parallel historical calls, never substitute current balances.
  for (let offset = 0; offset < holders.length; offset += 5) {
    const rows = await Promise.all(holders.slice(offset, offset + 5).map(async ([account, balance]) => {
      const [actual, excluded] = await Promise.all([
        token.balanceOf(account, overrides), token.isExcluded(account, overrides),
      ]);
      if (actual !== balance) throw new Error("Historical holder balance mismatch");
      return excluded ? null : { account, balance: balance.toString() };
    }));
    eligible.push(...rows.filter(Boolean));
  }
  if (eligible.reduce((sum, row) => sum + BigInt(row.balance), 0n) !== eligibleSupply) {
    throw new Error("Snapshot does not reconcile with Montra eligible supply");
  }
  const canonical = await provider.getBlock(snapshotBlock);
  if (!canonical || canonical.hash !== anchor.hash) throw new Error("Snapshot changed during collection");
  eligible.sort((a, b) => a.account.toLowerCase() < b.account.toLowerCase() ? -1 : 1);
  return {
    chainId: String(expectedChainId), holderToken: tokenAddress,
    snapshotBlock: String(snapshotBlock), snapshotHash: anchor.hash,
    tokenCodeHash: expectedCodeHash.toLowerCase(), deploymentBlock: String(deploymentBlock),
    totalSupply: totalSupply.toString(), eligibleSupply: eligibleSupply.toString(), balances: eligible,
  };
}
