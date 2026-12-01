#!/usr/bin/env node
// spotlight: the Spotlight core primitive (#201). Pure position, fade and gradient maths first, then real frames in a
// browser: a glow travelling a path measured at three frames, the fade in and out, the dim mode darkening the edges
// and leaving the middle, two renders of one frame byte-identical, and a green brand rendering a green light.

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
const src = read("packages", "core", "src", "Spotlight.tsx");
const index = read("packages", "core", "src", "index.ts");

// The pure helpers need Remotion's tween and the easings, which are ordinary functions; load the module with a stub
// for remotion and ./motion so the real maths runs without a browser.
const ts = createRequire(import.meta.url)(path.join(monorepoRoot, "packages", "core", "node_modules", "typescript"));
const js = ts.transpileModule(src.replace(/^import React from "react";$/m, "const React = {};"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
const mod = { exports: {} };
// The real easings, from the real Remotion, so the expected positions below are the component's own.
const { Easing } = createRequire(import.meta.url)(path.join(monorepoRoot, "packages", "core", "node_modules", "remotion"));
const easings = { cinematic: Easing.bezier(0.33, 0.0, 0.13, 1.0), drift: Easing.bezier(0.4, 0.0, 0.6, 1.0) };
const fakeRequire = (id) => {
  if (id === "remotion") return { useCurrentFrame: () => 0, useVideoConfig: () => ({ width: 1920, height: 1080 }) };
  if (id === "./motion") return { E: easings, tween: (f, [a, b], [c, d], e = (t) => t) => c + (d - c) * e(Math.min(1, Math.max(0, (f - a) / (b - a)))) };
  if (id === "./tokens") return { color: { accent: "#4E9EFF", bg0: "#0B0E14" } };
  throw new Error(`unexpected import ${id}`);
};
new Function("module", "exports", "require", js)(mod, mod.exports, fakeRequire);
const { spotlightPosition, spotlightOpacity, spotlightGradient, withAlpha } = mod.exports;

console.log("\n== the component: frame-driven, tokens, exported from core ==");
{
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && !l.trim().startsWith("/*")).join("\n");
  check("it is exported from the core index, with its types", /export \{ Spotlight[^}]*\} from "\.\/Spotlight"/.test(index) && /export type \{ SpotlightProps/.test(index));
  check("no CSS animation, transition, keyframes, hover, requestAnimationFrame, timers or random numbers anywhere in it", !/animation|transition|@keyframes|:hover|onMouse|Math\.random|requestAnimationFrame|setTimeout|setInterval/.test(code));
  check("it reads the frame from Remotion", /useCurrentFrame\(\)/.test(code));
  check("the colours are tokens read inside the component, and no hex colour is written in it", /color\.bg0/.test(code) && /color\.accent/.test(code) && !/#[0-9A-Fa-f]{6}/.test(code));
}

console.log("\n== position, fade and gradient ==");
{
  const path2 = [{ frame: 0, x: 100, y: 200 }, { frame: 60, x: 700, y: 800 }];
  check("it holds at the first point before the path starts and at the last after it ends", JSON.stringify(spotlightPosition(path2, -5)) === JSON.stringify({ x: 100, y: 200 }) && JSON.stringify(spotlightPosition(path2, 99)) === JSON.stringify({ x: 700, y: 800 }));
  const mid = spotlightPosition(path2, 30, (t) => t);
  check("halfway through the path it is halfway between the points (with a linear easing)", mid.x === 400 && mid.y === 500);
  check("a single point holds still at any frame", JSON.stringify(spotlightPosition([{ frame: 5, x: 9, y: 9 }], 500)) === JSON.stringify({ x: 9, y: 9 }));
  check("an unsorted path is read in frame order", spotlightPosition([{ frame: 60, x: 700, y: 800 }, { frame: 0, x: 100, y: 200 }], 0).x === 100);
  check("an eased move is not linear: a quarter of the way in time is not a quarter of the way in space", Math.abs(spotlightPosition(path2, 15).x - 250) > 5);
  const o = { at: 10, fadeIn: 10, out: 50, fadeOut: 10 };
  check("it is dark before it starts, full once faded in, and dark again after fading out", spotlightOpacity(9, o) === 0 && spotlightOpacity(20, o) === 1 && spotlightOpacity(40, o) === 1 && spotlightOpacity(60, o) === 0);
  check("part-way through a fade it is between 0 and 1", spotlightOpacity(15, o) > 0 && spotlightOpacity(15, o) < 1 && spotlightOpacity(55, o) > 0 && spotlightOpacity(55, o) < 1);
  check("with no out frame it never fades out", spotlightOpacity(5000, { at: 0, fadeIn: 5, fadeOut: 5 }) === 1);
  check("a fade of 0 frames is a cut", spotlightOpacity(9, { ...o, fadeIn: 0 }) === 0 && spotlightOpacity(10, { ...o, fadeIn: 0 }) === 1);
  check("withAlpha reads #RRGGBB and #RGB, and leaves anything else alone", withAlpha("#ff0000", 0.5) === "rgba(255, 0, 0, 0.5)" && withAlpha("#0f0", 1) === "rgba(0, 255, 0, 1)" && withAlpha("red", 0.5) === "red");
  const g = spotlightGradient({ mode: "glow", x: 10, y: 20, radius: 100, softness: 0.6, intensity: 0.5, colour: "#ff0000" });
  check("a glow is the colour at its intensity in the middle and nothing at the radius", /circle 100px at 10px 20px/.test(g) && /rgba\(255, 0, 0, 0\.5\) 40px/.test(g) && /rgba\(255, 0, 0, 0\) 100px/.test(g));
  const d = spotlightGradient({ mode: "dim", x: 10, y: 20, radius: 100, softness: 0.6, intensity: 0.7, colour: "#000000" });
  check("a dim is clear in the middle and dark at the radius", /rgba\(0, 0, 0, 0\) 40px/.test(d) && /rgba\(0, 0, 0, 0\.7\) 100px/.test(d));
  check("softness 0 is a hard edge", /rgba\(255, 0, 0, 0\.5\) 100px, rgba\(255, 0, 0, 0\) 100px/.test(spotlightGradient({ mode: "glow", x: 0, y: 0, radius: 100, softness: 0, intensity: 0.5, colour: "#ff0000" })));
}

console.log("\n== real frames ==");
if (!haveNodeModules) {
  skip("real frames", "no resolvable node_modules to scaffold a renderable project from");
} else if (!browserAvailable) {
  skip("real frames", "Chromium is not available in this environment");
} else {
  const scene = (name, jsx, bg = "#202020", header = "") => `import React from "react";
import { AbsoluteFill } from "remotion";
import { Spotlight } from "@openvidstudio/core";
${header}
export const ${name}: React.FC = () => (
  <AbsoluteFill style={{ background: "${bg}" }}>
    ${jsx}
  </AbsoluteFill>
);
`;
  const PATH = "[{ frame: 0, x: 400, y: 540 }, { frame: 60, x: 1500, y: 540 }]";
  const scenes = {
    glow: { duration: 90, source: scene("Glow", `<Spotlight path={${PATH}} radius={220} intensity={0.8} fadeIn={0} />`) },
    late: { duration: 90, source: scene("Late", `<Spotlight path={${PATH}} radius={220} intensity={0.8} at={20} fadeIn={10} out={60} fadeOut={10} />`) },
    dim: { duration: 90, source: scene("Dim", `<Spotlight mode="dim" path={[{ frame: 0, x: 960, y: 540 }]} radius={260} fadeIn={0} />`, "#c8c8c8") },
    still: { duration: 90, source: scene("Still", `<Spotlight path={[{ frame: 0, x: 960, y: 540 }]} radius={300} fadeIn={0} />`) },
  };
  const project = sceneProject({ prefix: "ovs-spotlight-", width: 1920, height: 1080, scenes });

  const lum = (img, i) => 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
  /** The brightness each pixel gained over `base`, summed, and where that gain is centred. */
  const gain = (img, base) => {
    let sum = 0, sx = 0, sy = 0;
    for (let y = 0; y < img.height; y += 2) {
      for (let x = 0; x < img.width; x += 2) {
        const i = (y * img.width + x) * img.channels;
        const g = Math.max(0, lum(img, i) - lum(base, i));
        sum += g;
        sx += g * x;
        sy += g * y;
      }
    }
    return { sum, x: sum ? sx / sum : null, y: sum ? sy / sum : null };
  };
  const px = (img, x, y) => { const i = (y * img.width + x) * img.channels; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };

  await inBrowser(project, async ({ frame, errors }) => {
    // The base picture: the same scene with the light off, taken from `late` before it starts.
    const base = await frame("late", 2);

    const f1 = await frame("glow", 10);
    const f2 = await frame("glow", 30);
    const f3 = await frame("glow", 50);
    const g = [f1, f2, f3].map((f) => gain(f, base));
    const expected = [10, 30, 50].map((f) => spotlightPosition([{ frame: 0, x: 400, y: 540 }, { frame: 60, x: 1500, y: 540 }], f, easings.cinematic).x);
    console.log(`  glow centre x at frames 10/30/50: ${g.map((v) => v.x.toFixed(0)).join(" / ")}`);
    check("the light is on at frames 10, 30 and 50", g.every((v) => v.sum > 1e5));
    check("it travels left to right along the path: the centre of the added light rises across the three frames", g[0].x < g[1].x && g[1].x < g[2].x);
    check("each frame's light is centred where the path says it should be (within 12 px)", g.every((v, i) => Math.abs(v.x - expected[i]) < 12) && g.every((v) => Math.abs(v.y - 540) < 12));
    const cx = Math.round(g[1].x);
    const at = (img, x) => (540 * img.width + x) * img.channels;
    check("it is a soft pool: the centre is brightest, and the pixel 230 px past the 220 px radius has no added light", lum(f2, at(f2, cx)) > lum(base, at(base, cx)) + 30 && Math.abs(lum(f2, at(f2, cx + 230)) - lum(base, at(base, cx + 230))) < 2);
    check("the same frame rendered twice is byte-identical (a pure function of the frame)", sameBytes(await frame("glow", 30), f2));

    // Fade in and out.
    const half = gain(await frame("late", 25), base).sum;
    const full = gain(await frame("late", 40), base).sum;
    const gone = gain(await frame("late", 75), base).sum;
    const before = gain(await frame("late", 5), base).sum;
    check("before `at` there is no light at all", before === 0);
    check("part-way through the fade-in there is some light, and less than at full strength", half > 0 && half < full * 0.9);
    check("after `out` and its fade there is no light again", gone === 0);

    // Dim mode.
    const dim = await frame("dim", 10);
    const centre = px(dim, 960, 540);
    const far = px(dim, 60, 60);
    console.log(`  dim: centre ${centre}, far corner ${far}`);
    check("dim leaves the middle as it was (a 200 grey) and darkens the far corner toward the stage colour", centre.every((c) => Math.abs(c - 200) <= 2) && far[0] < 90 && far[0] > 40);
    check("...at the stated strength: 70% of the way to #0B0E14 at the corner", Math.abs(far[0] - (0.3 * 200 + 0.7 * 11)) < 6 && Math.abs(far[2] - (0.3 * 200 + 0.7 * 20)) < 6);

    check("no page errors while rendering any of it", errors.length === 0);
    if (errors.length) console.log(`  errors: ${JSON.stringify(errors.slice(0, 4))}`);
  });

  // The colour comes from the brand tokens.
  const brandScene = scene("Branded", `<Spotlight path={[{ frame: 0, x: 960, y: 540 }]} radius={300} intensity={0.9} fadeIn={0} />`, "#101010", `import { applyBrand } from "@openvidstudio/core";\napplyBrand({ color: { accent: "#00FF66" } });`);
  const brandProject = sceneProject({ prefix: "ovs-spotlight-brand-", width: 1920, height: 1080, scenes: { branded: { duration: 60, source: brandScene } } });
  await inBrowser(brandProject, async ({ frame }) => {
    const f = await frame("branded", 20);
    const c = px(f, 960, 540);
    console.log(`  branded glow at the centre: ${c}`);
    check("with a green brand applied the glow is green, not the openvidstudio default blue", c[1] > 120 && c[1] > c[2] * 1.4 && c[1] > c[0] * 1.4);
  });
}

finish();
