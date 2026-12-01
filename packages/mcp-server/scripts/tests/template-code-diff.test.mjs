#!/usr/bin/env node
// template-code-diff: scaffold_scene's code-diff template (#206): a unified diff in core's CodePanel with added and removed
// lines tinted in the success and danger tokens. Parsing is tested on its own, then the scaffolded scene is rendered and the
// rows measured: distinct, in the token colours (a brand recolours them), text exact, a long diff scrolls, and
// validate_scenes accepts it in landscape and portrait.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { require, packageRoot, distDir, monorepoTemplateDir, check, skip, finish } from "./_harness.mjs";

const { runInitProject } = require(path.join(distDir, "tools", "initProject.js"));
const { runScaffoldScene } = require(path.join(distDir, "tools", "scaffoldScene.js"));
const { runStitchComposition } = require(path.join(distDir, "tools", "stitchComposition.js"));
const { runValidateScenes, runValidateScenesFull } = require(path.join(distDir, "tools", "validateScenes.js"));
const { pickTemplate } = require(path.join(distDir, "scenes", "templates.js"));
const info = require(path.join(distDir, "scenes", "diffInfo.js"));
const capture = require(path.join(packageRoot, "..", "capture", "dist", "index.js"));
const templateNodeModules = path.join(monorepoTemplateDir, "node_modules");
const fails = (f) => { try { f(); return null; } catch (e) { return String(e.message); } };
const kinds = (d) => d.lines.map((l) => l.kind).join(",");

const GIT = [
  "From 1234 Mon Sep 17 00:00:00 2001", "Subject: [PATCH] greet", "",
  "diff --git a/src/greeting.ts b/src/greeting.ts", "index 111..222 100644", "--- a/src/greeting.ts", "+++ b/src/greeting.ts",
  "@@ -1,3 +1,4 @@ export function", " export function greet(name: string) {", '-  return "Hello " + name;', "+  const clean = name.trim();", "+  return `Hello ${clean}`;", " }",
  "diff --git a/old.txt b/old.txt", "deleted file mode 100644", "--- a/old.txt", "+++ /dev/null", "@@ -1,2 +0,0 @@", "-gone one", "-gone two",
  "diff --git a/new.txt b/new.txt", "new file mode 100644", "--- /dev/null", "+++ b/new.txt", "@@ -0,0 +1 @@", "+brand new", "\\ No newline at end of file", "",
].join("\n");

console.log("\n== reading a diff ==");
{
  const d = info.parseUnifiedDiff(GIT);
  check("the commit text before the first file is ignored", !d.lines.some((l) => /PATCH|Subject/.test(l.text)));
  check("three files are found: the new side's name, and the old side's for a deleted file", JSON.stringify(d.files) === JSON.stringify(["src/greeting.ts", "old.txt", "new.txt"]));
  check("each file starts with a file line, each hunk with a hunk line, then the changes", kinds(d) === "file,hunk,context,remove,add,add,context,file,hunk,remove,remove,file,hunk,add");
  check("added and removed lines are counted: 3 added, 3 removed", d.added === 3 && d.removed === 3);
  check("the leading + - and space are taken off, the text is kept exactly (indent and all)", d.lines[3].text === '  return "Hello " + name;' && d.lines[4].text === "  const clean = name.trim();");
  check("'\\ No newline at end of file' is not a line", !d.lines.some((l) => /No newline/.test(l.text)));
  check("the hunk header is kept as written", d.lines[1].text === "@@ -1,3 +1,4 @@ export function");

  const tricky = info.parseUnifiedDiff(["--- a/q.sql", "+++ b/q.sql", "@@ -1,2 +1,2 @@", "--- a comment that starts with dashes", "+-- a comment that starts with dashes, changed", " keep", ""].join("\n"));
  check("a removed line that reads '-- comment' (so '--- comment' in the diff) is a removed line, not a file header: the hunk's own counts decide", kinds(tricky) === "file,hunk,remove,add,context" && tricky.lines[2].text === "-- a comment that starts with dashes");
  check("CRLF diffs read the same", info.parseUnifiedDiff(GIT.replace(/\n/g, "\r\n")).added === 3);
  check("an empty line inside a hunk is an empty context line", info.parseUnifiedDiff("@@ -1,3 +1,3 @@\n a\n\n-b\n+c\n").lines.map((l) => l.kind).join() === "hunk,context,context,remove,add");

  const bare = info.parseUnifiedDiff("-const a = 1;\n+const a = 2;\n unchanged\n");
  check("a bare diff of + and - lines (no headers) is read too", kinds(bare) === "remove,add,context" && bare.added === 1 && bare.removed === 1);
  check("text with no changed lines is read as nothing", info.parseUnifiedDiff("just some words\nand more\n").lines.length === 0 && info.parseUnifiedDiff("").lines.length === 0);

  const s = info.diffForScene(d, 30);
  check("a multi-file diff is titled with the first file and a count of the others", s.title === "src/greeting.ts (+2 more files)" && info.diffForScene(info.parseUnifiedDiff(info.PLACEHOLDER_DIFF), 30).title === "src/greeting.ts");
  check("a line wider than the panel is cut with an ellipsis, and tabs become two spaces", info.diffForScene(info.parseUnifiedDiff("@@ -1 +1 @@\n-x\n+\tvery " + "long ".repeat(30) + "\n"), 20).lines[2].text.endsWith("…") && info.diffForScene(info.parseUnifiedDiff("@@ -1 +1 @@\n-x\n+\ty\n"), 20).lines[2].text === "  y");
  const long = info.parseUnifiedDiff("@@ -1,0 +1,90 @@\n" + Array.from({ length: 90 }, (_, i) => `+line ${i}`).join("\n") + "\n");
  const cut = info.diffForScene(long, 80);
  check("a 90 line diff is capped at 60 lines (including its hunk header) and reports 31 hidden", cut.lines.length === 60 && cut.hidden === 31 && info.MAX_DIFF_LINES === 60);
}

console.log("\n== choosing the template ==");
check("'diff', 'patch', 'pull request' and 'code change' pick code-diff, even when the diff is of package.json", ["the diff of the fix", "apply the patch", "the pull request", "a code change", "the diff of package.json"].every((d) => pickTemplate("dom-demo", d) === "code-diff"));
check("a plain code or config description still picks code", pickTemplate("dom-demo", "the mcp.json config snippet") === "code");

async function project({ width, height, duration = 150 }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ovs-cd-${width}x${height}-`));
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
  const videoDir = path.join(root, "src", "videos", "demo");
  fs.writeFileSync(path.join(videoDir, "beats.json"), JSON.stringify({ fps: 30, narration: "none", beats: [{ id: "the-fix", start: 0, duration, vo: "Here is the fix.", visual: { captureMethod: "dom-demo", description: "The diff of the fix" } }] }));
  return { root, videoDir };
}
const scaffold = (p, extra = {}) => runScaffoldScene({ projectRoot: p.root, videoName: "demo", beatId: "the-fix", kind: "dom-demo", template: "code-diff", overwrite: true, ...extra });

console.log("\n== scaffolding ==");
const SHORT = ["diff --git a/src/greeting.ts b/src/greeting.ts", "--- a/src/greeting.ts", "+++ b/src/greeting.ts", "@@ -1,3 +1,4 @@", " export function greet(name: string) {", '-  return "Hello " + name;', "+  const clean = name.trim();", "+  return `Hello ${clean}`;", " }", ""].join("\n");
{
  const p = await project({ width: 1920, height: 1080 });
  const r = scaffold(p, { diff: SHORT });
  const src = fs.readFileSync(r.path, "utf8");
  check("scaffold_scene writes the scene from the diff input", r.template === "code-diff" && r.written);
  const lines = JSON.parse(/const LINES: CodeLine\[\] = (.*);\n/.exec(src)[1]);
  const marks = JSON.parse(/const MARKS: \(DiffMark \| null\)\[\] = (.*);\n/.exec(src)[1]);
  check("LINES and MARKS are literals: the text of every row and which are added and removed", lines.length === 7 && lines[3][0].t === '  return "Hello " + name;' && JSON.stringify(marks) === JSON.stringify([null, null, null, "remove", "add", "add", null]));
  check("the title carries the file and the counts", /title="src\/greeting\.ts   \+2 -1"/.test(src));
  check("the panel is core's CodePanel with marks, no literal colour anywhere", /<CodePanel/.test(src) && /marks=\{MARKS\}/.test(src) && !/#[0-9A-Fa-f]{6}/.test(src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n")));
  check("the notes say what was read", r.notes.some((n) => /Diff read: src\/greeting\.ts, \+2 -1, 7 line\(s\) shown/.test(n)));
  check("a diff that fits does not scroll", /const MAX_SCROLL = 0;/.test(src));

  check("a diff with no changed lines fails before anything is written, saying what to pass", /diff has no added or removed lines/.test(fails(() => scaffold(p, { diff: "just words" })) ?? ""));
  const none = scaffold(p, { dryRun: true });
  check("with no diff it shows a placeholder one and says how to fix that", /Replace|placeholder one/.test(none.source) && none.notes.some((n) => /shows a small placeholder diff\. Pass diff/.test(n)) && /greet/.test(none.source));

  const longDiff = "@@ -1,0 +1,90 @@\n" + Array.from({ length: 90 }, (_, i) => `+const value${i} = ${i};`).join("\n") + "\n";
  const lr = scaffold(p, { diff: longDiff, dryRun: true });
  check("a long diff is capped at 60 lines, scrolls through them, and the notes say so", /const MAX_SCROLL = [1-9]\d+;/.test(lr.source) && lr.notes.some((n) => /only the first 60 are kept and the panel scrolls/.test(n)) && /31 more line\(s\) of the diff were cut/.test(lr.source));
  const pv = await project({ width: 1080, height: 1920 });
  const port = scaffold(pv, { diff: SHORT, dryRun: true });
  check("in a portrait frame the panel is the width of the safe box and taller (1000), the camera centred on 540,960", /width=\{878\}/.test(port.source) && /height=\{1000\}/.test(port.source) && /x: 540, y: 9\d\d/.test(port.source));
  check("validate_scenes' static pass accepts the scaffolded scene", (() => { scaffold(p, { diff: SHORT }); return runValidateScenes({ projectRoot: p.root, videoName: "demo" }).findings.filter((f) => f.severity === "error").length === 0; })());
}

console.log("\n== rendered ==");
let browserAvailable = true;
try {
  await (await capture.launchChromium()).close();
} catch {
  browserAvailable = false;
}
if (!fs.existsSync(templateNodeModules)) {
  skip("rendered frames", "no resolvable node_modules to scaffold a renderable project from");
} else if (!browserAvailable) {
  skip("rendered frames", "Chromium is not available in this environment");
} else {
  const bridge = require(path.join(distDir, "remotionBridge.js"));
  const sharp = require(path.join(packageRoot, "node_modules", "sharp"));
  const inScene = async (root, fn) => {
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
      const at = async (f) => { await bridge.seekToFrame(page, comp.id, f, 30000); };
      const shot = async (f) => {
        await at(f);
        const file = path.join(root, `frame-${f}.png`);
        await page.screenshot({ path: file });
        const { data, info: im } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        return { data, width: im.width, channels: im.channels, file };
      };
      return await fn({ page, at, shot, errors });
    } finally {
      await browser?.close().catch(() => undefined);
      await remotionBrowser.close({ silent: true });
      await server.close();
    }
  };
  /** Every row of the code panel: its text without the gutter number and sign, its mark, its background, its sign and its box. */
  const rows = (page) =>
    page.evaluate(() => {
      const panelRows = [...document.querySelectorAll("div")].filter((d) => d.children.length >= 2 && getComputedStyle(d).fontFamily.includes("JetBrains") && getComputedStyle(d).display === "flex" && /^\d+$/.test(d.children[0].textContent ?? "") );
      return panelRows.map((r) => {
        const box = r.getBoundingClientRect();
        const kids = [...r.children];
        const hasSign = kids.length === 3;
        const code = kids[kids.length - 1];
        return { mark: r.getAttribute("data-ovs-mark"), bg: getComputedStyle(r).backgroundColor, sign: hasSign ? kids[1].textContent : null, text: code.textContent, top: box.top, bottom: box.bottom, left: box.left, right: box.right, n: kids[0].textContent };
      });
    });
  const panelBox = (page) => page.evaluate(() => { const r = [...document.querySelectorAll("div")].find((d) => d.style.borderRadius && d.style.overflow === "hidden" && d.style.boxShadow)?.getBoundingClientRect(); return r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null; });
  const px = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * img.channels; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };

  const p = await project({ width: 1920, height: 1080 });
  scaffold(p, { diff: SHORT });
  await inScene(p.root, async ({ page, at, shot, errors }) => {
    const f = await shot(60);
    const r = await rows(page);
    console.log(`  rows: ${r.map((x) => `${x.sign ?? "?"}${x.mark ?? "-"}`).join(" ")}`);
    check("seven rows are drawn, with the mark each line was given", r.length === 7 && r.map((x) => x.mark).join() === ",,,remove,add,add,".replace(/,,/g, ",,") || r.map((x) => x.mark ?? "").join("|") === "|||remove|add|add|");
    check("each row shows its sign: - for removed, + for added, blank for unchanged", r.map((x) => x.sign).join("") === "   -++ ");
    check("the text of each row is exactly the diff's, indentation and all", r.map((x) => x.text).join("\n") === ["src/greeting.ts", "@@ -1,3 +1,4 @@", "export function greet(name: string) {", '  return "Hello " + name;', "  const clean = name.trim();", "  return `Hello ${clean}`;", "}"].join("\n"));
    const rgba = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])] : null; };
    const same = (c, [R, G, B]) => { const v = rgba(c); return v !== null && v[0] === R && v[1] === G && v[2] === B && Math.abs(v[3] - 0.149) < 0.01; };
    check("added rows are tinted with the success token and removed rows with the danger token (rgb 62,207,142 and 242,109,109 at 15%)", same(r[4].bg, [62, 207, 142]) && same(r[5].bg, [62, 207, 142]) && same(r[3].bg, [242, 109, 109]));
    check("unchanged rows have no tint", r[2].bg === "rgba(0, 0, 0, 0)" && r[0].bg === "rgba(0, 0, 0, 0)");
    // The pixels agree with the styles: sample a spot in each row that has no text in it.
    const sample = (row) => px(f, row.right - 40, (row.top + row.bottom) / 2);
    const add = sample(r[4]), rem = sample(r[3]), ctx = sample(r[2]);
    console.log(`  row backgrounds: added ${add}, removed ${rem}, unchanged ${ctx}`);
    check("on screen an added row is greener than an unchanged one, and a removed row redder", add[1] - add[0] > ctx[1] - ctx[0] + 8 && rem[0] - rem[1] > ctx[0] - ctx[1] + 8);
    check("added and removed rows are distinct from each other", Math.abs(add[0] - rem[0]) > 10 || Math.abs(add[1] - rem[1]) > 10);
    check("no page errors", errors.length === 0);
  });

  // A brand recolours the diff.
  const b = await project({ width: 1920, height: 1080 });
  scaffold(b, { diff: SHORT });
  const sceneFile = path.join(b.videoDir, "scenes", "TheFix.tsx");
  fs.writeFileSync(sceneFile, fs.readFileSync(sceneFile, "utf8").replace('import React from "react";', 'import React from "react";\nimport { applyBrand } from "@openvidstudio/core";\napplyBrand({ color: { success: "#0000FF", danger: "#FFFF00" } });'));
  await inScene(b.root, async ({ page, at }) => {
    await at(60);
    const r = await rows(page);
    check("with a brand applied the tints follow it: added is the brand's success (blue here), removed its danger (yellow)", (() => { const v = (c) => /rgba\((\d+), (\d+), (\d+)/.exec(c).slice(1, 4).join(); return v(r[4].bg) === "0,0,255" && v(r[3].bg) === "255,255,0"; })());
  });

  // A long diff scrolls on the beat's own timing.
  const L = await project({ width: 1920, height: 1080, duration: 150 });
  scaffold(L, { diff: "@@ -1,0 +1,40 @@\n" + Array.from({ length: 40 }, (_, i) => `+const value${i} = ${i};`).join("\n") + "\n" });
  await inScene(L.root, async ({ page, at }) => {
    await at(0);
    const panel = await panelBox(page);
    const start = await rows(page);
    await at(149);
    const end = await rows(page);
    const visible = (r) => r.filter((x) => x.top >= panel.top + 40 && x.bottom <= panel.bottom + 1);
    console.log(`  long diff: first visible row at the start "${visible(start)[0]?.text}", at the end "${visible(end)[0]?.text}"`);
    check("at the start the first line of the diff is in view", visible(start).some((x) => x.text === "@@ -1,0 +1,40 @@" || /value0\b/.test(x.text)) && start[0].top >= panel.top);
    check("by the end the panel has scrolled: the first lines are out of view and the last line is in view", !visible(end).some((x) => /value0 =/.test(x.text)) && visible(end).some((x) => /value39/.test(x.text)));
  });

  // validate_scenes accepts it in landscape (short, long) and portrait.
  for (const [label, w, h, d] of [["landscape, short diff", 1920, 1080, SHORT], ["landscape, long diff", 1920, 1080, "@@ -1,0 +1,40 @@\n" + Array.from({ length: 40 }, (_, i) => `+const value${i} = ${i};`).join("\n") + "\n"], ["portrait", 1080, 1920, SHORT]]) {
    const q = await project({ width: w, height: h, duration: 300 });
    scaffold(q, { diff: d });
    runStitchComposition({ projectRoot: q.root, videoName: "demo" });
    const v = await runValidateScenesFull({ projectRoot: q.root, videoName: "demo", render: true, beatIds: ["the-fix"] });
    const bad = v.findings.filter((x) => x.severity === "error" || x.check === "crop");
    check(`validate_scenes render mode accepts the ${label}: measured, nothing skipped, no crop, no error (and no contrast finding)`, v.render?.beatsMeasured === 1 && v.render.beatsSkipped.length === 0 && bad.length === 0);
    if (bad.length) console.log(`    ${JSON.stringify(bad.map((x) => [x.check, x.severity, x.message.slice(0, 140)]))}`);
  }

  // CodePanel without marks is what it was: the code template has no signs and no marks.
  const c = await project({ width: 1920, height: 1080 });
  runScaffoldScene({ projectRoot: c.root, videoName: "demo", beatId: "the-fix", kind: "dom-demo", template: "code", overwrite: true });
  await inScene(c.root, async ({ page, at }) => {
    await at(40);
    const r = await rows(page);
    check("the plain code template is untouched: three rows, no sign column, no marks", r.length === 3 && r.every((x) => x.sign === null && x.mark === null));
  });
}

finish();
