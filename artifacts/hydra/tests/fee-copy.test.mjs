import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const sourceRoot = new URL("../src/", import.meta.url);

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const url = new URL(entry.name + (entry.isDirectory() ? "/" : ""), directory);
    return entry.isDirectory() ? sourceFiles(url) : /\.(ts|tsx)$/.test(entry.name) ? [url] : [];
  });
}

test("Site copy uses Montra tax terminology instead of creator terminology", () => {
  const outdated = [];
  for (const url of sourceFiles(sourceRoot)) {
    const source = ts.createSourceFile(url.pathname, readFileSync(url, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      const textNode = ts.isStringLiteralLike(node) || ts.isJsxText(node)
        || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node);
      if (textNode && /\bcreator\b/i.test(node.text)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        outdated.push(`${url.pathname.slice(sourceRoot.pathname.length)}:${line}`);
      }
      node.forEachChild(visit);
    }
    visit(source);
  }
  assert.deepEqual(outdated, [], `Outdated fee wording: ${outdated.join(", ")}`);
});

test("All fee explanation surfaces identify Montra tax fees", () => {
  for (const file of [
    "pages/home.tsx", "pages/learn.tsx", "pages/token.tsx", "pages/info.tsx",
    "components/economics-overview.tsx", "components/participation-choices.tsx",
    "lib/faq-content.ts", "lib/docs-content.ts",
  ]) {
    assert.match(readFileSync(new URL(file, sourceRoot), "utf8"), /Montra tax/, file);
  }
});
