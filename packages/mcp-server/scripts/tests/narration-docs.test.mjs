#!/usr/bin/env node
// narration-docs: the edge-tts / OmniVoice comparison in NARRATION.md (#199) is linked from the README, lands on
// the table, says where the text goes, and agrees with the figures the rest of the file and the tool state.

import * as fs from "node:fs";
import * as path from "node:path";
import { monorepoRoot, check, finish } from "./_harness.mjs";

const read = (...p) => fs.readFileSync(path.join(monorepoRoot, ...p), "utf8").replace(/\r\n/g, "\n");
const narration = read("packages", "docs", "NARRATION.md");
const readme = read("README.md");
const generateNarration = read("packages", "mcp-server", "src", "tools", "generateNarration.ts");

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens. */
const slug = (h) => h.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
const headings = [...narration.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1]));

console.log("\n== the README links land on the comparison ==");
const links = [...readme.matchAll(/\]\(packages\/docs\/NARRATION\.md#([^)]+)\)/g)].map((m) => m[1]);
check("the README links to a NARRATION.md anchor", links.length >= 2);
check("every anchor it uses is a heading in NARRATION.md", links.every((a) => headings.includes(a)));
check("one of them is the comparison", links.includes("edge-tts-and-omnivoice-compared"));

console.log("\n== the table ==");
const start = narration.indexOf("## edge-tts and OmniVoice compared");
const section = narration.slice(start, narration.indexOf("\n## ", start + 5));
const rows = Object.fromEntries(section.split("\n").filter((l) => /^\| \*\*/.test(l)).map((l) => { const c = l.split("|").map((x) => x.trim()); return [c[1].replace(/\*\*/g, ""), c]; }));
check("the comparison section exists", start !== -1);
check("it has a row for each thing the issue asked for", ["Network use", "Languages", "Setup cost", "Speed", "Voice cloning"].every((k) => rows[k]));
check("it keeps the line that edge-tts sends the narration text to Microsoft", /narration text is sent to Microsoft/.test(rows["Network use"]?.[2] ?? ""));
check("it says OmniVoice keeps the text on the machine", /never leaves the machine/.test(rows["Network use"]?.[3] ?? ""));
check("the 600+ languages is worded as upstream's claim", /upstream's claim/.test(rows["Languages"]?.[3] ?? ""));
check("the speed figure matches the measured runs (about 35 times real time, 34.6x and 36.1x)", /about 35 times real time/.test(rows["Speed"]?.[3] ?? "") && /34\.6x/.test(rows["Speed"][3]) && /36\.1x/.test(rows["Speed"][3]) && /\| 1 \| 223\.79 s[^\n]*34\.60x/.test(narration) && /\| 2, straight after \|[^\n]*36\.06x/.test(narration));
check("the model cache size matches the OmniVoice section (3,267,472,413 bytes)", /3,267,472,413 bytes/.test(rows["Setup cost"]?.[3] ?? "") && narration.split("3,267,472,413 bytes").length >= 3);
check("the Python versions match the README's requirements table", /Python 3\.8\+/.test(rows["Setup cost"]?.[2] ?? "") && /Python 3\.10\+/.test(rows["Setup cost"]?.[3] ?? "") && /\| edge-tts \| any current, Python 3\.8\+/.test(readme) && /\| OmniVoice \| Python 3\.10\+/.test(readme));

console.log("\n== the cells match the code ==");
check("cloning is refAudio and instruct, both inputs generate_narration has", /`refAudio`/.test(rows["Voice cloning"]?.[3] ?? "") && /`instruct`/.test(rows["Voice cloning"][3]) && /refAudio/.test(generateNarration) && /instruct/.test(generateNarration));
check("edge-tts cloning is 'No'", rows["Voice cloning"]?.[2] === "No");
check("edge-tts writes word timings and omnivoice does not, as the code's own note says", /\.words\.json/.test(rows["Word timings"]?.[2] ?? "") && /None/.test(rows["Word timings"]?.[3] ?? "") && /Only edge-tts does/.test(generateNarration));
check("the engine is chosen with engine: \"omnivoice\"", /engine: "omnivoice"/.test(section) && /"omnivoice"/.test(generateNarration));

finish();
