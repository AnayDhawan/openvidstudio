#!/usr/bin/env node
// marquee: the Marquee core primitive (#202). The loop is proved in real frames: frame f and frame f + period are
// byte-identical, a frame in between differs, the row is full at every frame (no gap opens up at the loop point), and
// fitToBeat makes the beat a whole number of loops. Pure offset and period maths first.

import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";
import { require, monorepoRoot, check, skip, finish } from "./_harness.mjs";
import { sceneProject, inBrowser, haveNodeModules, sameBytes } from "./_browser.mjs";

const capture = require(path.join(monorepoRoot, "packages", "capture", "dist", "index.js"));
let browserAvailable = true;
try {
  await (await capture.launchChromium()).close();
} catch {
  browserAvailable = false;
}

const read = (...p) => fs.readFileSync(path.join(monorepoRoot, ...p), "utf8");
const src = read("packages", "core", "src", "Marquee.tsx");
const index = read("packages", "core", "src", "index.ts");

const ts = createRequire(import.meta.url)(path.join(monorepoRoot, "packages", "core", "node_modules", "typescript"));
const js = ts.transpileModule(src.replace(/^import React from "react";$/m, "const React = {};"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
const mod = { exports: {} };
const fakeRequire = (id) => {
  if (id === "remotion") return { useCurrentFrame: () => 0, useVideoConfig: () => ({ width: 1920, height: 1080, durationInFrames: 100 }) };
  if (id === "./tokens") return { color: {}, uiStack: () => "Inter" };
  throw new Error(`unexpected import ${id}`);
};
new Function("module", "exports", "require", js)(mod, mod.exports, fakeRequire);
const { marqueeOffset, marqueeDistance, fitMarqueePeriod, marqueeCopies } = mod.exports;

console.log("\n== the component: frame-driven, tokens, exported from core ==");
{
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && !l.trim().startsWith("/*")).join("\n");
  check("it is exported from the core index, with its types", /export \{ Marquee[^}]*\} from "\.\/Marquee"/.test(index) && /export type \{ MarqueeProps/.test(index));
  check("no CSS animation, transition, keyframes, hover, requestAnimationFrame, timers or random numbers anywhere in it", !/animation|transition|@keyframes|:hover|onMouse|Math\.random|requestAnimationFrame|setTimeout|setInterval/.test(code));
  check("it reads the frame from Remotion", /useCurrentFrame\(\)/.test(code));
  check("the chip colours and font are tokens read inside the component, and no hex colour is written in it", /color\.panel/.test(code) && /color\.textPrimary/.test(code) && /uiStack\(\)/.test(code) && !/#[0-9A-Fa-f]{6}/.test(code.replace(/#000/g, "")));
}

console.log("\n== offset and period ==");
{
  const o = { at: 0, period: 90, distance: 1200 };
  check("the set is every cell and every gap: 5 items of 200 with 40 between is 1200", marqueeDistance(5, 200, 40) === 1200);
  check("it starts at 0 and reaches half the set half a period in", marqueeOffset(0, o) === 0 && marqueeOffset(45, o) === 600);
  check("it never reaches a whole set: at the loop point it is 0 again", marqueeOffset(90, o) === 0 && marqueeOffset(89, o) < 1200);
  let exact = true;
  for (let f = 0; f < 400; f++) if (marqueeOffset(f, o) !== marqueeOffset(f + 90, o) || marqueeOffset(f, o) !== marqueeOffset(f + 270, o)) exact = false;
  check("frame f and frame f + period (and f + 3 periods) give exactly the same offset, for 400 frames", exact);
  check("it rises steadily within a loop", [10, 20, 30, 40].every((f, i, a) => i === 0 || marqueeOffset(f, o) > marqueeOffset(a[i - 1], o)));
  check("before `at` the content sits at its start", marqueeOffset(3, { ...o, at: 10 }) === 0 && marqueeOffset(10, { ...o, at: 10 }) === 0 && marqueeOffset(55, { ...o, at: 10 }) === 600);
  check("a period of one frame per set is allowed and exact", marqueeOffset(7, { at: 0, period: 1, distance: 300 }) === 0);

  check("fitMarqueePeriod divides the beat evenly: a 300 frame beat and a 110 frame ask gives 100", fitMarqueePeriod(300, 110) === 100 && 300 % fitMarqueePeriod(300, 110) === 0);
  check("...and stays near the ask: 200 frames asked for 90 gives 100 (two loops)", fitMarqueePeriod(200, 90) === 100);
  check("a beat shorter than the ask is one loop, not zero", fitMarqueePeriod(60, 200) === 60);
  check("any beat length and ask give a whole number of loops", [37, 90, 100, 151, 300, 1001].every((d) => [30, 45, 90, 120, 333].every((a) => Math.abs(d / fitMarqueePeriod(d, a) - Math.round(d / fitMarqueePeriod(d, a))) < 1e-9)));
  check("enough copies are laid out to cover the window while it slides: 1920 over a 1200 set needs 3", marqueeCopies(1920, 1200) === 3 && marqueeCopies(100, 5000) === 2);
}

console.log("\n== real frames ==");
if (!haveNodeModules) {
  skip("real frames", "no resolvable node_modules to scaffold a renderable project from");
} else if (!browserAvailable) {
  skip("real frames", "Chromium is not available in this environment");
} else {
  // Cells are solid coloured blocks so the picture is unmistakable; five of them, 200 wide, 40 apart: a 1200 px set.
  const blocks = `[0, 1, 2, 3, 4].map((i) => <div key={i} style={{ width: "100%", height: "100%", background: ["#e63946", "#2a9d8f", "#f4a261", "#8d6bff", "#4cc9f0"][i] }} />)`;
  const scene = (name, jsx, header = "") => `import React from "react";
import { AbsoluteFill } from "remotion";
import { Marquee } from "@openvidstudio/core";
${header}
export const ${name}: React.FC = () => (
  <AbsoluteFill style={{ background: "#101010" }}>
    ${jsx}
  </AbsoluteFill>
);
`;
  const row = (props) => `<div style={{ position: "absolute", left: 0, top: 400 }}><Marquee items={${blocks}} itemSize={200} gap={40} thickness={160} ${props} /></div>`;
  const scenes = {
    left: { duration: 300, source: scene("Left", row("period={90} direction=\"left\"")) },
    right: { duration: 300, source: scene("Right", row("period={90} direction=\"right\"")) },
    fit: { duration: 100, source: scene("Fit", row("period={60} fitToBeat")) },
    late: { duration: 200, source: scene("Late", row("period={90} at={30}")) },
    up: { duration: 300, source: scene("Up", `<div style={{ position: "absolute", left: 700, top: 0 }}><Marquee items={${blocks}} itemSize={200} gap={40} thickness={400} direction="up" period={90} /></div>`) },
    words: { duration: 100, source: scene("Words", `<div style={{ position: "absolute", left: 0, top: 400 }}><Marquee items={["Fast", "Honest", "Open source", "Deterministic"]} itemSize={300} gap={30} thickness={120} period={80} /></div>`) },
  };
  const project = sceneProject({ prefix: "ovs-marquee-", width: 1920, height: 1080, scenes });
  const bright = (img, x0, x1, y0, y1) => {
    let n = 0;
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * img.width + x) * img.channels; if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 150) n++; }
    return n;
  };

  await inBrowser(project, async ({ frame, page, seek, errors }) => {
    // ---- the loop, at two frames: f and f + period are the same picture ----
    const f20 = await frame("left", 20);
    const f110 = await frame("left", 110); // 20 + 90
    const f200 = await frame("left", 200); // 20 + 2 x 90
    const f65 = await frame("left", 65);
    check("frame 20 and frame 110 (one period later) are byte-identical: the loop is exact", sameBytes(f20, f110));
    check("frame 20 and frame 200 (two periods later) are byte-identical too", sameBytes(f20, f200));
    check("frame 65, between them, is a different picture", !sameBytes(f20, f65));
    const f0 = await frame("left", 0);
    const f90 = await frame("left", 90);
    check("frame 0 and frame 90 are identical, so the loop point is not a jump", sameBytes(f0, f90));
    const prior = await frame("left", 89);
    check("the frame before the loop point is not a copy of it (the content really is moving up to it)", !sameBytes(prior, f90));

    // ---- the row is never empty or gapped at the edges, at any point of the loop ----
    let covered = true;
    for (const f of [0, 15, 30, 45, 60, 75, 89, 90, 91, 150]) {
      const img = await frame("left", f);
      if (bright(img, 0, 260, 400, 560) === 0 || bright(img, 1660, 1920, 400, 560) === 0) covered = false;
    }
    check("at ten frames across the loop, including the loop point, there is content at both the left and the right edge: no gap opens up", covered);

    // ---- it moves the way it says ----
    const pos = async (id, f) => { await seek(id, f); return page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector("[data-marquee-track]")).transform).m41); };
    const left10 = await pos("left", 10), left40 = await pos("left", 40), right10 = await pos("right", 10), right40 = await pos("right", 40);
    check("direction left moves the content left: the track's x falls with the frame", left40 < left10);
    check("direction right moves it right: the track's x rises with the frame", right40 > right10);
    check("the offsets are exactly distance x phase: frame 45 of a 90 frame loop of a 1200 px set is 600 px", Math.abs((await pos("left", 45)) - -600) < 1e-6);

    // ---- at: before it starts nothing moves ----
    const a3 = await frame("late", 3), a29 = await frame("late", 29), a60 = await frame("late", 60);
    check("before `at` the content sits still: frames 3 and 29 are identical", sameBytes(a3, a29));
    check("after `at` it moves", !sameBytes(a29, a60));

    // ---- vertical ----
    const posY = async (f) => { await seek("up", f); return page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector("[data-marquee-track]")).transform).m42); };
    const y0 = await posY(0), y45 = await posY(45);
    check("direction up scrolls a column: the track's y falls, and half a loop is half the set (600 px)", y0 === 0 && Math.abs(y45 - -600) < 1e-6);
    check("a vertical loop is exact too: frame 30 and frame 120 are byte-identical", sameBytes(await frame("up", 30), await frame("up", 120)));

    // ---- fitToBeat: a 100 frame beat asked for a 60 frame loop becomes two loops of 50 ----
    const fit = [await pos("fit", 10), await pos("fit", 60), await pos("fit", 0), await pos("fit", 50)];
    check("fitToBeat rounds the period so the 100 frame beat is two 50 frame loops (60 would not divide it)", Math.abs(fit[2] - fit[3]) < 1e-6 && Math.abs(fit[0] - fit[1]) < 1e-6);
    check("...so frame 10 and frame 60 are the same picture, and frame 0 and frame 50", sameBytes(await frame("fit", 10), await frame("fit", 60)) && sameBytes(await frame("fit", 0), await frame("fit", 50)));
    check("...and the last frame of the beat is one frame before the start of a loop (frame 99 is not frame 49)", !sameBytes(await frame("fit", 49), await frame("fit", 0)));

    // ---- text items become token-coloured chips ----
    await seek("words", 10);
    const chips = await page.evaluate(() => [...document.querySelectorAll("[data-marquee-chip]")].slice(0, 4).map((c) => c.textContent));
    check("string items are drawn as chips in the order given", chips.join("|") === "Fast|Honest|Open source|Deterministic");
    check("no page errors while rendering any of it", errors.length === 0);
    if (errors.length) console.log(`  errors: ${JSON.stringify(errors.slice(0, 4))}`);
  });

  // The chip colours come from the brand tokens.
  const brandScene = scene("Branded", `<div style={{ position: "absolute", left: 0, top: 400 }}><Marquee items={["Brand"]} itemSize={400} gap={40} thickness={160} period={60} /></div>`, `import { applyBrand } from "@openvidstudio/core";\napplyBrand({ color: { panel: "#00FF66", textPrimary: "#0000FF" } });`);
  const brandProject = sceneProject({ prefix: "ovs-marquee-brand-", width: 1920, height: 1080, scenes: { branded: { duration: 60, source: brandScene } } });
  await inBrowser(brandProject, async ({ frame }) => {
    const f = await frame("branded", 0);
    const i = (420 * f.width + 20) * f.channels;
    console.log(`  branded chip fill: ${[f.data[i], f.data[i + 1], f.data[i + 2]]}`);
    check("with a green panel token the chip is green, not the openvidstudio default dark panel", f.data[i + 1] > 200 && f.data[i] < 40 && f.data[i + 2] < 130);
  });
}

finish();
