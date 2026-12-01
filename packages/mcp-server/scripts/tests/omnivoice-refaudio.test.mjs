#!/usr/bin/env node
// omnivoice-refaudio: the safety side of voice cloning (#198). refAudio has to be an absolute path to an existing
// local file, a URL is refused with a clear error before anything runs, and the consent note (only clone a voice
// you have the right to use) is in NARRATION.md, the README's engine paragraph and the tool description.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { require, distDir, monorepoRoot, check, skip, finish } from "./_harness.mjs";

const { assertRefAudio } = require(path.join(distDir, "tools", "generateNarration.js"));
const { createMcpServer } = require(path.join(distDir, "server.js"));
const message = (f) => {
  try {
    f();
    return null;
  } catch (err) {
    return String(err.message);
  }
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-refaudio-"));
const clip = path.join(tmp, "voice.wav");
fs.writeFileSync(clip, "RIFF....WAVE");

console.log("\n== refAudio must be an absolute path to a file that exists ==");
{
  check("an existing absolute file is accepted", message(() => assertRefAudio(clip)) === null);
  for (const url of ["http://example.com/voice.wav", "https://cdn.example.com/a/b.mp3", "ftp://host/voice.wav", "file:///tmp/voice.wav", "HTTPS://EXAMPLE.COM/x.wav", "s3://bucket/voice.wav"]) {
    const m = message(() => assertRefAudio(url));
    check(`a URL is refused: ${url}`, /must be a local file, not a URL/.test(m ?? "") && /never downloads/.test(m));
  }
  check("the URL error points at what to do: save it, check the right to clone, pass the absolute path", /right to clone that voice/.test(message(() => assertRefAudio("https://x.test/a.wav"))) && /absolute path/.test(message(() => assertRefAudio("https://x.test/a.wav"))));
  check("a relative path is refused, and the message says why", /must be an absolute path/.test(message(() => assertRefAudio("voice.wav")) ?? "") && /relative/.test(message(() => assertRefAudio("./clips/voice.wav"))));
  check("a network share is refused", /not a network path/.test(message(() => assertRefAudio("\\\\server\\share\\voice.wav")) ?? "") && /not a network path/.test(message(() => assertRefAudio("//server/share/voice.wav")) ?? ""));
  check("an absolute path that does not exist is refused, naming it", /refAudio does not exist: .*nope\.wav/.test(message(() => assertRefAudio(path.join(tmp, "nope.wav"))) ?? ""));
  check("a directory is refused", /is not a file/.test(message(() => assertRefAudio(tmp)) ?? ""));
  check("an empty value is refused", /refAudio is empty/.test(message(() => assertRefAudio("  ")) ?? ""));
  check("a long URL is cut in the message rather than echoed in full", (message(() => assertRefAudio("https://x.test/" + "a".repeat(400))) ?? "").length < 600);
}

console.log("\n== the tool refuses before anything runs ==");
if (process.platform === "win32") {
  skip("generate_narration against a fake omnivoice-infer", "the fake launcher is a shell script");
} else {
  // A fake omnivoice-infer first on PATH: it records that it was called and with what, and (with ffmpeg) writes a tone.
  const ffmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
  const calls = path.join(tmp, "calls.txt");
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "omnivoice-infer"),
    [
      "#!/bin/sh",
      `echo "$@" >> "${calls}"`,
      `OUT=""; while [ $# -gt 0 ]; do if [ "$1" = "--output" ]; then OUT="$2"; fi; shift; done`,
      ffmpeg ? `ffmpeg -v error -f lavfi -i "sine=frequency=330:duration=1.5" -y "$OUT"` : "exit 0",
    ].join("\n") + "\n",
    { mode: 0o755 },
  );
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-refaudio-run-"));
  const videoDir = path.join(root, "src", "videos", "demo");
  fs.mkdirSync(videoDir, { recursive: true });
  fs.writeFileSync(path.join(videoDir, "beats.json"), JSON.stringify({ fps: 30, narration: "voice", beats: [{ id: "one", start: 0, duration: 90, vo: "Hello world" }] }));
  const child = (refAudio) => {
    const code = `
const gn = require(${JSON.stringify(path.join(distDir, "tools", "generateNarration.js"))});
let err = null, res = null;
try { res = gn.runGenerateNarration({ projectRoot: ${JSON.stringify(root)}, videoName: "demo", engine: "omnivoice", refAudio: ${JSON.stringify(refAudio)}, refText: "a line" }); } catch (e) { err = String(e.message); }
console.log(JSON.stringify({ err, written: res ? res.written.length : 0 }));`;
    const r = spawnSync(process.execPath, ["-e", code], { env, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    return JSON.parse(r.stdout.trim().split("\n").pop());
  };

  const refused = child("https://example.com/voice.wav");
  check("generate_narration with a URL refAudio throws the clear error", /must be a local file, not a URL/.test(refused.err ?? ""));
  check("...before anything ran: omnivoice-infer was never called", !fs.existsSync(calls));
  check("...and before anything was created: no work directory, no audio", !fs.existsSync(path.join(root, ".openvidstudio")) && !fs.existsSync(path.join(root, "public")));
  const relative = child("voice.wav");
  check("a relative path is refused the same way, nothing run", /must be an absolute path/.test(relative.err ?? "") && !fs.existsSync(calls));

  const ok = child(clip);
  check("a real absolute clip goes through: omnivoice-infer is called", ok.err === null || ffmpeg === false);
  const log = fs.existsSync(calls) ? fs.readFileSync(calls, "utf8") : "";
  check("...with --ref_audio set to exactly that path and --ref_text", log.includes(`--ref_audio ${clip}`) && log.includes("--ref_text a line"));
  if (ffmpeg) check("...and the clip was rendered into the beat's narration", ok.written === 1 && fs.existsSync(path.join(root, "public", "audio", "vo", "one.mp3")));
  else skip("the cloned clip rendered into the beat", "ffmpeg/ffprobe not available in this environment");

  // Without refAudio nothing changes: no clip needed.
  fs.rmSync(calls, { force: true });
  const plain = spawnSync(process.execPath, ["-e", `
const gn = require(${JSON.stringify(path.join(distDir, "tools", "generateNarration.js"))});
let err = null;
try { gn.runGenerateNarration({ projectRoot: ${JSON.stringify(root)}, videoName: "demo", engine: "omnivoice", overwrite: true }); } catch (e) { err = String(e.message); }
console.log(JSON.stringify({ err }));`], { env, encoding: "utf8" });
  check("with no refAudio at all nothing is checked and omnivoice runs as before", JSON.parse(plain.stdout.trim().split("\n").pop()).err === null && !/--ref_audio/.test(fs.readFileSync(calls, "utf8")) || ffmpeg === false);
}

console.log("\n== the consent note is where people read about cloning ==");
{
  const flat = (t) => t.replace(/\r\n/g, "\n").replace(/\s+/g, " ").toLowerCase();
  const read = (...p) => flat(fs.readFileSync(path.join(monorepoRoot, ...p), "utf8"));
  const phrase = /only clone a voice you have the right to use/;
  check("NARRATION.md carries the note, in its own paragraph with a bold lead", phrase.test(read("packages", "docs", "NARRATION.md")) && /\*\*consent: only clone a voice you have the right to use\.\*\*/.test(read("packages", "docs", "NARRATION.md")));
  check("NARRATION.md says what is refused: a URL, a relative path, a network share", /a url \(.*\) is refused/.test(read("packages", "docs", "NARRATION.md")) && /relative path/.test(read("packages", "docs", "NARRATION.md")) && /network share/.test(read("packages", "docs", "NARRATION.md")));
  check("the README's engine paragraph carries the note and links to it", phrase.test(read("README.md")) && /narration\.md#omnivoice-local/.test(read("README.md")));
  const tool = createMcpServer()._registeredTools.generate_narration;
  check("the generate_narration description carries the note", phrase.test(flat(tool.description)));
  const refAudioField = tool.inputSchema.shape.refAudio;
  check("the refAudio input's own description carries it and says a URL is refused", phrase.test(flat(refAudioField.description ?? "")) && /url/.test(flat(refAudioField.description)));
  check("the input is still named refAudio (no new config key that does nothing)", Object.keys(tool.inputSchema.shape).includes("refAudio") && !Object.keys(tool.inputSchema.shape).includes("referenceAudio"));
}

finish();
