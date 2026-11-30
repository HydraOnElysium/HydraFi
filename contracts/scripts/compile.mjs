import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import solc from "solc";

const require = createRequire(import.meta.url);
const root = new URL("../", import.meta.url);

export function compileContracts() {
  const files = [
    "src/HydraVault.sol",
    "src/HydraProportionalVault.sol",
    "src/MontraProportionalStrategy.sol",
    "src/interfaces/IHydraProportionalStrategy.sol",
    "test/fixtures/MockProportionalStrategy.sol",
    "src/HydraHolderRewards.sol",
    "src/interfaces/IHydraStrategy.sol",
    "test/fixtures/MockStrategy.sol",
  ];
  const input = {
    language: "Solidity",
    sources: Object.fromEntries(files.map(file => [file, { content: readFileSync(new URL(file, root), "utf8") }])),
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input), {
    import(name) {
      try {
        return { contents: readFileSync(require.resolve(name), "utf8") };
      } catch {
        return { error: `Unresolved Solidity import ${name}` };
      }
    },
  }));
  const errors = (output.errors || []).filter(error => error.severity === "error");
  if (errors.length) throw new Error(errors.map(error => error.formattedMessage).join("\n"));
  return output.contracts;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = compileContracts();
  const vault = result["src/HydraProportionalVault.sol"].HydraProportionalVault;
  const strategy = result["src/MontraProportionalStrategy.sol"].MontraProportionalStrategy;
  console.log(JSON.stringify({
    compiler: solc.version(),
    target: "cancun",
    vaultRuntimeBytes: vault.evm.deployedBytecode.object.length / 2,
    strategyRuntimeBytes: strategy.evm.deployedBytecode.object.length / 2,
    accountingModel: "proportional",
    deployed: false,
  }, null, 2));
}
