import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function parse(relative) {
  const url = new URL(relative, import.meta.url);
  return ts.createSourceFile(url.pathname, readFileSync(url, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function walk(node, check) {
  check(node);
  node.forEachChild(child => walk(child, check));
}

const navigation = [];
walk(parse("../src/lib/content.ts"), node => {
  if (!ts.isVariableDeclaration(node) || node.name.getText() !== "NAV") return;
  walk(node.initializer, child => {
    if (!ts.isPropertyAssignment(child) || child.name.getText() !== "href") return;
    assert.ok(ts.isStringLiteral(child.initializer), "Navigation destinations must be explicit paths");
    navigation.push(child.initializer.text);
  });
});

const routes = new Set();
walk(parse("../src/App.tsx"), node => {
  if (!ts.isJsxSelfClosingElement(node) && !ts.isJsxOpeningElement(node)) return;
  if (node.tagName.getText() !== "Route") return;
  for (const attribute of node.attributes.properties) {
    if (ts.isJsxAttribute(attribute) && attribute.name.getText() === "path" && attribute.initializer && ts.isStringLiteral(attribute.initializer)) {
      routes.add(attribute.initializer.text);
    }
  }
});

test("Every main navigation destination has a registered page", () => {
  assert.ok(navigation.length > 0, "Main navigation must not be empty");
  for (const path of navigation) assert.ok(routes.has(path), `Missing page for ${path}`);
});

test("Detailed content has dedicated pages in the main navigation", () => {
  for (const path of ["/app", "/token", "/how", "/fees", "/pools", "/strategy", "/activity", "/docs", "/faq"]) {
    assert.ok(navigation.includes(path), `Missing main navigation destination ${path}`);
  }
});

test("Main navigation destinations are unique and omit the Security tab", () => {
  assert.equal(new Set(navigation).size, navigation.length);
  assert.ok(!navigation.includes("/security"));
});

test("Homepage earning copy names pool fees and both holder allocations without planned labels", () => {
  const home = readFileSync(new URL("../src/pages/home.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(home, /\bplanned\b/i);
  assert.match(home, /liquidity pool trading fees/);
  for (const field of ["tokenHolderShare", "tokenTradeFee", "performanceHolderShare", "performanceFee"]) {
    assert.ok(home.includes(`E.${field}`), `Missing homepage fee detail ${field}`);
  }
});
