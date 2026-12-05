#!/usr/bin/env node
// out-path: an absolute outPath inside the project is used as given (#260). Every tool checked an outPath with
// sanitizeRelativeOutPath and then joined it onto the project root, so an absolute one became <root>/<root>/... and
// the write failed (export_rendition and contact_sheet showed it first). The check now hands back the path relative to
// the root and every caller uses what it hands back.

import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { execFileSync } from "node:child_process";
import { require, distDir, packageRoot, check, skip, finish } from "./_harness.mjs";

const { sanitizeRelativeOutPath } = require(path.join(distDir, "util.js"));

console.log("\n== sanitizeRelativeOutPath ==");
{
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-outpath-"));
  const abs = path.join(root, "output", "loops", "a.gif");
  check("an absolute path inside the root comes back relative to it", sanitizeRelativeOutPath(root, abs, "outPath") === path.join("output", "loops", "a.gif"));
  check("joining that onto the root gives the path the caller named", path.join(root, sanitizeRelativeOutPath(root, abs, "outPath")) === abs);
  check("a relative path comes back unchanged", sanitizeRelativeOutPath(root, "output/a.gif", "outPath") === "output/a.gif");
  check("the root itself comes back as \".\"", sanitizeRelativeOutPath(root, root, "outDir") === ".");
  let threw = false;
  try {
    sanitizeRelativeOutPath(root, path.join(path.dirname(root), "elsewhere.gif"), "outPath");
  } catch {
    threw = true;
  }
  check("an absolute path outside the root is still refused", threw);
  fs.rmSync(root, { recursive: true, force: true });
}

console.log("\n== no caller throws the checked path away ==");
{
  const srcDir = path.join(packageRoot, "src");
  const files = [...fs.readdirSync(path.join(srcDir, "tools")).map((f) => path.join(srcDir, "tools", f)), ...fs.readdirSync(srcDir).map((f) => path.join(srcDir, f))].filter((f) => f.endsWith(".ts"));
  const discarded = [];
  for (const f of files) {
    fs.readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
      if (/^\s*(if \([^)]*\)\s*)?sanitizeRelativeOutPath\(/.test(line)) discarded.push(`${path.basename(f)}:${i + 1}`);
    });
  }
  check(`every sanitizeRelativeOutPath call uses its result${discarded.length ? ` (discarded at ${discarded.join(", ")})` : ""}`, discarded.length === 0);
  const sheet = fs.readFileSync(path.join(srcDir, "tools", "contactSheet.ts"), "utf8");
  check("contact_sheet checks its outPath like the other tools", /sanitizeRelativeOutPath\(projectRoot, input\.outPath/.test(sheet));
}

console.log("\n== export_rendition writes a GIF to an absolute outPath ==");
{
  let ffmpeg = true;
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
  } catch {
    ffmpeg = false;
  }
  if (!ffmpeg) {
    skip("export_rendition with an absolute outPath", "ffmpeg not available in this environment");
  } else {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-outpath-gif-"));
    fs.mkdirSync(path.join(root, "src", "videos", "v"), { recursive: true });
    fs.mkdirSync(path.join(root, "output"), { recursive: true });
    fs.writeFileSync(path.join(root, "src", "videos", "v", "beats.json"), JSON.stringify({ fps: 30, beats: [{ id: "a", start: 0, duration: 30 }, { id: "b", start: 30, duration: 30 }] }));
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=30:duration=2", "-pix_fmt", "yuv420p", path.join(root, "output", "v.mp4"), "-y"]);
    const { runExportRendition } = require(path.join(distDir, "tools", "exportRendition.js"));
    const target = path.join(root, "output", "readme", "v.gif");
    let result;
    let error = "";
    try {
      result = await runExportRendition({ projectRoot: root, videoName: "v", format: "gif", width: 160, fps: 5, outPath: target });
    } catch (e) {
      error = String(e?.message ?? e).slice(0, 300);
    }
    check(`the call succeeds${error ? `: ${error}` : ""}`, !error);
    check("the GIF is at the absolute path that was passed", fs.existsSync(target) && fs.statSync(target).size > 0);
    check("nothing was written under a doubled root", !fs.existsSync(path.join(root, root.replace(/^[A-Za-z]:/, ""))));
    check("the result lists the file relative to the project", result?.files?.[0] === path.join("output", "readme", "v.gif"));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

finish();
