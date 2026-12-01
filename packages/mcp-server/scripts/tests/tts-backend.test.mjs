#!/usr/bin/env node
// tts-backend: each narration engine sits behind one small interface and a lookup table (#196), so a second
// backend is a drop-in. A stub backend here runs through the same retry loop and the whole generate_narration
// pipeline as the built-in engines, with no change to edge-tts.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { require, distDir, check, skip, finish } from "./_harness.mjs";

const gn = require(path.join(distDir, "tools", "generateNarration.js"));
const { registerTtsBackend, unregisterTtsBackend, getTtsBackend, listTtsBackends, synthesizeLine, runGenerateNarration, BUILT_IN_ENGINES } = gn;

console.log("\n== the built-in engines are four backends in one table ==");
{
  check("the table holds edge-tts, omnivoice, say and espeak", ["edge-tts", "omnivoice", "say", "espeak"].every((id) => listTtsBackends().includes(id)));
  check("BUILT_IN_ENGINES names the same four", [...BUILT_IN_ENGINES].sort().join() === "edge-tts,espeak,omnivoice,say");
  check("their default voices are the ones generate_narration always used", getTtsBackend("edge-tts").defaultVoice === "en-US-AndrewNeural" && getTtsBackend("say").defaultVoice === "Alex" && getTtsBackend("espeak").defaultVoice === "en-us" && getTtsBackend("omnivoice").defaultVoice === "k2-fsa/OmniVoice");
  check("only edge-tts is asked for word timings, and the other three say why not", getTtsBackend("edge-tts").wordTimings().supported !== undefined && ["say", "espeak", "omnivoice"].every((id) => { const w = getTtsBackend(id).wordTimings(); return w.supported === false && new RegExp(`^${id} gives no word boundaries`).test(w.note); }));
  check("every backend has the same small shape (id, defaultVoice, synthesize, wordTimings)", listTtsBackends().every((id) => { const b = getTtsBackend(id); return b.id === id && typeof b.defaultVoice === "string" && typeof b.synthesize === "function" && typeof b.wordTimings === "function"; }));
  let msg = "";
  try {
    getTtsBackend("festival");
  } catch (err) {
    msg = String(err.message);
  }
  check("an unknown engine is an error that lists the known ones", /Unknown narration engine "festival"/.test(msg) && /edge-tts/.test(msg) && /omnivoice/.test(msg));
  check("a built-in engine cannot be unregistered", unregisterTtsBackend("edge-tts") === false && listTtsBackends().includes("edge-tts"));
  // The exports other files and tests import are all still there.
  check("the exports other files import are unchanged", ["omnivoiceCommands", "omnivoiceArgs", "omnivoiceWavPath", "claimOmnivoiceWav", "probeEdgeTts"].every((n) => typeof gn[n] === "function"));
}

/** A stub engine: writes a file that says what it was asked for, and counts its calls. */
function stub(overrides = {}) {
  const calls = [];
  const backend = {
    id: "stub",
    defaultVoice: "stub-voice",
    calls,
    synthesize(req) {
      calls.push(req);
      fs.writeFileSync(req.out, `audio for ${req.text}`);
      return { run: { status: 0, stderr: "" } };
    },
    wordTimings: () => ({ supported: false, note: "stub gives no word boundaries" }),
    ...overrides,
  };
  return backend;
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-tts-"));
const probeOk = () => 1.0;

console.log("\n== a stub backend through the shared retry loop (no ffmpeg needed) ==");
{
  const b = stub();
  const out = path.join(tmp, "ok.raw");
  const r = synthesizeLine(b, { text: "Hello there", voice: "v1", language: "fr", out }, { probe: probeOk });
  check("a backend that writes a file is accepted on the first try", r.ok === true && b.calls.length === 1);
  check("it receives the text, the voice, the language and the output path", b.calls[0].text === "Hello there" && b.calls[0].voice === "v1" && b.calls[0].language === "fr" && b.calls[0].out === out);

  let n = 0;
  const flaky = stub({
    synthesize(req) {
      n++;
      if (n < 3) return { run: { status: 1, stderr: `try ${n} failed\nrefused` } };
      fs.writeFileSync(req.out, "x");
      return { run: { status: 0, stderr: "" } };
    },
  });
  check("it is retried up to three times, as every engine always was", synthesizeLine(flaky, { text: "t", voice: "v", out: path.join(tmp, "f.raw") }, { probe: probeOk }).ok === true && n === 3);

  const dead = stub({ synthesize: () => ({ run: { status: 1, stderr: "line one\nthe service said no" } }), failureHint: (e) => ` Check the stub (${e.length}).` });
  const failed = synthesizeLine(dead, { text: "t", voice: "v", out: path.join(tmp, "d.raw") }, { probe: probeOk });
  check("a backend that never produces audio fails after three attempts with its last error line", failed.ok === false && /no usable audio after 3 attempts \(the service said no\)/.test(failed.error));
  check("...and its own failure hint is appended", /Check the stub/.test(failed.error));

  const tooShort = synthesizeLine(stub(), { text: "t", voice: "v", out: path.join(tmp, "s.raw") }, { probe: () => 0.1 });
  check("audio that does not decode to more than 0.3s is rejected, whichever backend wrote it", tooShort.ok === false);

  const withWords = stub({
    synthesize(req) {
      fs.writeFileSync(req.out, "x");
      return { run: { status: 0 }, words: [{ word: "hi", startMs: 0, endMs: 200 }] };
    },
  });
  const w = synthesizeLine(withWords, { text: "hi", voice: "v", out: path.join(tmp, "w.raw") }, { probe: probeOk });
  check("a backend that knows word boundaries hands them back", w.ok && w.words?.length === 1 && w.words[0].word === "hi");

  const spawnErr = stub({ synthesize: () => ({ run: { error: new Error("spawn stub ENOENT") } }) });
  const e = synthesizeLine(spawnErr, { text: "t", voice: "v", out: path.join(tmp, "e.raw") }, { probe: probeOk });
  check("a backend whose process cannot start reports that error", !e.ok && /spawn stub ENOENT/.test(e.error));
}

console.log("\n== a stub backend through the whole of generate_narration ==");
{
  const ff = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
  if (!ff) {
    skip("generate_narration with a stub backend", "ffmpeg/ffprobe not available in this environment");
  } else {
    /** A valid 16-bit mono WAV of a sine, so ffprobe and ffmpeg treat it as real audio. */
    const wav = (seconds) => {
      const rate = 22050;
      const n = Math.round(seconds * rate);
      const buf = Buffer.alloc(44 + n * 2);
      buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVEfmt ", 8);
      buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
      buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
      for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 330) * 8000), 44 + i * 2);
      return buf;
    };
    const seen = [];
    const real = stub({
      id: "stub-real",
      defaultVoice: "stub-default-voice",
      synthesize(req) {
        seen.push({ language: req.language, voice: req.voice, text: req.text });
        // Writes a .wav body to the .raw path: ffprobe and ffmpeg detect the format from the content.
        fs.writeFileSync(req.out, wav(1.5));
        if (req.wordsOut) fs.writeFileSync(req.wordsOut, "ignored");
        return { run: { status: 0, stderr: "" }, words: [{ word: "Hello", startMs: 0, endMs: 600 }, { word: "world", startMs: 700, endMs: 1400 }] };
      },
      wordTimings: () => ({ supported: true }),
    });
    registerTtsBackend(real);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-tts-run-"));
    const videoDir = path.join(root, "src", "videos", "demo");
    fs.mkdirSync(videoDir, { recursive: true });
    fs.writeFileSync(path.join(videoDir, "beats.json"), JSON.stringify({ fps: 30, narration: "voice", beats: [
      { id: "one", start: 0, duration: 90, vo: "Hello world", voTranslations: { hi: "नमस्ते दुनिया" } },
      { id: "two", start: 90, duration: 90, vo: "Second line", voTranslations: { hi: "दूसरी पंक्ति" } },
    ] }));
    try {
      check("a registered backend is listed and can be removed again", listTtsBackends().includes("stub-real"));
      const res = runGenerateNarration({ projectRoot: root, videoName: "demo", engine: "stub-real", languages: ["en", "hi"] });
      check("generate_narration runs it as the engine and reports its id", res.engine === "stub-real");
      check("with no voice given it used the backend's own default voice", res.voice === "stub-default-voice" && seen.every((s) => s.voice === "stub-default-voice"));
      check("both beats were written as fitted mp3 files, the base language in the usual place", res.written.length === 2 && res.written.every((c) => fs.existsSync(c.path) && c.path.endsWith(".mp3")) && fs.existsSync(path.join(root, "public", "audio", "vo", "one.mp3")));
      check("the language reached the backend for every cut (en and hi)", [...new Set(seen.map((s) => s.language))].sort().join() === "en,hi" && seen.length === 4);
      check("the Hindi cut went to public/audio/vo/hi", fs.existsSync(path.join(root, "public", "audio", "vo", "hi", "one.mp3")));
      check("the backend's word boundaries became .words.json beside the clip, scaled by the tempo", res.wordTimings.supported === true && fs.existsSync(path.join(root, "public", "audio", "vo", "one.words.json")) && JSON.parse(fs.readFileSync(path.join(root, "public", "audio", "vo", "one.words.json"), "utf8")).length === 2);
      let bad = "";
      try {
        runGenerateNarration({ projectRoot: root, videoName: "demo", engine: "not-registered" });
      } catch (err) {
        bad = String(err.message);
      }
      check("an engine nobody registered is refused before anything runs", /Unknown narration engine "not-registered"/.test(bad));
    } finally {
      check("unregistering removes the stub", unregisterTtsBackend("stub-real") === true && !listTtsBackends().includes("stub-real"));
    }
  }
}

finish();
