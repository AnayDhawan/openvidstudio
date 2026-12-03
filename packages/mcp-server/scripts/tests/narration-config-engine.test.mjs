#!/usr/bin/env node
// generate_narration and the project config (#234): narration.engine and narration.voice in
// openvidstudio.config.json are used when the inputs leave them out. An explicit input wins, the
// default stays edge-tts, and an edge-tts voice name is never handed to another engine.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { require, distDir, check, finish } from "./_harness.mjs";

const gn = require(path.join(distDir, "tools", "generateNarration.js"));
const { explicitNarrationConfig } = require(path.join(distDir, "config.js"));
const { registerTtsBackend, unregisterTtsBackend, runGenerateNarration, configVoiceFor } = gn;

/** A stub engine that records what it was asked for and writes no audio, so no ffmpeg is needed. */
function stub(id, seen) {
  return {
    id,
    defaultVoice: `${id}-default-voice`,
    synthesize(req) {
      seen.push({ engine: id, voice: req.voice });
      return { run: { status: 1, stderr: "stub: no audio" } };
    },
    wordTimings: () => ({ supported: false, note: "stub" }),
  };
}

function project(config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-narration-config-"));
  const videoDir = path.join(root, "src", "videos", "demo");
  fs.mkdirSync(videoDir, { recursive: true });
  fs.writeFileSync(path.join(videoDir, "beats.json"), JSON.stringify({ fps: 30, narration: "voice", beats: [{ id: "one", start: 0, duration: 90, vo: "Hello world" }] }));
  if (config) fs.writeFileSync(path.join(root, "openvidstudio.config.json"), JSON.stringify(config));
  return root;
}

const seen = [];
registerTtsBackend(stub("stub-cfg", seen));
registerTtsBackend(stub("stub-in", seen));

try {
  console.log("\n== the config picks the engine and voice when the inputs are left out ==");
  {
    seen.length = 0;
    const root = project({ narration: { engine: "stub-cfg", voice: "cfg-voice" } });
    const res = runGenerateNarration({ projectRoot: root, videoName: "demo" });
    check("the engine comes from narration.engine", res.engine === "stub-cfg");
    check("...and the result says so", res.engineSource === "config");
    check("narration.voice is used for the config's own engine", res.voice === "cfg-voice" && seen.every((s) => s.engine === "stub-cfg" && s.voice === "cfg-voice"));
  }

  console.log("\n== an explicit input wins ==");
  {
    seen.length = 0;
    const root = project({ narration: { engine: "stub-cfg", voice: "cfg-voice" } });
    const res = runGenerateNarration({ projectRoot: root, videoName: "demo", engine: "stub-in" });
    check("the engine input overrides narration.engine", res.engine === "stub-in" && res.engineSource === "input");
    check("the config voice does not follow onto another engine", res.voice === "stub-in-default-voice");

    seen.length = 0;
    const res2 = runGenerateNarration({ projectRoot: root, videoName: "demo", voice: "input-voice" });
    check("a voice input overrides narration.voice", res2.engine === "stub-cfg" && res2.voice === "input-voice" && seen.every((s) => s.voice === "input-voice"));
  }

  console.log("\n== reading the config ==");
  {
    check("a project with no config sets nothing", JSON.stringify(explicitNarrationConfig(project(null))) === "{}");
    check("only fields the file sets are returned", JSON.stringify(explicitNarrationConfig(project({ narration: { engine: "omnivoice" } }))) === '{"engine":"omnivoice"}');
    const broken = project(null);
    fs.writeFileSync(path.join(broken, "openvidstudio.config.json"), "{ not json");
    check("an unreadable config sets nothing", JSON.stringify(explicitNarrationConfig(broken)) === "{}");
  }

  console.log("\n== configVoiceFor ==");
  {
    check("an edge-tts voice applies to edge-tts", configVoiceFor("edge-tts", { engine: "edge-tts", voice: "en-GB-RyanNeural" }) === "en-GB-RyanNeural");
    check("a voice with no engine in the config applies to the edge-tts default", configVoiceFor("edge-tts", { voice: "en-GB-RyanNeural" }) === "en-GB-RyanNeural");
    check("init_project's edge-tts voice is not handed to omnivoice", configVoiceFor("omnivoice", { engine: "omnivoice", voice: "en-US-AndrewNeural" }) === undefined);
    check("an omnivoice model name is", configVoiceFor("omnivoice", { engine: "omnivoice", voice: "k2-fsa/OmniVoice" }) === "k2-fsa/OmniVoice");
    check("a config voice for another engine is ignored", configVoiceFor("say", { engine: "edge-tts", voice: "en-GB-RyanNeural" }) === undefined);
  }
} finally {
  unregisterTtsBackend("stub-cfg");
  unregisterTtsBackend("stub-in");
}

finish();
