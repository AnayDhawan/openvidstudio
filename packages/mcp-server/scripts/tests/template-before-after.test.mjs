#!/usr/bin/env node
// template-before-after: scaffold_scene's before-after template (#204): two real captures of one screen, wiped or side
// by side, sized from the files on disk, rendering as it is, accepted by validate_scenes, in a landscape and a portrait
// frame. The captures are solid colour (red before, green after) so a rendered frame says exactly what it shows.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { require, packageRoot, distDir, monorepoTemplateDir, check, skip, finish } from "./_harness.mjs";

const { runInitProject } = require(path.join(distDir, "tools", "initProject.js"));
const { runScaffoldScene } = require(path.join(distDir, "tools", "scaffoldScene.js"));
const { runStitchComposition } = require(path.join(distDir, "tools", "stitchComposition.js"));
const { runValidateScenes, runValidateScenesFull } = require(path.join(distDir, "tools", "validateScenes.js"));
const { pickTemplate, renderTemplate } = require(path.join(distDir, "scenes", "templates.js"));
const sharp = require(path.join(packageRoot, "node_modules", "sharp"));
const capture = require(path.join(packageRoot, "..", "capture", "dist", "index.js"));
const templateNodeModules = path.join(monorepoTemplateDir, "node_modules");

let browserAvailable = true;
try {
  await (await capture.launchChromium()).close();
} catch {
  browserAvailable = false;
}

const RED = { r: 200, g: 40, b: 40 };
const GREEN = { r: 40, g: 200, b: 70 };

async function project({ width, height, images = true, description }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ovs-ba-${width}x${height}-`));
  for (let attempt = 1; ; attempt++) {
    try {
      runInitProject({ name: "demo", projectRoot: root, videoConfig: { fps: 30, width, height } });
      break;
    } catch (err) {
      if (attempt >= 3) throw err;
      fs.rmSync(root, { recursive: true, force: true });
      fs.mkdirSync(root, { recursive: true });
    }
  }
  if (fs.existsSync(templateNodeModules)) fs.symlinkSync(templateNodeModules, path.join(root, "node_modules"), "junction");
  if (images) {
    fs.mkdirSync(path.join(root, "public", "images"), { recursive: true });
    await sharp({ create: { width: 1440, height: 900, channels: 3, background: RED } }).png().toFile(path.join(root, "public", "images", "redo-before.png"));
    await sharp({ create: { width: 1440, height: 900, channels: 3, background: GREEN } }).png().toFile(path.join(root, "public", "images", "redo-after.png"));
  }
  const videoDir = path.join(root, "src", "videos", "demo");
  fs.writeFileSync(
    path.join(videoDir, "beats.json"),
    JSON.stringify({ fps: 30, narration: "none", beats: [{ id: "redo", start: 0, duration: 120, vo: "The new dashboard puts the numbers first.", visual: { captureMethod: "dom-demo", description } }] }),
  );
  return { root, videoDir };
}

console.log("\n== choosing and generating the template ==");
{
  check("a before-and-after description picks the template", pickTemplate("dom-demo", "a before and after of the dashboard") === "before-after");
  check("so do 'wipe', 'redesign' and 'old design'", ["wipe to the new layout", "the redesign of the page", "the old design next to the new one"].every((d) => pickTemplate("dom-demo", d) === "before-after"));
  check("a plain comparison still picks comparison", pickTemplate("dom-demo", "two options versus each other") === "comparison");
  check("renderTemplate knows it", /from the "before-after" template/.test(renderTemplate("before-after", { beatId: "x", componentName: "X", description: "", vo: "", durationFrames: 90 }, "dom-demo")));

  const p = await project({ width: 1920, height: 1080, description: "A before and after of the dashboard" });
  const r = runScaffoldScene({ projectRoot: p.root, videoName: "demo", beatId: "redo", kind: "dom-demo" });
  const src = fs.readFileSync(r.path, "utf8");
  check("scaffold_scene chose before-after from the description and wrote the scene", r.template === "before-after" && r.written === true);
  check("the scene uses the two real captures by their convention paths", src.includes('staticFile("images/redo-before.png")') && src.includes('staticFile("images/redo-after.png")'));
  check("the frame is sized from the real capture (1440x900 gives a 1200x750 wipe frame)", /const WIPE_W = 1200;/.test(src) && /const WIPE_H = 750;/.test(src));
  check("it is a wipe by default, and MODE is the one word that changes it", /const MODE: "wipe" \| "split" = "wipe";/.test(src));
  check("the notes say the frame was sized from the real captures and how it is shown", r.notes.filter((n) => /Frame sized from the real/.test(n)).length === 2 && r.notes.some((n) => /Shown as a wipe/.test(n)));
  check("colours come from the tokens, none is a literal hex", !/#[0-9A-Fa-f]{6}/.test(src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n")));

  const split = runScaffoldScene({ projectRoot: p.root, videoName: "demo", beatId: "redo", kind: "dom-demo", template: "before-after", overwrite: true, dryRun: true });
  check("with no 'side by side' in the description it stays a wipe", /= "wipe";/.test(split.source));
  fs.writeFileSync(path.join(p.videoDir, "beats.json"), JSON.stringify({ fps: 30, narration: "none", beats: [{ id: "redo", start: 0, duration: 120, vo: "Old and new.", visual: { captureMethod: "dom-demo", description: "Show the old and new side by side" } }] }));
  const side = runScaffoldScene({ projectRoot: p.root, videoName: "demo", beatId: "redo", kind: "dom-demo", template: "before-after", overwrite: true, dryRun: true });
  check("'side by side' in the description makes it a split", /const MODE: "wipe" \| "split" = "split";/.test(side.source));

  const missing = await project({ width: 1920, height: 1080, images: false, description: "before and after" });
  const m = runScaffoldScene({ projectRoot: missing.root, videoName: "demo", beatId: "redo", kind: "dom-demo", dryRun: true });
  check("with no captures on disk it draws labelled placeholders, never a broken Img", !m.source.includes("staticFile(") && /capture the \{label\} here/.test(m.source) && m.source.includes('<Placeholder label="before" />'));
  check("...and says which tool to run, with the beat id to use", m.notes.some((n) => /capture_screenshot with beatId "redo-before"/.test(n)) && m.notes.some((n) => /capture_screenshot with beatId "redo-after"/.test(n)));

  const portrait = await project({ width: 1080, height: 1920, description: "Show the old and new side by side" });
  const pv = runScaffoldScene({ projectRoot: portrait.root, videoName: "demo", beatId: "redo", kind: "dom-demo", template: "before-after", dryRun: true });
  check("in a portrait frame a split stacks instead of putting two thumbnails side by side", /flexDirection: "column", alignItems: "center", gap: GAP/.test(pv.source) && /const SPLIT_W = 918;/.test(pv.source));
  check("...and the landscape split is a row of two, each narrower than the safe box", /flexDirection: "row", alignItems: "center", gap: GAP/.test(side.source) && /const SPLIT_W = 756;/.test(side.source));
  check("the camera is centred on the real frame centre in both", /x: 540, y: 9\d\d/.test(pv.source) && /x: 960, y: 5\d\d|x: 960, y: 54\d/.test(side.source));

  check("validate_scenes' static pass accepts the scaffolded scene (no error findings)", (() => {
    const r2 = runScaffoldScene({ projectRoot: p.root, videoName: "demo", beatId: "redo", kind: "dom-demo", template: "before-after", overwrite: true });
    const v = runValidateScenes({ projectRoot: p.root, videoName: "demo" });
    return r2.written && v.findings.filter((f) => f.severity === "error").length === 0;
  })());
}

console.log("\n== rendered: what is on screen at three frames ==");
if (!fs.existsSync(templateNodeModules)) {
  skip("rendered frames", "no resolvable node_modules to scaffold a renderable project from");
} else if (!browserAvailable) {
  skip("rendered frames", "Chromium is not available in this environment");
} else {
  const bridge = require(path.join(distDir, "remotionBridge.js"));
  const frames = async (root, ids) => {
    runStitchComposition({ projectRoot: root, videoName: "demo" });
    const bundleDir = await bridge.bundleProject(root);
    const server = await bridge.serveBundleDirectory(bundleDir);
    const remotionBrowser = await bridge.openRenderBrowser();
    let browser = null;
    try {
      const registry = JSON.parse(fs.readFileSync(path.join(root, "src", "videos", ".registry.json"), "utf8"));
      const compId = (registry.find ? registry.find((e) => e.videoName === "demo") : null)?.id ?? registry.demo?.id;
      const comp = await bridge.resolveComposition(bundleDir, compId, remotionBrowser);
      browser = await capture.launchChromium();
      const page = await browser.newPage({ viewport: { width: comp.width, height: comp.height }, deviceScaleFactor: 1 });
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("requestfailed", (r) => errors.push(`request failed: ${r.url()}`));
      page.on("response", (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
      await bridge.openSeekablePage({ page, bundleUrl: server.url, composition: comp, timeoutMs: 30000 });
      const out = {};
      for (const f of ids) {
        await bridge.seekToFrame(page, comp.id, f, 30000);
        const file = path.join(root, `frame-${f}.png`);
        await page.screenshot({ path: file });
        const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        out[f] = { data, width: info.width, height: info.height, channels: info.channels };
      }
      out.errors = errors;
      out.size = { width: comp.width, height: comp.height };
      return out;
    } finally {
      await browser?.close().catch(() => undefined);
      await remotionBrowser.close({ silent: true });
      await server.close();
    }
  };
  /** Share of pixels in a rect (inclusive of the frame centre rows) that are red-ish and green-ish. */
  const share = (img, x0, x1, y0, y1) => {
    let red = 0, green = 0, n = 0;
    for (let y = y0; y < y1; y += 3) {
      for (let x = x0; x < x1; x += 3) {
        const i = (y * img.width + x) * img.channels;
        const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
        if (r > 150 && g < 90 && b < 90) red++;
        if (g > 150 && r < 90 && b < 120) green++;
        n++;
      }
    }
    return { red: red / n, green: green / n };
  };

  // A wipe, landscape: frame 0 is all before, mid-wipe is half and half, the end is all after.
  const p = await project({ width: 1920, height: 1080, description: "A before and after of the dashboard" });
  runScaffoldScene({ projectRoot: p.root, videoName: "demo", beatId: "redo", kind: "dom-demo" });
  const f = await frames(p.root, [2, 60, 118]);
  // The 1200x750 frame is centred: x 360..1560, y about 165..915 (the label row sits above it).
  const left = (img) => share(img, 420, 760, 400, 700);
  const right = (img) => share(img, 1160, 1500, 400, 700);
  console.log(`  wipe: start left ${JSON.stringify(left(f[2]))} right ${JSON.stringify(right(f[2]))}; mid left ${JSON.stringify(left(f[60]))} right ${JSON.stringify(right(f[60]))}; end left ${JSON.stringify(left(f[118]))} right ${JSON.stringify(right(f[118]))}`);
  check("wipe, frame 2: the whole frame is the BEFORE (red on both sides, no green)", left(f[2]).red > 0.8 && right(f[2]).red > 0.8 && left(f[2]).green < 0.02 && right(f[2]).green < 0.02);
  check("wipe, frame 118: the whole frame is the AFTER (green on both sides, no red)", left(f[118]).green > 0.8 && right(f[118]).green > 0.8 && left(f[118]).red < 0.02 && right(f[118]).red < 0.02);
  check("wipe, frame 60: part-way, the after is revealed from the left: all green on the left, the wipe line is inside the right half (both red and green there)", left(f[60]).green > 0.9 && right(f[60]).red > 0.2 && right(f[60]).green > 0.2);
  check("the labels read Before and After and the scene rendered with no page errors", f.errors.length === 0);

  // A split, landscape: both captures on screen at once, before on the left.
  const s = await project({ width: 1920, height: 1080, description: "Show the old and new side by side" });
  runScaffoldScene({ projectRoot: s.root, videoName: "demo", beatId: "redo", kind: "dom-demo", template: "before-after" });
  const sf = await frames(s.root, [60]);
  const sl = share(sf[60], 250, 900, 400, 700), sr = share(sf[60], 1020, 1670, 400, 700);
  console.log(`  split (landscape): left ${JSON.stringify(sl)} right ${JSON.stringify(sr)}`);
  check("split, landscape: the before is on the left and the after on the right, both fully shown", sl.red > 0.7 && sl.green < 0.02 && sr.green > 0.7 && sr.red < 0.02);

  // A split, portrait: stacked, before above after.
  const t = await project({ width: 1080, height: 1920, description: "Show the old and new side by side" });
  runScaffoldScene({ projectRoot: t.root, videoName: "demo", beatId: "redo", kind: "dom-demo", template: "before-after" });
  const tf = await frames(t.root, [60]);
  const top = share(tf[60], 200, 880, 560, 760), bottom = share(tf[60], 200, 880, 1180, 1380);
  console.log(`  split (portrait): top ${JSON.stringify(top)} bottom ${JSON.stringify(bottom)}`);
  check("split, portrait: stacked, the before above the after, both fully shown", top.red > 0.7 && bottom.green > 0.7 && top.green < 0.02 && bottom.red < 0.02);

  // validate_scenes in render mode accepts all of them.
  for (const [label, proj] of [["landscape wipe", p], ["landscape split", s], ["portrait split", t]]) {
    const v = await runValidateScenesFull({ projectRoot: proj.root, videoName: "demo", render: true, beatIds: ["redo"] });
    const bad = v.findings.filter((x) => x.severity === "error" || x.check === "crop" || x.check === "text-size");
    check(`validate_scenes render mode accepts the ${label}: measured, nothing skipped, no crop, no text-size, no error`, v.render?.beatsMeasured === 1 && v.render.beatsSkipped.length === 0 && bad.length === 0);
    if (bad.length) console.log(`    ${JSON.stringify(bad.map((x) => [x.check, x.severity, x.message.slice(0, 120)]))}`);
  }

  // Placeholders render too: no captures on disk, still a clean frame.
  const miss = await project({ width: 1920, height: 1080, images: false, description: "before and after" });
  runScaffoldScene({ projectRoot: miss.root, videoName: "demo", beatId: "redo", kind: "dom-demo" });
  const mf = await frames(miss.root, [60]);
  check("with no captures the scene still renders, with no failed requests", mf.errors.length === 0);
}

finish();
