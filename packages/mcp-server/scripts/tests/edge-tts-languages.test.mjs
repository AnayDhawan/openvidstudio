#!/usr/bin/env node
// edge-tts-languages: which languages have an edge-tts voice (#195). Parsed from a saved `edge-tts --list-voices`
// listing (scripts/fixtures/edge-tts-voices.txt, captured with edge-tts 7.3.1), so nothing here needs the network.
// preflight reports the list, a bad language code fails with it, and a listing that cannot be fetched is a note.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { require, distDir, packageRoot, check, skip, finish } from "./_harness.mjs";

const fixture = path.join(packageRoot, "scripts", "fixtures", "edge-tts-voices.txt");
const text = fs.readFileSync(fixture, "utf8");
const { parseEdgeVoiceListing, checkEdgeLanguage, languageCodes, primaryLanguage } = require(path.join(distDir, "edgeVoices.js"));

console.log("\n== parsing a saved listing ==");
const listing = parseEdgeVoiceListing(text);
{
  const voiceLines = text.split("\n").filter((l) => /^[a-z]{2,3}-.*Neural\s/.test(l)).length;
  check("every voice line in the fixture was read", listing.voices.length === voiceLines && voiceLines > 300);
  check("the header and the rule line were not mistaken for voices", !listing.voices.some((v) => v.name === "Name" || /^-+$/.test(v.name)));
  check("there are more than seventy languages", listing.languages.length > 70);
  const codes = languageCodes(listing);
  check("the common ones are there: en, es, fr, de, hi, ja, zh, pt, ar", ["en", "es", "fr", "de", "hi", "ja", "zh", "pt", "ar"].every((c) => codes.includes(c)));
  check("the codes are sorted and unique", codes.join() === [...new Set(codes)].sort((a, b) => a.localeCompare(b)).join());
  const lang = (c) => listing.languages.find((l) => l.language === c);
  check("Portuguese has Brazil and Portugal locales", JSON.stringify(lang("pt").locales) === JSON.stringify(["pt-BR", "pt-PT"]));
  check("a script variant keeps its script in the locale (iu-Cans-CA, iu-Latn-CA)", lang("iu")?.locales.includes("iu-Cans-CA") && lang("iu").locales.includes("iu-Latn-CA"));
  check("a dialect voice belongs to its locale (zh-CN-liaoning-XiaobeiNeural is zh-CN)", listing.voices.find((v) => v.name === "zh-CN-liaoning-XiaobeiNeural")?.locale === "zh-CN");
  check("the per-language voice counts add up to all voices", listing.languages.reduce((n, l) => n + l.voices, 0) === listing.voices.length);
  check("empty or junk input parses to nothing, not an error", parseEdgeVoiceListing("").voices.length === 0 && parseEdgeVoiceListing("not a listing\nat all").languages.length === 0);
}

console.log("\n== the language is checked, the voice is not ==");
{
  check("hi is accepted", checkEdgeLanguage("hi", listing).ok === true);
  check("a region is not held against a language: pt-BR is checked as pt", checkEdgeLanguage("pt-BR", listing).ok && checkEdgeLanguage("PT_br", listing).ok);
  check("primaryLanguage reads the first subtag", primaryLanguage("zh-Hans-CN") === "zh" && primaryLanguage(" EN ") === "en");
  const bad = checkEdgeLanguage("xx", listing);
  check("a bad code fails", bad.ok === false);
  check("...with the whole list of languages in the message", listing.languages.every((l) => bad.message.includes(l.language)) && /The \d+ that do:/.test(bad.message));
  check("...and says a bad word like 'english' is not a code", checkEdgeLanguage("english", listing).ok === false);
  // The trap: the service accepts de-DE-ConradNeural, the listing does not carry it. Nothing validates a voice.
  check("de-DE-ConradNeural is not in the listing (the fixture is a faithful copy of the trap)", !listing.voices.some((v) => v.name === "de-DE-ConradNeural"));
  check("...and German is still a valid language", checkEdgeLanguage("de", listing).ok === true);
  check("the error says only the language is checked, naming Conrad", /Only the language is checked, not the voice/.test(bad.message) && /de-DE-ConradNeural/.test(bad.message));
}

if (process.platform === "win32") {
  skip("preflight and generate_narration against a fake edge-tts", "the fake edge-tts is a shell script");
  finish();
  process.exit(process.exitCode ?? 0);
}

// A fake edge-tts first on PATH: serves the saved listing, answers --version, and writes a real 1.5 s tone for a
// synthesis (needs ffmpeg). A second flavour fails --list-voices the way an offline machine does.
const ffmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;
function bin(listingWorks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-fake-edge-lang-"));
  const sh = (name, body) => fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  sh(
    "edge-tts",
    [
      `case "$1" in`,
      `  --version) echo "edge-tts 7.3.1"; exit 0;;`,
      listingWorks ? `  --list-voices) cat "${fixture}"; exit 0;;` : `  --list-voices) echo "Cannot connect to host speech.platform.bing.com:443" >&2; exit 1;;`,
      `esac`,
      `OUT=""; while [ $# -gt 0 ]; do if [ "$1" = "--write-media" ]; then OUT="$2"; fi; shift; done`,
      `ffmpeg -v error -f lavfi -i "sine=frequency=330:duration=1.5" -y -f mp3 "$OUT"`,
    ].join("\n"),
  );
  for (const py of ["python", "python3"]) sh(py, `if [ "$1" = "-c" ]; then exit 1; fi\nexit 1`);
  return dir;
}
function inChild(listingWorks, code) {
  const env = { ...process.env, PATH: `${bin(listingWorks)}${path.delimiter}${process.env.PATH}` };
  const r = spawnSync(process.execPath, ["-e", code], { env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`child failed: ${r.stderr || r.stdout}`);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}
const projectCode = `
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { runInitProject } = require(${JSON.stringify(path.join(distDir, "tools", "initProject.js"))});
const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-edge-lang-"));
runInitProject({ name: "demo", projectRoot: root });
fs.writeFileSync(path.join(root, "src", "videos", "demo", "beats.json"), JSON.stringify({ fps: 30, narration: "voice", beats: [{ id: "one", start: 0, duration: 90, vo: "Hello world", voTranslations: { de: "Hallo Welt" } }] }));
const { runPreflight } = require(${JSON.stringify(path.join(distDir, "tools", "preflight.js"))});
const gn = require(${JSON.stringify(path.join(distDir, "tools", "generateNarration.js"))});
const tryIt = (f) => { try { f(); return null; } catch (e) { return String(e.message); } };
`;

console.log("\n== preflight ==");
{
  const r = inChild(true, `${projectCode}
Promise.all([runPreflight({ projectRoot: root }), runPreflight({ projectRoot: root, language: "hi" }), runPreflight({ projectRoot: root, language: "xx" })]).then(([plain, good, bad]) => {
  const pick = (res) => res.checks.find((c) => c.name === "edge-tts-languages");
  console.log(JSON.stringify({ plain: { check: pick(plain), langs: plain.edgeTtsLanguages }, good: { check: pick(good) }, bad: { check: pick(bad), blockers: bad.blockers, ok: bad.ok } }));
});`);
  check("preflight output includes a language list: a check and edgeTtsLanguages", r.plain.check?.ok === true && /languages have an edge-tts voice: af, am, ar/.test(r.plain.check.detail) && r.plain.langs.includes("hi") && r.plain.langs.length > 70);
  check("the list check does not block", r.plain.check.blocking === false);
  check("a good language is confirmed against the list", r.good.check?.ok === true && /"hi" is one of them/.test(r.good.check.detail));
  check("a bad language code fails the check with the list", r.bad.check?.ok === false && /The \d+ that do: af, am/.test(r.bad.check.detail));
  check("...and blocks, naming it in the blockers", r.bad.check.blocking === true && r.bad.ok === false && r.bad.blockers.some((b) => /edge-tts-languages/.test(b)));
}
{
  const r = inChild(false, `${projectCode}
Promise.all([runPreflight({ projectRoot: root }), runPreflight({ projectRoot: root, language: "xx" })]).then(([plain, asked]) => console.log(JSON.stringify({ plain: plain.checks.find((c) => c.name === "edge-tts-languages"), asked: asked.checks.find((c) => c.name === "edge-tts-languages"), langs: plain.edgeTtsLanguages, askedBlockers: asked.blockers })));`);
  check("when the listing cannot be fetched preflight says so, as a note that does not block", r.plain?.ok === true && r.plain.blocking === false && /could not list the languages/.test(r.plain.detail) && /needs the network/.test(r.plain.detail));
  check("...and returns no language list rather than an empty one", r.langs === undefined);
  check("...a language named while offline is reported as not checked, never as bad", r.asked.ok === true && /"xx" was not checked/.test(r.asked.detail) && !r.askedBlockers.some((b) => /edge-tts-languages/.test(b)));
}

console.log("\n== generate_narration ==");
if (!ffmpeg) {
  skip("generate_narration against the fake edge-tts", "ffmpeg/ffprobe not available in this environment");
} else {
  const r = inChild(true, `${projectCode}
const run = (extra) => gn.runGenerateNarration({ projectRoot: root, videoName: "demo", engine: "edge-tts", overwrite: true, ...extra });
const badError = tryIt(() => run({ languages: ["xx"] }));
const badBase = tryIt(() => run({ baseLanguage: "klingon" }));
const voDir = path.join(root, "public", "audio", "vo");
const before = fs.existsSync(voDir) ? fs.readdirSync(voDir).length : 0;
const conrad = tryIt(() => run({ languages: ["en", "de"], voices: { de: "de-DE-ConradNeural" } }));
const res = conrad === null ? run({ languages: ["en", "de"], voices: { de: "de-DE-ConradNeural" } }) : null;
console.log(JSON.stringify({ badError, badBase, conrad, voice: res && res.voice, deWritten: fs.existsSync(path.join(root, "public", "audio", "vo", "de", "one.mp3")), before }));`);
  check("a bad language code is refused before anything is made, with the list", /"xx" is not a language edge-tts has a voice for/.test(r.badError ?? "") && /The \d+ that do: af, am/.test(r.badError ?? "") && r.before === 0);
  check("a bad base language is refused the same way", /"klingon" is not a language/.test(r.badBase ?? ""));
  check("a full voice name missing from the listing (de-DE-ConradNeural) is NOT rejected: the language is valid, the voice is not checked", r.conrad === null && r.deWritten === true);
}
{
  const r = inChild(false, `${projectCode}
const err = tryIt(() => gn.runGenerateNarration({ projectRoot: root, videoName: "demo", engine: "edge-tts", languages: ["xx"], voices: { xx: "xx-XX-AnyNeural" } }));
console.log(JSON.stringify({ err }));`);
  check("with no listing to check against, generate_narration does not block on the language (it fails, if at all, in synthesis)", !/is not a language edge-tts has a voice for/.test(r.err ?? ""));
}

finish();
