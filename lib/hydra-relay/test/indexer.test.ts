import assert from "node:assert/strict";
import test from "node:test";
import { Interface, keccak256, type JsonRpcProvider } from "ethers";
import type { Pool } from "pg";
import { readVaultActivity } from "../src/indexer";
import { readRelayConfig, VAULT_ABI, PROPORTIONAL_ACCOUNTING_MODEL } from "../src/networks";

test("history returns an explicitly incomplete confirmed prefix, never unknown as zero", async () => {
  const abi = new Interface(VAULT_ABI);
  const provider = {
    getNetwork: async () => ({ chainId: 99901n }), getCode: async () => "0x6000",
    getBlockNumber: async () => 1000,
    call: async () => abi.encodeFunctionResult("accountingModel", [PROPORTIONAL_ACCOUNTING_MODEL]),
  } as unknown as JsonRpcProvider;
  let indexed = true;
  const client = { release() {}, query: async (sql: string) => {
    if (sql.includes("FROM hydra_chain_cursors")) return { rows: indexed ? [{ block_number: "500" }] : [] };
    if (sql.includes("COALESCE")) return { rows: [{ deposits: "100", withdrawals: "90", fees: "0", realized: "-10" }] };
    return { rows: [] };
  } };
  const pool = { connect: async () => client } as unknown as Pool;
  const config = { ...readRelayConfig({}), vaultAddress: "0x3333333333333333333333333333333333333333",
    vaultCodeHash: keccak256("0x6000"), vaultDeploymentBlock: 1 };
  const prefix = await readVaultActivity(pool, provider, config, config.vaultAddress);
  assert.equal(prefix.complete, false);
  assert.equal(prefix.indexedThroughBlock, 500);
  assert.equal(prefix.confirmedTargetBlock, 994);
  assert.equal(prefix.depositedHype, "100");
  assert.equal(prefix.realizedNetResultHype, "-10");
  indexed = false;
  const unknown = await readVaultActivity(pool, provider, config, config.vaultAddress);
  assert.equal(unknown.depositedHype, null);
  assert.equal(unknown.withdrawnHype, null);
});
