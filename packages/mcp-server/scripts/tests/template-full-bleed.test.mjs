#!/usr/bin/env node
// template-full-bleed (#239): a screenshot scene scaffolded with frame: "none" fills the frame with no browser
// window around it, from the first frame to the last, and validate_scenes accepts it. The default stays a
// BrowserFrame window. The capture is solid blue, so a rendered frame says exactly what covers the stage.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { require, packageRoot, distDir, monorepoTemplateDir, check, skip, finish } from "./_harness.mjs";

const { runInitProject } = require(path.join(distDir, "tools", "initProject.js"));
const { runScaffoldScene } = require(path.join(distDir, "tools", "scaffoldScene.js"));
const { runStitchComposition } = require(path.join(distDir, "tools", "stitchComposition.js"));
const { runValidateScenes, runValidateScenesFull } = require(path.join(distDir, "tools", "validateScenes.js"));
const sharp = require(path.join(packageRoot, "node_modules", "sharp"));
const capture = require(path.join(packageRoot, "..", "capture", "dist", "index.js"));
const templateNodeModules = path.join(monorepoTemplateDir, "node_modules");

let browserAvailable = true;
try {
  await (await capture.launchChromium()).close();
} catch {
  browserAvailable = false;
}

const BLUE = { r: 30, g: 80, b: 220 };

async function project({ frame } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-full-bleed-"));
  for (let attempt = 1; ; attempt++) {
    try {
      runInitProject({ name: "demo", projectRoot: root, videoConfig: { fps: 30, width: 1920, height: 1080 } });
      break;
    } catch (err) {
      if (attempt >= 3) throw err;
      fs.rmSync(root, { recursive: true, force: true });
      fs.mkdirSync(root, { recursive: true });
    }
  }
  if (fs.existsSync(templateNodeModules)) fs.symlinkSync(templateNodeModules, path.join(root, "node_modules"), "junction");
  fs.mkdirSync(path.join(root, "public", "images"), { recursive: true });
  // A 16:10 capture, the config's default viewport, on a 16:9 stage: the case a window letterboxes.
  await sharp({ create: { width: 1440, height: 900, channels: 3, background: BLUE } }).png().toFile(path.join(root, "public", "images", "site.png"));
  const visual = { captureMethod: "screenshot", url: "https://example.com", interactions: [], ...(frame ? { frame } : {}) };
  fs.writeFileSync(
    path.join(root, "src", "videos", "demo", "beats.json"),
    JSON.stringify({ fps: 30, narration: "none", beats: [{ id: "site", start: 0, duration: 120, vo: "The real site, edge to edge.", visual }] }),
  );
  return root;
}

console.log("\n== generating the scene ==");
{
  const root = await project();
  const full = runScaffoldScene({ projectRoot: root, videoName: "demo", beatId: "site", kind: "real-screenshot", frame: "none", dryRun: true });
  check("frame: none writes no BrowserFrame", !/BrowserFrame/.test(full.source));
  check("...the capture covers the stage, top aligned", /objectFit: "cover", objectPosition: "top"/.test(full.source) && /inset: 0, width: "100%", height: "100%"/.test(full.source));
  check("...the camera starts on the full frame and pushes in a little", /frame: 0, x: 960, y: 540, scale: 1 }/.test(full.source) && /scale: 1\.12, easing: E\.drift/.test(full.source));
  check("...and a note says it is full-bleed", full.notes.some((n) => /Full-bleed/.test(n)));

  const windowed = runScaffoldScene({ projectRoot: root, videoName: "demo", beatId: "site", kind: "real-screenshot", dryRun: true });
  check("the default is still a BrowserFrame window", /<BrowserFrame/.test(windowed.source) && !windowed.notes.some((n) => /Full-bleed/.test(n)));

  const fromBeat = await project({ frame: "none" });
  const beatScene = runScaffoldScene({ projectRoot: fromBeat, videoName: "demo", beatId: "site", kind: "real-screenshot", dryRun: true });
  check("a beat whose visual.frame is none scaffolds full-bleed", !/BrowserFrame/.test(beatScene.source));
  const overridden = runScaffoldScene({ projectRoot: fromBeat, videoName: "demo", beatId: "site", kind: "real-screenshot", frame: "browser", dryRun: true });
  check("...and the frame input overrides the beat", /<BrowserFrame/.test(overridden.source));

  runScaffoldScene({ projectRoot: root, videoName: "demo", beatId: "site", kind: "real-screenshot", frame: "none" });
  const v = runValidateScenes({ projectRoot: root, videoName: "demo" });
  check("validate_scenes' static pass accepts it (no error findings)", v.findings.filter((f) => f.severity === "error").length === 0);
}

console.log("\n== rendered: the capture fills the frame ==");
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
      await bridge.openSeekablePage({ page, bundleUrl: server.url, composition: comp, timeoutMs: 30000 });
      const out = { errors };
      for (const f of ids) {
        await bridge.seekToFrame(page, comp.id, f, 30000);
        const file = path.join(root, `frame-${f}.png`);
        await page.screenshot({ path: file });
        const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        out[f] = { data, width: info.width, height: info.height, channels: info.channels };
      }
      return out;
    } finally {
      await browser?.close().catch(() => undefined);
      await remotionBrowser.close({ silent: true });
      await server.close();
    }
  };
  /** Share of blue-ish pixels in a band, sampled every 3 px. */
  const blue = (img, x0, x1, y0, y1) => {
    let hit = 0, n = 0;
    for (let y = y0; y < y1; y += 3) {
      for (let x = x0; x < x1; x += 3) {
        const i = (y * img.width + x) * img.channels;
        const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]];
        if (b > 120 && r < 110 && b > g + 50) hit++;
        n++;
      }
    }
    return hit / n;
  };
  // The edges of the stage (a 60 px band on each side, clear of the caption) are where a window would leave stage.
  const edges = (img) => Math.min(blue(img, 0, 60, 60, 900), blue(img, 1860, 1920, 60, 900), blue(img, 60, 1860, 0, 60));

  const full = await project();
  runScaffoldScene({ projectRoot: full, videoName: "demo", beatId: "site", kind: "real-screenshot", frame: "none" });
  const f = await frames(full, [0, 60, 119]);
  console.log(`  full-bleed edges blue share: ${[0, 60, 119].map((n) => edges(f[n]).toFixed(2)).join(", ")}`);
  check("full-bleed: the capture reaches every edge of the stage at the start, middle and end", [0, 60, 119].every((n) => edges(f[n]) > 0.85));
  check("...and it rendered with no page errors", f.errors.length === 0);

  const windowed = await project();
  runScaffoldScene({ projectRoot: windowed, videoName: "demo", beatId: "site", kind: "real-screenshot" });
  const w = await frames(windowed, [0]);
  console.log(`  window edges blue share: ${edges(w[0]).toFixed(2)}`);
  check("control: the default window leaves stage at the edges", edges(w[0]) < 0.3);

  const v = await runValidateScenesFull({ projectRoot: full, videoName: "demo", render: true, beatIds: ["site"] });
  const bad = v.findings.filter((x) => x.severity === "error" || x.check === "text-size");
  check("validate_scenes render mode measures it with no error and no text-size finding", v.render?.beatsMeasured === 1 && v.render.beatsSkipped.length === 0 && bad.length === 0);
  if (bad.length) console.log(`    ${JSON.stringify(bad.map((x) => [x.check, x.severity, x.message.slice(0, 140)]))}`);
}

finish();
