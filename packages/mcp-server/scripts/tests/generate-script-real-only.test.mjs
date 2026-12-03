#!/usr/bin/env node
// generate_script realOnly (#240): for a video of a real public site nothing on screen may be mocked, so every
// beat the arc would construct (dom-demo, higgsfield) is planned as a screenshot of appUrl instead, with the
// arc's lengths and word budgets kept. Without it the skeleton names the constructed beats. Every note appears
// once, in the top-level notes.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { require, distDir, check, finish } from "./_harness.mjs";

const { runGenerateScript } = require(path.join(distDir, "tools", "generateScript.js"));

const root = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-real-only-"));
fs.writeFileSync(
  path.join(root, "openvidstudio.config.json"),
  JSON.stringify({ capture: { appUrl: "https://example.com" }, production: { creativeLevel: "mid" } }),
);
const brief = { projectRoot: root, targetDurationSeconds: 60, features: ["Search", "Filters"] };
const constructedIds = (beats) => beats.filter((b) => ["dom-demo", "higgsfield"].includes(b.visual?.captureMethod ?? b.captureMethod)).map((b) => b.id);

console.log("\n== without realOnly the skeleton names its constructed beats ==");
const plain = runGenerateScript(brief);
{
  const ids = constructedIds(plain.beatsJson.beats);
  check("the simple arc plans some constructed beats", ids.length > 0);
  check("a note names every one of them and points at realOnly", plain.notes.some((n) => /Constructed beats/.test(n) && ids.every((id) => n.includes(`"${id}"`)) && /realOnly: true/.test(n)));
}

console.log("\n== with realOnly nothing is constructed ==");
const real = runGenerateScript({ ...brief, realOnly: true });
{
  check("no beat in beatsJson is dom-demo or higgsfield", constructedIds(real.beatsJson.beats).length === 0);
  check("...nor in the plan it returns", constructedIds(real.plan.beats).length === 0);
  check("the former constructed beats are screenshots of appUrl with an interactions list", constructedIds(plain.beatsJson.beats).every((id) => {
    const v = real.beatsJson.beats.find((b) => b.id === id).visual;
    return v.captureMethod === "screenshot" && v.url === "https://example.com" && Array.isArray(v.interactions);
  }));
  check("the beat ids, lengths and word budgets are the arc's own", JSON.stringify(real.plan.beats.map((b) => [b.id, b.start, b.duration, b.wordBudget])) === JSON.stringify(plain.plan.beats.map((b) => [b.id, b.start, b.duration, b.wordBudget])));
  check("a note says which beats became screenshots", real.notes.some((n) => /^realOnly:/.test(n)));

  const narration = Object.fromEntries(real.plan.beats.map((b) => [b.id, Array.from({ length: b.wordBudget.suggested }, (_, i) => `word${i}`).join(" ") + "."]));
  const validated = runGenerateScript({ ...brief, realOnly: true, draft: { narration } });
  check("a narration-only draft validates", validated.stage === "validated" && validated.validation.valid === true);
}

console.log("\n== every note appears once ==");
{
  check("plan.notes is returned empty", plain.plan.notes.length === 0 && real.plan.notes.length === 0);
  check("the plan's own notes are in the top-level notes", plain.notes.some((n) => /Word budgets are the range validate_beats will accept/.test(n)));
  check("no note repeats", new Set(plain.notes).size === plain.notes.length);
  check("the remark about other docs is gone", !plain.notes.some((n) => /no other doc states/.test(n)));
}

finish();
