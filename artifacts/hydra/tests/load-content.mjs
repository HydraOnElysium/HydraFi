import { readFileSync } from "node:fs";
import ts from "typescript";

const read = name => readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8");
const moduleUrl = text => `data:text/javascript;base64,${Buffer.from(ts.transpileModule(text, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText).toString("base64")}`;
const economics = moduleUrl(read("economics"));
const references = moduleUrl(read("vault-references"));
// Load only the pure link helper, never the wallet/RPC implementation.
const browser = readFileSync(new URL("../../../lib/hydra-relay/src/browser.ts", import.meta.url), "utf8");
const explorer = browser.match(/^export const EXPLORER = ("[^"]+");$/m)?.[1];
const address = read("vault-chain").match(/^export const addressUrl = .*;$/m)?.[0];
if (!explorer || !address) throw new Error("Review protocol link helper changes before exporting.");
const links = moduleUrl(`const EXPLORER = ${explorer};\n${address}`);

export async function loadProtocolContent(name) {
  if (!["docs-content", "faq-content"].includes(name)) throw new Error("Unapproved content module");
  const text = read(name).replaceAll('from "./economics"', `from ${JSON.stringify(economics)}`)
    .replaceAll('from "./vault-references"', `from ${JSON.stringify(references)}`)
    .replaceAll('from "./vault-chain"', `from ${JSON.stringify(links)}`);
  if (/from ["']\.\//.test(text)) throw new Error("Review new documentation imports before exporting.");
  return import(moduleUrl(text));
}
