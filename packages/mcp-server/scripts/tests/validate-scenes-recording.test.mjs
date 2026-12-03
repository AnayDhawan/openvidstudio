#!/usr/bin/env node
// validate_scenes render mode (#237): a beat that plays a screen recording through OffthreadVideo used to be
// reported as render-skipped, because the inspection page had no frame server and the scene never finished
// mounting. A frame proxy (remotionBridge.startFrameProxy) now answers OffthreadVideo's frame requests with
// ffmpeg, so the beat is measured like any other. The clip is generated here (ffmpeg testsrc, 3 s).

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { require, packageRoot, distDir, monorepoTemplateDir, check, skip, finish } from "./_harness.mjs";

const { runInitProject } = require(path.join(distDir, "tools", "initProject.js"));
const { runScaffoldScene } = require(path.join(distDir, "tools", "scaffoldScene.js"));
const { runStitchComposition } = require(path.join(distDir, "tools", "stitchComposition.js"));
const { runValidateScenesFull } = require(path.join(distDir, "tools", "validateScenes.js"));
const bridge = require(path.join(distDir, "remotionBridge.js"));
const capture = require(path.join(packageRoot, "..", "capture", "dist", "index.js"));
const templateNodeModules = path.join(monorepoTemplateDir, "node_modules");

console.log("\n== the frame proxy ==");
{
  check("remotionBridge exports startFrameProxy", typeof bridge.startFrameProxy === "function");
  const src = fs.readFileSync(path.join(distDir, "tools", "validateScenesRender.js"), "utf8");
  check("the render checks start a frame proxy and pass its port to the inspection page", /startFrameProxy\)?\(bundleDir\)/.test(src) && /proxyPort: frameProxy\.port/.test(src));
}

const ffmpeg = spawnSync("ffmpeg", ["-version"], { encoding: "utf8" });
let browserAvailable = true;
try {
  await (await capture.launchChromium()).close();
} catch {
  browserAvailable = false;
}

if (ffmpeg.status !== 0) {
  skip("recording beat", "ffmpeg is not on PATH");
} else if (!fs.existsSync(templateNodeModules)) {
  skip("recording beat", "no resolvable node_modules to scaffold a renderable project from");
} else if (!browserAvailable) {
  skip("recording beat", "Chromium is not available in this environment");
} else {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-recording-beat-"));
  runInitProject({ name: "demo", projectRoot: root, videoConfig: { fps: 30, width: 1920, height: 1080 } });
  fs.symlinkSync(templateNodeModules, path.join(root, "node_modules"), "junction");
  fs.mkdirSync(path.join(root, "public", "video"), { recursive: true });
  const clip = path.join(root, "public", "video", "rec.mp4");
  const made = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=3:size=1440x810:rate=30", "-pix_fmt", "yuv420p", clip], { encoding: "utf8" });
  check("a 3 second test clip was generated", made.status === 0 && fs.existsSync(clip));
  fs.writeFileSync(
    path.join(root, "src", "videos", "demo", "beats.json"),
    JSON.stringify({ fps: 30, narration: "none", beats: [{ id: "rec", start: 0, duration: 90, vo: "The real app, recorded.", visual: { captureMethod: "recording", url: "https://example.com", interactions: [] } }] }),
  );
  const scene = runScaffoldScene({ projectRoot: root, videoName: "demo", beatId: "rec", kind: "real-recording" });
  check("the recording beat's scene plays the clip through OffthreadVideo", /OffthreadVideo/.test(fs.readFileSync(scene.path, "utf8")));
  runStitchComposition({ projectRoot: root, videoName: "demo" });

  {
    // The last frame of a beat as long as its clip asks for a time just past the clip's last frame
    // (2.967 s against 2.9667 s here). The proxy holds the last frame there, as Remotion does.
    const proxy = await bridge.startFrameProxy(path.join(root, "public"));
    try {
      const at = async (t) => {
        const r = await fetch(`http://127.0.0.1:${proxy.port}/proxy?src=${encodeURIComponent("http://localhost/video/rec.mp4")}&time=${t}`);
        return { status: r.status, type: r.headers.get("content-type") };
      };
      const mid = await at(1.5);
      const end = await at(2.967);
      const past = await at(9);
      check("the frame proxy serves a PNG mid clip", mid.status === 200 && mid.type === "image/png");
      check("...and at the beat's last frame, just past the clip's last frame", end.status === 200 && end.type === "image/png");
      check("...and well past the end, holding the last frame", past.status === 200);
      const none = await fetch(`http://127.0.0.1:${proxy.port}/proxy?src=${encodeURIComponent("http://localhost/video/nope.mp4")}&time=0`);
      check("a clip that is not there is a 500 with a JSON error", none.status === 500 && /No clip at/.test((await none.json()).error));
    } finally {
      await proxy.close();
    }
  }

  const v = await runValidateScenesFull({ projectRoot: root, videoName: "demo", render: true, beatIds: ["rec"] });
  const skippedFinding = v.findings.find((f) => f.check === "render-skipped");
  if (skippedFinding) console.log(`    still skipped: ${skippedFinding.message.slice(0, 200)}`);
  check("validate_scenes render mode measured the recording beat", v.render?.beatsMeasured === 1);
  check("...and skipped nothing", v.render?.beatsSkipped.length === 0 && !skippedFinding);
  check("...with no error finding", v.findings.filter((f) => f.severity === "error").length === 0);

  // A missing clip holds the render open until the timeout. That must stay a render-skipped
  // finding naming the file, not end the whole call as a bridge mismatch (#235 made protocol
  // errors fatal, and the render-ready timeout is raised as one).
  fs.rmSync(clip);
  let thrown = null;
  let gone = null;
  try {
    gone = await runValidateScenesFull({ projectRoot: root, videoName: "demo", render: true, beatIds: ["rec"] });
  } catch (err) {
    thrown = err;
  }
  if (thrown) console.log(`    threw: ${String(thrown.message).slice(0, 200)}`);
  const goneSkip = gone?.findings.find((f) => f.check === "render-skipped");
  check("with the clip deleted, validate_scenes does not throw", thrown === null);
  check("...it reports the beat as render-skipped", Boolean(goneSkip) && gone.render?.beatsMeasured === 0);
  check("...naming the missing file", /public\/video\/rec\.mp4/.test(goneSkip?.message ?? "") && /missing/.test(goneSkip?.message ?? ""));
}

finish();
