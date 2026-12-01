import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadProtocolContent } from "./load-content.mjs";

const read = relative => readFileSync(new URL(relative, import.meta.url), "utf8");
const { DOCS } = await loadProtocolContent("docs-content");
const repository = "https://github.com/HydraOnElysium/HydraFi";

test("Contract documentation links private source without implying live contracts", () => {
  const contracts = DOCS.find(chapter => chapter.slug === "contracts");
  const source = contracts.sections.find(section => section.h === "Source repository");
  assert.deepEqual(source.links, [{ label: "HYDRA source on GitHub, private repository", href: repository }]);
  assert.match(source.p.join(" "), /Public visitors cannot read it without repository access/);
  assert.match(source.p.join(" "), /not proof of deployed or working vault contracts/);
  assert.match(contracts.sections.find(section => section.h === "Access and availability").p.join(" "), /current service readiness/);
});

test("Footer and documentation render accessible external source links", () => {
  const shell = read("../src/components/shell.tsx");
  assert.ok(read("../src/lib/content.ts").includes(`github: "${repository}"`));
  assert.match(shell, /href: SOCIAL\.github, label: "HYDRA source on GitHub, private repository"/);
  assert.match(shell, /aria-label=\{`\$\{label\} \(opens in a new tab\)`\}/);
  assert.match(read("../src/pages/docs.tsx"), /href=\{link\.href\} target="_blank" rel="noopener noreferrer" aria-label=\{`\$\{link\.label\} \(opens in a new tab\)`\}/);
});
