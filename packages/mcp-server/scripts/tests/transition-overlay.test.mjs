#!/usr/bin/env node
// transition-overlay: the colour TransitionOverlay draws with. Its hex parser was not anchored at the end, so the
// three-digit branch matched the first three digits of a six-digit accent: #F59E0B (amber) read as #F59, which is
// #FF5599, and every whip, wipe glow and light leak of an amber brand came out pink; #2563EB (blue) read as #225566 and
// came out dark teal. The component is run with stubbed React and Remotion and its real styles are read back.

import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";
import { monorepoRoot, check, finish } from "./_harness.mjs";

const src = fs.readFileSync(path.join(monorepoRoot, "packages", "core", "src", "TransitionOverlay.tsx"), "utf8");
const ts = createRequire(import.meta.url)(path.join(monorepoRoot, "packages", "core", "node_modules", "typescript"));
const { Easing, interpolate } = createRequire(import.meta.url)(path.join(monorepoRoot, "packages", "core", "node_modules", "remotion"));

// React.createElement records the tree; the overlay's styles are all inline, so the tree is everything it draws.
const reactStub = "const React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }) };";
const js = ts.transpileModule(src.replace(/^import React from "react";$/m, reactStub), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
}).outputText;

const LENGTH = 12;
const tokens = { color: { accent: "#4E9EFF", bg0: "#0B0E14", bg1: "#11151F" } };
const ident = (t) => t;
const fakeRequire = (id) => {
  if (id === "remotion") {
    return { AbsoluteFill: "AbsoluteFill", Easing, interpolate, useCurrentFrame: () => LENGTH / 2, useVideoConfig: () => ({ width: 1920, height: 1080, durationInFrames: LENGTH }) };
  }
  if (id === "./motion") return { E: { whip: ident, drift: ident, cinematic: ident } };
  if (id === "./tokens") return tokens;
  throw new Error(`unexpected import ${id}`);
};
const mod = { exports: {} };
new Function("module", "exports", "require", js)(mod, mod.exports, fakeRequire);
const { TransitionOverlay } = mod.exports;

/** Every style value the overlay draws at its peak frame (the cut), as one string. */
function styles(type, accent) {
  tokens.color.accent = accent;
  const out = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(walk);
    for (const v of Object.values(node.props?.style ?? {})) out.push(String(v));
    walk(node.children);
  };
  walk(TransitionOverlay({ type, length: LENGTH }));
  return out.join(" | ");
}

console.log("\n== a six-digit accent is read as six digits ==");
{
  const whip = styles("whip", "#F59E0B");
  check("an amber whip (#F59E0B) tints and streaks in rgb(245, 158, 11)", whip.includes("rgba(245, 158, 11,"));
  check("...and not in the pink #FF5599 the first three digits make", !whip.includes("rgba(255, 85, 153,"));
  const wipe = styles("wipe", "#2563EB");
  check("a blue wipe's edge glow (#2563EB) is rgb(37, 99, 235), not the teal #225566", wipe.includes("rgba(37, 99, 235, 0.8)") && !wipe.includes("rgba(34, 85, 102,"));
}

console.log("\n== the light leak's hue comes from the whole accent ==");
{
  check("amber #F59E0B leaks at hue 38, not the pink 336 of #FF5599", styles("light-leak", "#F59E0B").includes("hsla(38, 100%, 62%") && !styles("light-leak", "#F59E0B").includes("hsla(336,"));
  check("yellow #FACC15 leaks at hue 48", styles("light-leak", "#FACC15").includes("hsla(48, 100%, 62%"));
  check("blue #2563EB leaks at hue 221", styles("light-leak", "#2563EB").includes("hsla(221, 100%, 62%"));
}

console.log("\n== shorthand and non-hex tokens still work ==");
{
  check("a three-digit accent (#fa0) is still expanded to rgb(255, 170, 0)", styles("whip", "#fa0").includes("rgba(255, 170, 0,"));
  check("an eight-digit or non-hex accent falls back to the warm default hue for the leak", styles("light-leak", "#F59E0B80").includes("hsla(28,") && styles("light-leak", "rgb(1, 2, 3)").includes("hsla(28,"));
}

finish();
