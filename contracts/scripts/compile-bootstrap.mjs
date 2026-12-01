import { mkdirSync, writeFileSync } from "node:fs";
import { compileContracts } from "./compile.mjs";

const compiled = compileContracts();
const names = ["MontraProportionalStrategy", "HydraProportionalVault", "HydraHolderRewards"];
const selected = Object.fromEntries(names.map(name => {
  const file = `src/${name}.sol`;
  return [file, compiled[file]];
}));
mkdirSync(new URL("../artifacts/", import.meta.url), { recursive: true });
writeFileSync(new URL("../artifacts/bootstrap.json", import.meta.url), JSON.stringify(selected));
