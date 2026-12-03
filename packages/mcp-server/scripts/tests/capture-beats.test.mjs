#!/usr/bin/env node
// capture_beats (#238): one call captures every screenshot and recording beat of a beats.json, with each
// beat's own url and interactions, at the composition's aspect ratio, to the convention paths. A re-run
// fills only the gaps, one failure does not stop the rest, and the existing capture tools are unchanged.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { require, packageRoot, distDir, check, skip, finish } from "./_harness.mjs";

const { runCaptureBeats, viewportForComposition } = require(path.join(distDir, "tools", "captureBeats.js"));
const { createMcpServer } = require(path.join(distDir, "server.js"));
const capture = require(path.join(packageRoot, "..", "capture", "dist", "index.js"));

function project({ width = 1920, height = 1080, beats }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-capture-beats-"));
  fs.mkdirSync(path.join(root, "src", "videos", "demo"), { recursive: true });
  fs.writeFileSync(path.join(root, "openvidstudio.config.json"), JSON.stringify({ videoConfig: { fps: 30, width, height } }));
  fs.writeFileSync(path.join(root, "src", "videos", "demo", "beats.json"), JSON.stringify({ fps: 30, beats }));
  return root;
}

const fixtureBeats = [
  { id: "hook", start: 0, duration: 90, visual: { captureMethod: "screenshot", url: "https://example.com/", interactions: [{ type: "wait", ms: 200 }] } },
  { id: "flow", start: 90, duration: 120, visual: { captureMethod: "recording", url: "https://example.com/app", interactions: [{ type: "click", selector: "#go" }], speed: 1.5 } },
  { id: "cta", start: 210, duration: 90, visual: { captureMethod: "dom-demo" } },
  { id: "nourl", start: 300, duration: 60, visual: { captureMethod: "screenshot" } },
];

function stubs(failOn) {
  const calls = { screenshot: [], recording: [] };
  return {
    calls,
    deps: {
      screenshot: async (i) => {
        calls.screenshot.push(i);
        if (i.beatId === failOn) throw new Error("page did not load");
        fs.mkdirSync(path.join(i.projectRoot, "public", "images"), { recursive: true });
        fs.writeFileSync(path.join(i.projectRoot, "public", "images", `${i.beatId}.png`), "png");
      },
      recording: async (i) => {
        calls.recording.push(i);
        if (i.beatId === failOn) throw new Error("recording failed");
        fs.mkdirSync(path.join(i.projectRoot, "public", "video"), { recursive: true });
        fs.writeFileSync(path.join(i.projectRoot, "public", "video", `${i.beatId}.mp4`), "mp4");
      },
    },
  };
}

console.log("\n== the viewport follows the composition ==");
{
  check("16:9 keeps the capture width: 1440x810", JSON.stringify(viewportForComposition({ width: 1440, height: 900 }, { width: 1920, height: 1080 })) === '{"width":1440,"height":810}');
  check("9:16 keeps the capture height: 506x900", JSON.stringify(viewportForComposition({ width: 1440, height: 900 }, { width: 1080, height: 1920 })) === '{"width":506,"height":900}');
}

console.log("\n== one call captures every screenshot and recording beat ==");
{
  const root = project({ beats: fixtureBeats });
  const { calls, deps } = stubs();
  const res = await runCaptureBeats({ projectRoot: root, videoName: "demo" }, deps);
  check("the screenshot beat went to capture_screenshot with its own url and interactions", calls.screenshot.length === 1 && calls.screenshot[0].beatId === "hook" && calls.screenshot[0].url === "https://example.com/" && calls.screenshot[0].interactions.length === 1);
  check("the recording beat went to capture_screen_recording with its url, interactions and speed", calls.recording.length === 1 && calls.recording[0].url === "https://example.com/app" && calls.recording[0].interactions[0].selector === "#go" && calls.recording[0].speed === 1.5);
  check("both were captured at 1440x810, the 16:9 viewport", [...calls.screenshot, ...calls.recording].every((c) => c.viewport.width === 1440 && c.viewport.height === 810) && res.viewport.height === 810);
  check("a dom-demo beat is not captured", !res.beats.some((b) => b.beatId === "cta"));
  check("a screenshot beat with no url is skipped and says why", res.beats.find((b) => b.beatId === "nourl")?.status === "skipped" && /no visual\.url/.test(res.beats.find((b) => b.beatId === "nourl").reason));
  check("the result counts 2 captured and 1 skipped, with the convention paths", res.captured === 2 && res.skipped === 1 && res.failed === 0 && res.beats.find((b) => b.beatId === "hook").path === "public/images/hook.png" && res.beats.find((b) => b.beatId === "flow").path === "public/video/flow.mp4");

  const again = stubs();
  const rerun = await runCaptureBeats({ projectRoot: root, videoName: "demo" }, again.deps);
  check("a re-run skips what already exists", again.calls.screenshot.length === 0 && again.calls.recording.length === 0 && rerun.captured === 0 && rerun.beats.filter((b) => /already captured/.test(b.reason ?? "")).length === 2);
  const forced = stubs();
  await runCaptureBeats({ projectRoot: root, videoName: "demo", overwrite: true, beatIds: ["hook"] }, forced.deps);
  check("overwrite with beatIds captures just that beat again", forced.calls.screenshot.length === 1 && forced.calls.recording.length === 0);
}

console.log("\n== failures and bad input ==");
{
  const root = project({ beats: fixtureBeats });
  const { deps } = stubs("hook");
  const res = await runCaptureBeats({ projectRoot: root, videoName: "demo" }, deps);
  check("one beat failing does not stop the next, and says why", res.failed === 1 && res.captured === 1 && /page did not load/.test(res.beats.find((b) => b.beatId === "hook").reason));
  let err = "";
  try {
    await runCaptureBeats({ projectRoot: root, videoName: "demo", beatIds: ["nope"] }, deps);
  } catch (e) {
    err = String(e.message);
  }
  check("an unknown beat id is refused by name", /"nope"/.test(err));
  const portrait = project({ width: 1080, height: 1920, beats: [fixtureBeats[0]] });
  const p = stubs();
  await runCaptureBeats({ projectRoot: portrait, videoName: "demo" }, p.deps);
  check("a portrait video captures at the phone-shaped 506x900", p.calls.screenshot[0].viewport.width === 506 && p.calls.screenshot[0].viewport.height === 900);
  const own = project({ beats: [{ ...fixtureBeats[0], visual: { ...fixtureBeats[0].visual, viewport: { width: 1280, height: 720 } } }] });
  const o = stubs();
  await runCaptureBeats({ projectRoot: own, videoName: "demo" }, o.deps);
  check("a beat's own visual.viewport wins", o.calls.screenshot[0].viewport.width === 1280);
}

console.log("\n== registered, and the existing tools are unchanged ==");
{
  const tools = createMcpServer()._registeredTools;
  check("capture_beats is registered", Boolean(tools.capture_beats));
  check("capture_screenshot and capture_screen_recording are still registered", Boolean(tools.capture_screenshot) && Boolean(tools.capture_screen_recording));
}

console.log("\n== a real capture of a local page ==");
let browserAvailable = true;
try {
  await (await capture.launchChromium()).close();
} catch {
  browserAvailable = false;
}
if (!browserAvailable) {
  skip("real capture", "Chromium is not available in this environment");
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-capture-beats-page-"));
  const page = path.join(dir, "index.html");
  fs.writeFileSync(page, "<!doctype html><title>t</title><body style='margin:0;background:#1e50dc'><h1 style='color:#fff'>Hello</h1></body>");
  const root = project({ beats: [{ id: "real", start: 0, duration: 60, visual: { captureMethod: "screenshot", url: pathToFileURL(page).href, interactions: [] } }] });
  const res = await runCaptureBeats({ projectRoot: root, videoName: "demo", deviceScaleFactor: 1 });
  const png = path.join(root, "public", "images", "real.png");
  const sharp = require(path.join(packageRoot, "node_modules", "sharp"));
  const meta = fs.existsSync(png) ? await sharp(png).metadata() : null;
  check("the real screenshot was written to public/images/real.png", res.captured === 1 && meta !== null);
  check("...at the composition's 16:9 aspect (1440x810)", meta?.width === 1440 && meta?.height === 810);
}

finish();
