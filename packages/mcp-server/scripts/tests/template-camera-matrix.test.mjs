#!/usr/bin/env node
// template-camera-matrix (#207): every scene template, rendered at the start, the middle and the
// end of its camera move, in a 16:9 and a 9:16 project. At each of those frames the render checks
// measure the real DOM: no text may be cut off at the frame edge (crop) and none may render below
// the readable minimum (text-size, camera scale included). The result is printed as a table of
// template by camera position, and every cell must pass.
//
// The camera move is read from the scaffolded scene itself (the frames of its camera keyframes),
// so a template that changes its move is tested on the new one. A template with no camera (cta) is
// measured at the start, middle and end of its beat instead, and the table says so.
//
// Needs Chromium; the two clip rows also need ffmpeg (the clip is generated, and the render checks
// serve its frames through the ffmpeg frame proxy). CI runs it in the camera-matrix job.

import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { spawnSync } from "node:child_process";
import { require, packageRoot, distDir, monorepoTemplateDir, check, skip, finish } from "./_harness.mjs";

const { runInitProject } = require(path.join(distDir, "tools", "initProject.js"));
const { runScaffoldScene } = require(path.join(distDir, "tools", "scaffoldScene.js"));
const { runStitchComposition } = require(path.join(distDir, "tools", "stitchComposition.js"));
const { runRenderChecks, readTypeMinimums } = require(path.join(distDir, "tools", "validateScenesRender.js"));
const { resolveCompositionId } = require(path.join(distDir, "tools", "renderStills.js"));
const bridge = require(path.join(distDir, "remotionBridge.js"));
const capture = require(path.join(packageRoot, "..", "capture", "dist", "index.js"));
const sharp = require(path.join(packageRoot, "node_modules", "sharp"));
const templateNodeModules = path.join(monorepoTemplateDir, "node_modules");

// One beat per template, plus the starter scene. Same set as scaffold-vertical.
const BEATS = [
  { id: "cap-shot", kind: "real-screenshot", template: "browser-capture" },
  { id: "rec-clip", kind: "real-recording", template: "recording", clip: true },
  { id: "gen-clip", kind: "higgsfield-clip", template: "recording", clip: true },
  { id: "cast-run", kind: "terminal-cast", template: "terminal-cast" },
  { id: "old-asset", kind: "existing-asset", template: "existing-asset" },
  { id: "term-demo", kind: "dom-demo", template: "terminal" },
  { id: "split-demo", kind: "dom-demo", template: "split-panel" },
  { id: "list-demo", kind: "dom-demo", template: "checklist" },
  { id: "stat-demo", kind: "dom-demo", template: "stat" },
  { id: "code-demo", kind: "dom-demo", template: "code" },
  { id: "diff-demo", kind: "dom-demo", template: "code-diff" },
  { id: "compare-demo", kind: "dom-demo", template: "comparison" },
  { id: "ba-demo", kind: "dom-demo", template: "before-after" },
  { id: "cta-demo", kind: "dom-demo", template: "cta" },
  { id: "log-demo", kind: "dom-demo", template: "changelog-list" },
  { id: "title-demo", kind: "dom-demo", template: "title" },
  { id: "start-demo", kind: "dom-demo", mode: "starter" },
];
const DURATION = 90;
const POSITIONS = ["start", "middle", "end"];
const ASPECTS = [
  { label: "16:9", width: 1920, height: 1080 },
  { label: "9:16", width: 1080, height: 1920 },
];

/**
 * The camera move of a scene, read from its camera keyframes: the first and last keyframe frame,
 * relative to the beat. Null when the scene has no camera prop.
 */
function cameraMove(source) {
  const block = /camera=\{\[([\s\S]*?)\]\}/.exec(source);
  if (!block) return null;
  const frames = [...block[1].matchAll(/\{\s*frame:\s*(\d+)/g)].map((m) => Number(m[1]));
  if (frames.length < 2) return null;
  return { from: Math.min(...frames), to: Math.max(...frames) };
}

/** Start, middle and end of the move (or of the beat), as frames relative to the beat, inside it. */
function movePositions(move, duration) {
  const last = duration - 1;
  const from = Math.min(last, move ? move.from : 0);
  const to = Math.min(last, move ? move.to : last);
  return { start: from, middle: Math.round((from + to) / 2), end: to };
}

console.log("\n== the camera move is read from the scene ==");
{
  const move = cameraMove(`camera={[\n { frame: 0, x: 960, y: 540, scale: 1.04 },\n { frame: 50, scale: 1.1 },\n { frame: 90, scale: 1.15 },\n ]}`);
  check("three keyframes at 0, 50, 90 give a move from 0 to 90", move?.from === 0 && move?.to === 90);
  check("a scene with no camera has no move", cameraMove("<CinematicScene>{children}</CinematicScene>") === null);
  const p = movePositions({ from: 0, to: 90 }, 90);
  check("a move to frame 90 in a 90 frame beat ends on its last frame, 89", p.start === 0 && p.middle === 45 && p.end === 89);
  const none = movePositions(null, 90);
  check("with no move, the beat's own start, middle and end are used", none.start === 0 && none.middle === 45 && none.end === 89);
}

const ffmpegOk = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" }).status === 0;
let browserOk = true;
try {
  await (await capture.launchChromium()).close();
} catch {
  browserOk = false;
}

async function buildProject({ width, height }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `ovs-camera-matrix-${width}x${height}-`));
  runInitProject({ name: "demo", projectRoot: root, videoConfig: { fps: 30, width, height } });
  fs.symlinkSync(templateNodeModules, path.join(root, "node_modules"), "junction");

  const png = async (rel, w, h, rgb) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await sharp({ create: { width: w, height: h, channels: 3, background: rgb } }).png().toFile(file);
  };
  await png("public/images/cap-shot.png", 1440, 900, { r: 40, g: 60, b: 90 });
  await png("public/images/old-asset.png", 1280, 720, { r: 90, g: 60, b: 40 });
  await png("public/images/ba-demo-before.png", 1440, 900, { r: 150, g: 50, b: 50 });
  await png("public/images/ba-demo-after.png", 1440, 900, { r: 50, g: 150, b: 80 });
  fs.mkdirSync(path.join(root, "public", "video"), { recursive: true });
  for (const b of BEATS.filter((x) => x.clip)) {
    const file = path.join(root, "public", "video", `${b.id}.mp4`);
    if (ffmpegOk) {
      spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=3:size=1440x900:rate=30", "-pix_fmt", "yuv420p", file]);
    } else {
      fs.writeFileSync(file, "not a real video");
    }
  }
  fs.mkdirSync(path.join(root, "public", "terminal"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "public", "terminal", "cast-run.json"),
    JSON.stringify({ command: "npm test", cols: 80, rows: 24, durationMs: 1200, events: [[0, "o", "$ npm test\r\n"], [600, "o", "all 12 tests passed\r\n"]] }),
  );

  const videoDir = path.join(root, "src", "videos", "demo");
  const beats = BEATS.map((b, i) => ({
    id: b.id,
    start: i * DURATION,
    duration: DURATION,
    vo: `Narration for ${b.id.replace(/-/g, " ")}.`,
    visual: {
      captureMethod: { "real-screenshot": "screenshot", "real-recording": "recording", "higgsfield-clip": "higgsfield", "terminal-cast": "terminal", "existing-asset": "existing-asset", "dom-demo": "dom-demo" }[b.kind],
      description: `The ${b.id} beat`,
      url: "localhost:3000",
      ...(b.kind === "existing-asset" ? { assetPath: "public/images/old-asset.png", attribution: "from the project's own README" } : {}),
    },
  }));
  fs.writeFileSync(path.join(videoDir, "beats.json"), JSON.stringify({ fps: 30, narration: "none", beats }, null, 2));

  const sources = {};
  for (const b of BEATS) {
    const r = runScaffoldScene({ projectRoot: root, videoName: "demo", beatId: b.id, kind: b.kind, template: b.template, mode: b.mode, overwrite: true });
    sources[b.id] = fs.readFileSync(r.path, "utf8");
  }
  runStitchComposition({ projectRoot: root, videoName: "demo" });
  return { root, videoDir, beats, sources };
}

if (!browserOk) {
  skip("template by camera matrix", "Chromium is not available in this environment");
} else if (!fs.existsSync(templateNodeModules)) {
  skip("template by camera matrix", "no resolvable node_modules to scaffold a renderable project from");
} else {
  // results[beatId][aspect][position] = "ok" | "crop" | "small" | "crop+small" | "skipped"
  const results = {};
  const moves = {};
  const rows = BEATS.filter((b) => ffmpegOk || !b.clip);
  const projects = {};
  const rowName = (b) => (b.mode ?? b.template) + (b.kind === "higgsfield-clip" ? " (higgsfield)" : "");
  if (!ffmpegOk) skip("the two clip rows (recording, higgsfield)", "ffmpeg is not on PATH");

  for (const aspect of ASPECTS) {
    const project = await buildProject(aspect);
    const compositionId = resolveCompositionId(project.root, "demo");
    const minimums = readTypeMinimums(project.videoDir);
    const bundleDir = await bridge.bundleProject(project.root);
    projects[aspect.label] = { ...project, compositionId, minimums };
    const positions = {};
    for (const b of rows) {
      const move = cameraMove(project.sources[b.id]);
      moves[b.id] ??= move;
      positions[b.id] = movePositions(move, DURATION);
    }
    for (const position of POSITIONS) {
      const beats = project.beats
        .filter((pb) => rows.some((r) => r.id === pb.id))
        .map((pb) => ({ id: pb.id, start: pb.start, duration: pb.duration, sampleFrames: [pb.start + positions[pb.id][position]] }));
      const res = await runRenderChecks({ projectRoot: project.root, videoName: "demo", compositionId, beats, fps: 30, minimums, bundleDir });
      for (const b of rows) {
        const f = res.findings.filter((x) => x.beatId === b.id);
        const skipped = res.beatsSkipped.find((x) => x.beatId === b.id);
        const crop = f.some((x) => x.check === "crop");
        const small = f.some((x) => x.check === "text-size");
        const cell = skipped ? "skipped" : crop && small ? "crop+small" : crop ? "crop" : small ? "small" : "ok";
        ((results[b.id] ??= {})[aspect.label] ??= {})[position] = cell;
        if (cell !== "ok") {
          for (const x of f.filter((y) => y.check === "crop" || y.check === "text-size")) console.log(`    ${b.id} ${aspect.label} ${position}: ${x.message.slice(0, 220)}`);
          if (skipped) console.log(`    ${b.id} ${aspect.label} ${position}: skipped: ${skipped.reason.slice(0, 220)}`);
        }
      }
    }
  }

  const header = ["template", "camera move", ...ASPECTS.flatMap((a) => POSITIONS.map((p) => `${a.label} ${p}`))];
  const lines = rows.map((b) => {
    const m = moves[b.id];
    return [
      rowName(b),
      m ? `frames ${m.from}-${m.to}` : "none (beat start/middle/end)",
      ...ASPECTS.flatMap((a) => POSITIONS.map((p) => results[b.id][a.label][p])),
    ];
  });
  const widths = header.map((h, i) => Math.max(h.length, ...lines.map((l) => String(l[i]).length)));
  const fmt = (cells) => "| " + cells.map((c, i) => String(c).padEnd(widths[i])).join(" | ") + " |";
  console.log("\n" + fmt(header));
  console.log("| " + widths.map((w) => "-".repeat(w)).join(" | ") + " |");
  for (const l of lines) console.log(fmt(l));
  console.log("");

  console.log("== every cell passes ==");
  for (const b of rows) {
    for (const a of ASPECTS) {
      const cells = POSITIONS.map((p) => results[b.id][a.label][p]);
      check(`${b.id} (${rowName(b)}) ${a.label}: no crop and no small text at the camera's start, middle and end`, cells.every((c) => c === "ok"));
    }
  }
  check("every template with a camera had its move read from the scene", rows.filter((b) => b.template !== "cta").every((b) => moves[b.id] !== null));

  // Controls: the same measurement has to fail when a scene really is wrong, or the table above
  // proves nothing. Each edits one scene in the 16:9 project and measures one frame again.
  console.log("\n== controls: a broken scene fails the same measurement ==");
  {
    const project = projects["16:9"];
    const measure = async (beatId, relFrame) => {
      const pb = project.beats.find((x) => x.id === beatId);
      const res = await runRenderChecks({
        projectRoot: project.root,
        videoName: "demo",
        compositionId: project.compositionId,
        beats: [{ id: pb.id, start: pb.start, duration: pb.duration, sampleFrames: [pb.start + relFrame] }],
        fps: 30,
        minimums: project.minimums,
      });
      return res.findings.filter((f) => f.beatId === beatId).map((f) => f.check);
    };
    const sceneFile = (name) => path.join(project.videoDir, "scenes", `${name}.tsx`);

    const split = sceneFile("SplitDemo");
    const splitKeep = fs.readFileSync(split, "utf8");
    fs.writeFileSync(split, splitKeep.replace("fontSize: 26,", "fontSize: 18,"), "utf8");
    check("split-panel with its body text at 18px is reported as small text at the camera's start", (await measure("split-demo", 0)).includes("text-size"));
    fs.writeFileSync(split, splitKeep, "utf8");

    // A push far past what the safe box allows: the split panel's two columns leave the frame.
    const overPushed = splitKeep.replace(/(\{\s*frame:\s*90,[^}]*?scale:\s*)[\d.]+/, (_, head) => `${head}2.6`);
    check("the control really changed the split scene's end scale", overPushed !== splitKeep);
    fs.writeFileSync(split, overPushed, "utf8");
    const pushed = await measure("split-demo", 89);
    if (!pushed.includes("crop")) console.log(`    the over-pushed control reported: ${JSON.stringify(pushed)}`);
    check("split-panel with its camera pushed to 2.6 is reported as cropped at the end of the move", pushed.includes("crop"));
    fs.writeFileSync(split, splitKeep, "utf8");
  }
}

finish();
