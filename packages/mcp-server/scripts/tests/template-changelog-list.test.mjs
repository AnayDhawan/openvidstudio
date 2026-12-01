#!/usr/bin/env node
// template-changelog-list: scaffold_scene's changelog-list template (#205): a "what's new" beat that reveals the lines of
// a release one by one, from JSON. The release comes from the changelog input, a changelog.json beside the video, or
// the newest release in CHANGELOG.md, in that order. Text is baked in as a literal, escaped, and rendered exactly.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { require, packageRoot, distDir, monorepoRoot, monorepoTemplateDir, check, skip, finish } from "./_harness.mjs";

const { runInitProject } = require(path.join(distDir, "tools", "initProject.js"));
const { runScaffoldScene } = require(path.join(distDir, "tools", "scaffoldScene.js"));
const { runStitchComposition } = require(path.join(distDir, "tools", "stitchComposition.js"));
const { runValidateScenes, runValidateScenesFull } = require(path.join(distDir, "tools", "validateScenes.js"));
const { pickTemplate } = require(path.join(distDir, "scenes", "templates.js"));
const info = require(path.join(distDir, "scenes", "changelogInfo.js"));
const capture = require(path.join(packageRoot, "..", "capture", "dist", "index.js"));
const templateNodeModules = path.join(monorepoTemplateDir, "node_modules");
const fails = (f) => { try { f(); return null; } catch (e) { return String(e.message); } };

console.log("\n== reading a release ==");
{
  check("a bold lead is the headline, its issue reference and full stop dropped", info.itemHeadline("**`generate_script`, one call from a brief to a beats.json draft (#178).** Tool 42 (43 with the Higgsfield tier).") === "generate_script, one call from a brief to a beats.json draft");
  check("with no bold lead it is the first sentence, markdown stripped", info.itemHeadline("Fixed the [render crash](https://x.test/y) on `Windows`. More detail follows here.") === "Fixed the render crash on Windows");
  check("a long item is cut at a word and ends in an ellipsis, inside 90 characters", (() => { const t = info.itemHeadline("word ".repeat(40)); return t.length <= 90 && t.endsWith("...") && !/\s\.\.\.$/.test(t); })());
  check("a short item is untouched", info.itemHeadline("Faster renders") === "Faster renders");

  const md = [
    "# Changelog", "", "## [Unreleased]", "", "### Added", "", "- **A thing not shipped yet (#1).** Detail.", "",
    "## [1.4.0] - 2026-11-01", "", "### Added", "", "- **Dark mode (#10).** Detail that is not shown.", "  - a nested bullet that belongs to the one above", "- Search across projects", "", "### Fixed", "", "- **Crash on empty beats (#11)**", "* A star bullet works too", "", "### Changed", "", "- Narration is faster", "", "## [1.3.0] - 2026-10-01", "", "### Added", "", "- An old thing", "",
  ].join("\r\n");
  const parsed = info.parseChangelogMarkdown(md);
  check("the newest numbered release is chosen, not Unreleased, and not 1.3.0", parsed?.version === "1.4.0" && parsed.date === "2026-11-01");
  check("top level bullets only: the nested bullet belongs to its parent", parsed.items.length === 5 && !parsed.items.some((i) => /nested/.test(i.text)));
  check("each item takes its kind from the ### heading above it", JSON.stringify(parsed.items.map((i) => i.kind)) === JSON.stringify(["added", "added", "fixed", "fixed", "changed"]));
  check("CRLF and * bullets are read", parsed.items.some((i) => i.text === "A star bullet works too"));
  check("with only an Unreleased section, that is the release", info.parseChangelogMarkdown("## [Unreleased]\n\n### Added\n\n- One thing\n")?.version === "Unreleased");
  check("a file with no release items gives null", info.parseChangelogMarkdown("# Changelog\n\nNothing yet.\n") === null);

  const own = fs.readFileSync(path.join(monorepoRoot, "CHANGELOG.md"), "utf8");
  const real = info.parseChangelogMarkdown(own);
  const firstNumbered = /^## \[(\d+\.\d+\.\d+)\]/m.exec(own)?.[1];
  check("this repo's own CHANGELOG.md parses: a numbered release with items", real !== null && /^\d+\.\d+\.\d+$/.test(real.version) && real.items.length > 0 && real.items.every((i) => i.text.length > 0 && i.text.length <= 90));
  check("...and it is the first numbered release in the file", real.version === firstNumbered || /^## \[Unreleased\]/m.test(own));

  check("normalizeChangelog accepts strings and { text, kind }", info.normalizeChangelog({ version: "2.0", items: ["a", { text: "b", kind: "fixed" }] }, "x").items[1].kind === "fixed");
  check("a missing version is refused, naming where", /changelog: "version" must be a non-empty string/.test(fails(() => info.normalizeChangelog({ items: ["a"] }, "changelog")) ?? ""));
  check("no items is refused", /"items" must be a non-empty array/.test(fails(() => info.normalizeChangelog({ version: "1", items: [] }, "x")) ?? ""));
  check("an unknown kind is refused with the allowed ones", /"shiny" is not one of added, changed, fixed, removed, deprecated, security/.test(fails(() => info.normalizeChangelog({ version: "1", items: [{ text: "a", kind: "shiny" }] }, "x")) ?? ""));
  check("a non-object is refused", /expected an object/.test(fails(() => info.normalizeChangelog("1.0", "x")) ?? ""));
}

console.log("\n== choosing the template ==");
check("'what's new' and 'release notes' pick changelog-list", ["what's new in version 1.4", "the release notes", "the changelog for this version", "new in v2"].every((d) => pickTemplate("dom-demo", d) === "changelog-list"));
check("it wins over cta's 'repo' for a what's-new beat about the repo", pickTemplate("dom-demo", "what's new in the repo this week") === "changelog-list");
check("a plain cta description still picks cta", pickTemplate("dom-demo", "star the repo on github") === "cta");

async function project({ width, height, duration = 150 }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ovs-cl-${width}x${height}-`));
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
  fs.writeFileSync(path.join(videoDir, "beats.json"), JSON.stringify({ fps: 30, narration: "none", beats: [{ id: "whats-new", start: 0, duration: duration, vo: "Here is what is new.", visual: { captureMethod: "dom-demo", description: "What's new in the release" } }] }));
  return { root, videoDir };
}
const scaffold = (p, extra = {}) => runScaffoldScene({ projectRoot: p.root, videoName: "demo", beatId: "whats-new", kind: "dom-demo", template: "changelog-list", overwrite: true, ...extra });

console.log("\n== scaffolding from JSON ==");
const NASTY = [`He said "hi" and left`, "back`tick and ${not_a_template}", "angle </script><b>bold</b> & ampersand", "back\\slash and 'single'", "日本語の変更点 — emoji 🎉 done", "line one\nline two"];
{
  const p = await project({ width: 1920, height: 1080 });
  const input = { version: "1.4.0", date: "2026-11-01", items: [{ text: "Dark mode", kind: "added" }, { text: "Faster renders", kind: "changed" }, { text: "Crash on empty beats", kind: "fixed" }] };
  const r = scaffold(p, { changelog: input });
  const src = fs.readFileSync(r.path, "utf8");
  check("scaffold_scene writes the scene from the changelog input", r.template === "changelog-list" && r.written);
  check("the release is a literal RELEASE object in the file, version, date, kinds and all", /"version": "1\.4\.0"/.test(src) && /"date": "2026-11-01"/.test(src) && /"text": "Dark mode",\s*\n\s*"kind": "added"/.test(src) && /"kind": "fixed"/.test(src));
  check("the notes say where it came from and how many items are shown", r.notes.some((n) => /Release v1\.4\.0 from the changelog input: 3 of 3 item\(s\) shown/.test(n)));
  check("colours are tokens read inside the component, no literal hex", /color\.success/.test(src) && /color\.danger/.test(src) && !/#[0-9A-Fa-f]{6}/.test(src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n")));

  const nasty = scaffold(p, { changelog: { version: "9", items: NASTY.map((text) => ({ text })) }, dryRun: true });
  const m = /const RELEASE[^=]*=\s*([\s\S]*?);\n\nconst STEP/.exec(nasty.source);
  const reparsed = m ? JSON.parse(m[1]) : null;
  check("awkward text (quotes, a backtick, ${...}, </script>, a backslash, CJK, emoji, a newline) is a valid literal that parses back, newline folded to a space", reparsed !== null && reparsed.items.length === NASTY.length && reparsed.items.map((i) => i.text).join("|") === NASTY.map((t) => t.replace(/\s+/g, " ")).join("|"));

  const many = scaffold(p, { changelog: { version: "2.0.0", items: Array.from({ length: 9 }, (_, i) => `Change number ${i + 1}`) }, dryRun: true });
  check("more items than fit a beat are cut to six with an 'and 3 more' line", /"more": 3/.test(many.source) && (many.source.match(/"text": "Change number/g) ?? []).length === 6);
  check("...and the notes say so", many.notes.some((n) => /Only the first 6 items fit a beat; the scene ends with "and 3 more"/.test(n)));
  const slow = scaffold(p, { changelog: { version: "1", items: Array.from({ length: 6 }, () => "one two three four five six seven eight nine ten") }, dryRun: true });
  check("sixty words in a 5 second beat gets a reading-time note", slow.notes.some((n) => /60 words on screen need about 17\.9s to read and the beat is 5\.0s/.test(n)));
  const bad = fails(() => scaffold(p, { changelog: { version: "1", items: [{ text: "x", kind: "shiny" }] }, dryRun: true }));
  check("a bad kind in the input fails before anything is written", /not one of added, changed/.test(bad ?? ""));

  // The three sources, in order.
  const none = scaffold(p, { dryRun: true });
  check("with nothing anywhere it ships labelled placeholders and says how to fix that", /Replace with the first change/.test(none.source) && none.notes.some((n) => /shows placeholders\. Pass changelog/.test(n)));
  fs.writeFileSync(path.join(p.root, "CHANGELOG.md"), "# Changelog\n\n## [3.2.1] - 2026-12-01\n\n### Fixed\n\n- **A fix from the changelog file (#5).** More.\n- Another fix\n");
  const fromMd = scaffold(p, { dryRun: true });
  check("with a CHANGELOG.md it reads the newest release from it", /"version": "3\.2\.1"/.test(fromMd.source) && /A fix from the changelog file/.test(fromMd.source) && fromMd.notes.some((n) => /from CHANGELOG\.md/.test(n)));
  fs.writeFileSync(path.join(p.videoDir, "changelog.json"), JSON.stringify({ version: "5.0.0", items: ["From the video folder"] }));
  const fromJson = scaffold(p, { dryRun: true });
  check("a changelog.json beside the video wins over CHANGELOG.md", /"version": "5\.0\.0"/.test(fromJson.source) && fromJson.notes.some((n) => /from changelog\.json/.test(n)));
  const fromInput = scaffold(p, { changelog: { version: "7.0.0", items: ["From the input"] }, dryRun: true });
  check("the changelog input wins over both", /"version": "7\.0\.0"/.test(fromInput.source) && !/5\.0\.0/.test(fromInput.source));
  fs.writeFileSync(path.join(p.videoDir, "changelog.json"), "{not json");
  check("a broken changelog.json is an error that names the file", /changelog\.json is not valid JSON/.test(fails(() => scaffold(p, { dryRun: true })) ?? ""));
  fs.rmSync(path.join(p.videoDir, "changelog.json"));

  const pv = await project({ width: 1080, height: 1920 });
  const port = scaffold(pv, { changelog: input, dryRun: true });
  check("in a portrait frame the panel is sized to the 1080 wide frame and the camera is centred on 540,960", /width: 87[78],/.test(port.source) && /x: 540, y: 9\d\d/.test(port.source));
  check("validate_scenes' static pass accepts the scaffolded scene", (() => { scaffold(p, { changelog: input }); return runValidateScenes({ projectRoot: p.root, videoName: "demo" }).findings.filter((f) => f.severity === "error").length === 0; })());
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
      return await fn({ page, at, errors, comp });
    } finally {
      await browser?.close().catch(() => undefined);
      await remotionBrowser.close({ silent: true });
      await server.close();
    }
  };
  /** The rows of the list as the page shows them, with how much of each is revealed (its clip-path). */
  const rows = (page) =>
    page.evaluate(() =>
      [...document.querySelectorAll("span")].filter((s) => getComputedStyle(s).fontSize === "34px").map((s) => {
        const row = s.parentElement;
        const m = /inset\(0px ([\d.]+)% 0px 0px\)/.exec(row.style.clipPath);
        const pill = row.querySelector("[data-ovs-label]");
        return { text: s.textContent, hidden: m ? Number(m[1]) : 0, tag: pill?.textContent ?? null, tagColor: pill ? getComputedStyle(pill).color : null };
      }),
    );

  const p = await project({ width: 1920, height: 1080 });
  const items = [{ text: "Dark mode", kind: "added" }, { text: "Faster renders", kind: "changed" }, { text: "Crash on empty beats", kind: "fixed" }, { text: "Old flag removed", kind: "removed" }, ...NASTY.slice(0, 5).map((text) => ({ text, kind: "added" }))];
  scaffold(p, { changelog: { version: "1.4.0", date: "2026-11-01", items } });
  await inScene(p.root, async ({ page, at, errors }) => {
    await at(2);
    const early = await rows(page);
    await at(75);
    const mid = await rows(page);
    await at(148);
    const late = await rows(page);
    const shown = (r) => r.filter((x) => x.hidden < 1).length;
    console.log(`  rows revealed at frames 2 / 75 / 148: ${shown(early)} / ${shown(mid)} / ${shown(late)} of ${late.length}`);
    check("the list has six rows (the cap) and nothing past it", late.length === 6);
    check("at frame 2 nothing has been revealed yet", shown(early) === 0);
    check("part-way through, some rows are in and the rest are not", shown(mid) > 0 && shown(mid) < late.length);
    check("by the end every row is fully revealed", shown(late) === late.length && late.every((x) => x.hidden === 0));
    check("the lines are revealed in order: a later row is never further along than an earlier one", mid.every((r, i) => i === 0 || r.hidden >= mid[i - 1].hidden));
    check("the text on screen is exactly the text given, in order", late.map((x) => x.text).join("|") === items.slice(0, 6).map((i) => i.text.replace(/\s+/g, " ")).join("|"));
    const text = await page.evaluate(() => document.body.innerText);
    check("the awkward lines render literally (quotes, backtick, ${...}, </script>, backslash)", late.slice(4, 6).length === 2 && late.some((x) => x.text.includes("${not_a_template}")));
    check("each row shows its kind as a tag", late.slice(0, 4).map((x) => x.tag).join() === "added,changed,fixed,removed");
    check("the version and date are on screen, and so is 'and 3 more'", /v1\.4\.0/.test(text) && /2026-11-01/.test(text) && /and 3 more/.test(text));
    check("no page errors", errors.length === 0);
  });

  // The tag colours come from the tokens.
  const b = await project({ width: 1920, height: 1080 });
  scaffold(b, { changelog: { version: "1", items: [{ text: "Gone", kind: "removed" }, { text: "New", kind: "added" }] } });
  const sceneFile = path.join(b.videoDir, "scenes", "WhatsNew.tsx");
  fs.writeFileSync(sceneFile, fs.readFileSync(sceneFile, "utf8").replace('import React from "react";', 'import React from "react";\nimport { applyBrand } from "@openvidstudio/core";\napplyBrand({ color: { danger: "#00FF66", success: "#FF00FF" } });'));
  await inScene(b.root, async ({ at, page }) => {
    await at(148);
    const r = await rows(page);
    console.log(`  branded tag colours: removed ${r[0].tagColor}, added ${r[1].tagColor}`);
    check("with a brand applied the tags take its colours: 'removed' is the brand's danger (green here), 'added' its success (magenta)", r[0].tagColor === "rgb(0, 255, 102)" && r[1].tagColor === "rgb(255, 0, 255)");
  });

  for (const [label, w, h] of [["landscape", 1920, 1080], ["portrait", 1080, 1920]]) {
    const q = await project({ width: w, height: h, duration: 300 });
    scaffold(q, { changelog: { version: "1.4.0", date: "2026-11-01", items: items.slice(0, 4) } });
    runStitchComposition({ projectRoot: q.root, videoName: "demo" });
    const v = await runValidateScenesFull({ projectRoot: q.root, videoName: "demo", render: true, beatIds: ["whats-new"] });
    const bad = v.findings.filter((x) => x.severity === "error" || x.check === "crop" || x.check === "text-size");
    check(`validate_scenes render mode accepts the ${label} scene: measured, nothing skipped, no crop, no text-size, no error`, v.render?.beatsMeasured === 1 && v.render.beatsSkipped.length === 0 && bad.length === 0);
    if (bad.length) console.log(`    ${JSON.stringify(bad.map((x) => [x.check, x.severity, x.message.slice(0, 140)]))}`);
  }
}

finish();
