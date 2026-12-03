#!/usr/bin/env node
// The primitive gallery (#208): every component @openvidstudio/core exports, with a short looping
// render, its props and a link to its source. The list is read from packages/core/src/index.ts and
// the props and summary from packages/docs/API.md, so the gallery cannot drift from either.
//
//   node scripts/build-primitive-gallery.mjs            write packages/docs/primitives.json
//   node scripts/build-primitive-gallery.mjs --render   render the clips first (needs a build, Chromium and ffmpeg)
//   node scripts/build-primitive-gallery.mjs --check    fail if the manifest is stale, a component is
//                                                      missing from API.md, or a visual one has no example or clip
//
// The clips are real renders: one throwaway project, one scene per example, stitched, rendered once
// as a draft and cut per beat with ffmpeg into packages/docs/img/primitives/<id>.mp4 (640x360, no
// audio), each with a JPEG poster. Sound components get the real sound file instead of a picture. The site copies the
// manifest, the clips and the sounds (vidstudio-site, /primitives).

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const coreSrc = path.join(root, "packages", "core", "src");
const apiPath = path.join(root, "packages", "docs", "API.md");
const manifestPath = path.join(root, "packages", "docs", "primitives.json");
const clipDir = path.join(root, "packages", "docs", "img", "primitives");
const sfxDir = path.join(root, "templates", "default", "public");
const CLIP_FRAMES = 75;

// ------------------------------------------------------------------ the component list

/** PascalCase value exports of the core index: the components. Hooks, helpers, constants and types are left out. */
export function coreComponents(indexSource) {
  const src = indexSource.replace(/\/\/.*$/gm, "");
  const out = [];
  for (const m of src.matchAll(/export\s*\{([^}]*)\}\s*from\s*"\.\/([^"]+)"/g)) {
    for (const name of m[1].split(",").map((s) => s.trim()).filter(Boolean)) {
      if (/^[A-Z][a-z][A-Za-z0-9]*$/.test(name)) out.push({ name, module: m[2] });
    }
  }
  return out;
}

const SOUND_MODULES = new Set(["sfx"]);
const PROVIDER_NAMES = new Set(["NarrationWordsProvider", "MusicClockProvider"]);

function sourceFile(module) {
  for (const ext of [".tsx", ".ts"]) {
    const p = path.join(coreSrc, module + ext);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`packages/core/src/${module} not found`);
}

function exportLine(file, name) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  const i = lines.findIndex((l) => new RegExp(`^export (const|function|class) ${name}\\b`).test(l));
  return i === -1 ? 1 : i + 1;
}

// ------------------------------------------------------------------ API.md

/** GitHub's heading anchor: lower case, punctuation other than hyphens dropped, spaces to hyphens. */
export function anchorOf(heading) {
  return heading
    .replace(/^#+\s*/, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replace(/ /g, "-");
}

const plain = (s) => s.replace(/`/g, "").replace(/\\\|/g, "|").trim();

function splitRow(line) {
  return line
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());
}

/** The sections of API.md: heading, its level, and the lines under it up to the next heading of any level. */
function sections(api) {
  const lines = api.split(/\r?\n/);
  const out = [];
  let cur = null;
  let fence = false;
  for (const line of lines) {
    if (/^```/.test(line)) fence = !fence;
    const h = !fence && /^(#{2,4})\s+(.*)$/.exec(line);
    if (h) {
      cur = { level: h[1].length, heading: h[2], body: [] };
      out.push(cur);
    } else if (cur) {
      cur.body.push(line);
    }
  }
  return out;
}

function firstParagraph(body) {
  const paras = [];
  let buf = [];
  let fence = false;
  for (const line of body) {
    if (/^```/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    if (line.trim() === "" || /^\s*[|!-]/.test(line) || /^---/.test(line)) {
      if (buf.length) paras.push(buf.join(" "));
      buf = [];
      continue;
    }
    buf.push(line.trim());
  }
  if (buf.length) paras.push(buf.join(" "));
  return shorten(paras[0] ?? "");
}

/**
 * Whole sentences up to about 220 characters, so a card's summary never stops mid-sentence, and at
 * least 90 when the first sentence is short. A sentence that ends in a colon introduces something
 * the card does not show (an image, a code block), so the summary stops before it. Backticks stay:
 * the site renders them as code.
 */
export function shorten(text, max = 220) {
  const sentences = text.trim().split(/(?<=[.!?])\s+/);
  const out = [];
  for (const s of sentences) {
    if (/:$/.test(s)) break;
    const length = out.join(" ").length;
    if (length >= 90 && length + 1 + s.length > max) break;
    out.push(s);
  }
  const joined = out.join(" ");
  if (joined.length <= max + 120) return joined;
  return joined.slice(0, joined.lastIndexOf(" ", max - 3)) + "...";
}

/** Markdown cell or paragraph text as the card shows it: escaped pipes undone, backticks kept. */
const prose = (s) => s.replace(/\\\|/g, "|").trim();

function propTable(body) {
  const rows = body.filter((l) => /^\s*\|/.test(l));
  const head = rows.findIndex((l) => /^\s*\|\s*Prop\s*\|/.test(l));
  if (head === -1) return null;
  const props = [];
  for (const line of rows.slice(head + 2)) {
    const c = splitRow(line);
    if (!/^`/.test(c[0] ?? "")) break;
    props.push({ name: plain(c[0]), type: plain(c[1] ?? ""), default: plain(c[2] ?? ""), notes: plain(c[3] ?? "") });
  }
  return props;
}

/** Where API.md documents a component: its own heading, a row of a component table, or a section that names it. */
export function apiEntry(api, name) {
  const secs = sections(api);
  const tick = "`" + name + "`";
  const own = secs.find((s) => s.heading.includes(tick));
  if (own) {
    return { heading: plain(own.heading), anchor: anchorOf(own.heading), summary: prose(firstParagraph(own.body)), props: propTable(own.body) ?? [], propsText: null };
  }
  for (const s of secs) {
    const row = s.body.find((l) => new RegExp("^\\s*\\|\\s*" + tick.replace(/[`]/g, "`") + "\\s*\\|").test(l));
    if (row) {
      const c = splitRow(row);
      return { heading: plain(s.heading), anchor: anchorOf(s.heading), summary: shorten(prose(c[c.length - 1] ?? "")), props: [], propsText: plain(c[1] ?? "") };
    }
  }
  const named = secs.find((s) => s.body.some((l) => l.includes(tick)));
  if (named) {
    return { heading: plain(named.heading), anchor: anchorOf(named.heading), summary: prose(firstParagraph(named.body)), props: [], propsText: null };
  }
  return null;
}

// ------------------------------------------------------------------ the examples

const CAM = "camera={[{ frame: 0, x: 960, y: 540, scale: 1.0 }, { frame: 75, x: 960, y: 540, scale: 1.04, easing: E.drift }]}";
const FLAT = "camera={[{ frame: 0, x: 960, y: 540, scale: 1.0 }, { frame: 75, x: 960, y: 540, scale: 1.0 }]}";
const at = (left, top, inner) => `    <div style={{ position: "absolute", left: ${left}, top: ${top} }}>${inner}</div>`;
const centre = (inner, top = 0, height = 1080) =>
  `    <div style={{ position: "absolute", left: 0, top: ${top}, width: 1920, height: ${height}, display: "flex", alignItems: "center", justifyContent: "center" }}>${inner}</div>`;
/** Centred and scaled up: a panel at its default size is too small to read in a 640px clip. */
const zoom = (scale, inner) => centre(`<div style={{ transform: "scale(${scale})" }}>${inner}</div>`);

/** A scene inside a CinematicScene. `names` are imported from core next to CinematicScene, E and color. */
function cine(names, body, { overlay = "", cam = CAM, remotion = [] } = {}) {
  const core = ["CinematicScene", "E", "color", ...names.filter((n) => !["CinematicScene", "E", "color"].includes(n))];
  const imports = [`import React from "react";`, `import { ${core.join(", ")} } from "@openvidstudio/core";`];
  if (remotion.length) imports.push(`import { ${remotion.join(", ")} } from "remotion";`);
  return (cn) => `${imports.join("\n")}

export const ${cn}: React.FC = () => (
  <CinematicScene ${cam}${overlay ? ` overlay={${overlay}}` : ""}>
${body}
  </CinematicScene>
);
`;
}

/** A scene written in full, for components that are a scene of their own or must sit outside CinematicScene. */
const raw = (fn) => fn;

/** Each example: an id (the clip's file name), the components it shows, and the scene source. */
export const EXAMPLES = [
  {
    id: "cinematic-scene",
    shows: ["CinematicScene", "CameraRig"],
    scene: cine(["Layer", "Words", "DotGrid"], `    <Layer depth={1.5}><DotGrid opacity={0.16} /></Layer>
    <Layer depth={0}>${at(200, 440, '<Words text="A scene with a camera" at={0} size={104} accent={{ 4: color.accent }} />').trim()}</Layer>`, {
      cam: "camera={[{ frame: 0, x: 900, y: 560, scale: 1.0, rotZ: -0.6 }, { frame: 75, x: 1020, y: 520, scale: 1.18, rotZ: 0.4, easing: E.cinematic }]}",
    }),
  },
  {
    id: "layer",
    shows: ["Layer"],
    scene: cine(["Layer", "Words", "DotGrid", "Pill"], `    <Layer depth={2}><DotGrid opacity={0.2} /></Layer>
    <Layer depth={0}>${at(260, 430, '<Words text="Depth gives parallax" at={0} size={96} />').trim()}</Layer>
    <Layer depth={-0.8}>${at(1240, 640, '<Pill size={34} color={color.accent}>in front</Pill>').trim()}</Layer>`, {
      cam: "camera={[{ frame: 0, x: 760, y: 540, scale: 1.08 }, { frame: 75, x: 1160, y: 540, scale: 1.08, easing: E.cinematic }]}",
    }),
  },
  {
    id: "directed-shot",
    shows: ["DirectedShot"],
    scene: cine(["DirectedShot"], '    <DirectedShot src={staticFile("images/dashboard.png")} focus={{ x: 1560, y: 280 }} push={1.9} tilt={{ y: -4, x: 2 }} move={{ from: 0, to: 60 }} cursor={{ path: [{ frame: 0, x: 900, y: 600 }, { frame: 50, x: 1500, y: 300 }], clicks: [56] }} />', { cam: FLAT, remotion: ["staticFile"] }),
  },
  {
    id: "layered-shot",
    shows: ["LayeredShot"],
    scene: cine(["LayeredShot"], '    <LayeredShot captureWidth={1920} captureHeight={1080} background={staticFile("images/dashboard.png")} layers={[{ src: staticFile("images/dash-card.png"), x: 1350, y: 210, width: 500, height: 120, depth: -1.2 }]} focus={{ x: 1560, y: 280 }} push={1.7} tilt={{ y: -9, x: 3 }} move={{ from: 0, to: 65 }} />', { cam: FLAT, remotion: ["staticFile"] }),
  },
  {
    id: "motion-blur",
    shows: ["MotionBlur"],
    scene: raw((cn) => `import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { MotionBlur, color } from "@openvidstudio/core";

// The mover reads the frame itself, inside MotionBlur, so the sub-frame renders blur it.
const Mover: React.FC = () => {
  const x = -300 + (useCurrentFrame() % 37) * 70;
  return <div style={{ position: "absolute", left: x, top: 400, width: 280, height: 280, borderRadius: 40, background: color.accent }} />;
};

export const ${cn}: React.FC = () => (
  <AbsoluteFill style={{ background: color.bg0 }}>
    <MotionBlur from={0} to={${CLIP_FRAMES}} shutterAngle={270} samples={10}>
      <Mover />
    </MotionBlur>
  </AbsoluteFill>
);
`),
  },
  {
    id: "title-slam",
    shows: ["TitleSlam"],
    scene: cine(["TitleSlam"], centre('<TitleSlam text="Ship the video" at={4} fontSize={130} glowColor={color.accent} />')),
  },
  {
    id: "caption",
    shows: ["Caption"],
    scene: cine(["Caption", "Words"], at(200, 300, '<Words text="The picture" at={0} size={96} />'), { overlay: '<Caption text="A caption lands in eight frames" at={6} out={68} />' }),
  },
  {
    id: "browser-frame",
    shows: ["BrowserFrame"],
    scene: cine(["BrowserFrame"], at(280, 120, '<BrowserFrame url="acme.dev/tasks" width={1360} height={821}><Img src={staticFile("images/dashboard.png")} style={{ width: "100%", display: "block" }} /></BrowserFrame>'), { remotion: ["Img", "staticFile"] }),
  },
  {
    id: "code-panel",
    shows: ["CodePanel"],
    scene: cine(["CodePanel"], zoom(1.4, `<CodePanel title="src/greeting.ts" width={1000} height={420} fontSize={30} marks={[null, "remove", "add", null]} highlight={[2]} lines={[
        [{ t: "export function ", c: "kw" }, { t: "greet", c: "fn" }, { t: "(name: string) {", c: "plain" }],
        [{ t: "  return ", c: "kw" }, { t: '"Hello " + name', c: "str" }, { t: ";", c: "plain" }],
        [{ t: "  return ", c: "kw" }, { t: "\`Hello, \${name}!\`", c: "str" }, { t: ";", c: "plain" }],
        [{ t: "}", c: "plain" }],
      ]} />`)),
  },
  {
    id: "checklist-panel",
    shows: ["ChecklistPanel"],
    scene: cine(["ChecklistPanel"], zoom(1.6, '<ChecklistPanel title="Release checklist" sfx={false} items={[{ label: "Tests pass", flipAt: 12 }, { label: "Docs updated", flipAt: 28 }, { label: "Changelog written", flipAt: 44 }, { label: "Published to npm" }]} />')),
  },
  {
    id: "terminal-replay",
    shows: ["TerminalReplay"],
    scene: cine(["TerminalReplay"], zoom(1.35, '<TerminalReplay title="demo" width={1240} cps={26} sfx={false} steps={[{ type: "cmd", text: "npx openvidstudio init demo" }, { type: "out", lines: [{ text: "Created demo/", color: color.success }, { text: "Next: pnpm install" }] }]} />')),
  },
  {
    id: "cursor-actor",
    shows: ["CursorActor"],
    scene: cine(["CursorActor", "Glass", "Words"], at(1180, 560, '<Glass><div style={{ padding: "18px 40px" }}><Words text="Publish" at={0} size={52} /></div></Glass>') + '\n    <CursorActor sfx={false} path={[{ frame: 0, x: 420, y: 320 }, { frame: 44, x: 1330, y: 610 }]} clicks={[50]} />'),
  },
  {
    id: "repo-cta",
    shows: ["RepoCta"],
    frames: 150,
    scene: raw((cn) => `import React from "react";
import { RepoCta } from "@openvidstudio/core";

export const ${cn}: React.FC = () => (
  <RepoCta owner="acme" name="tasks" description="Task boards that stay out of the way." chips={["TypeScript", "MIT"]} titleText="Star it on GitHub" durationInFrames={150} />
);
`),
  },
  { id: "words", shows: ["Words"], scene: cine(["Words"], at(180, 440, '<Words text="Words arrive one at a time" at={4} size={100} accent={{ 4: color.accent }} />')) },
  {
    id: "caret",
    shows: ["Caret"],
    scene: raw((cn) => `import React from "react";
import { CinematicScene, E, Window, useTyped, Caret, color } from "@openvidstudio/core";

const TypedLine: React.FC = () => {
  const t = useTyped("npx openvidstudio init", 4, 16);
  return (
    <Window title="terminal" width={1000} height={300}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 54, color: "#e2e8f0", fontFamily: "monospace" }}>
        <span style={{ color: color.accent }}>$</span>
        <span>{t.visible}</span>
        <Caret h={54} />
      </div>
    </Window>
  );
};

export const ${cn}: React.FC = () => (
  <CinematicScene ${CAM}>
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ transform: "scale(1.4)" }}><TypedLine /></div></div>
  </CinematicScene>
);
`),
  },
  { id: "dot-text", shows: ["DotText"], scene: cine(["DotText"], at(200, 400, '<DotText text="OPEN VIDEO" at={0} px={16} />')) },
  {
    id: "pixel-logo",
    shows: ["PixelLogo"],
    scene: cine(["PixelLogo"], at(760, 330, '<PixelLogo shapes={[{ x: 0, y: 0, width: 10, height: 10, color: color.accent }, { x: 14, y: 0, width: 10, height: 10, color: color.accentAlt }, { x: 0, y: 14, width: 10, height: 10, color: color.success }, { x: 14, y: 14, width: 10, height: 10, color: color.warn }]} at={0} scale={14} />')),
  },
  { id: "pixel-wipe", shows: ["PixelWipe"], scene: cine(["Words", "PixelWipe"], at(160, 430, '<Words text="One move across the cut" at={0} size={88} />') + '\n    <PixelWipe mode="in" at={0} dur={60} cell={80} />') },
  { id: "atmosphere", shows: ["Atmosphere"], scene: cine(["Atmosphere", "Words"], "    <Atmosphere />\n" + at(160, 460, '<Words text="Atmosphere" at={0} size={110} />')) },
  { id: "dot-grid", shows: ["DotGrid"], scene: cine(["DotGrid", "Glass", "Words"], "    <DotGrid opacity={0.14} />\n" + at(560, 380, '<Glass><div style={{ width: 760 }}><Words text="DotGrid texture" at={0} size={72} /></div></Glass>')) },
  { id: "flash", shows: ["Flash"], scene: cine(["Flash", "Words"], at(160, 460, '<Words text="A hit lands" at={0} size={110} />') + "\n    <Flash at={30} dur={20} strength={0.7} />") },
  { id: "letterbox", shows: ["Letterbox"], scene: cine(["Letterbox", "Words"], at(160, 440, '<Words text="Letterbox" at={0} size={110} />') + "\n    <Letterbox />") },
  { id: "black", shows: ["Black"], scene: cine(["Black", "Words"], at(160, 460, '<Words text="Under the black" at={0} size={110} />') + "\n    <Black from={50} to={70} />") },
  {
    id: "animated-beams",
    shows: ["AnimatedBeams"],
    scene: cine(
      ["AnimatedBeams", "Pill"],
      '    <AnimatedBeams anchors={[{ x: 360, y: 540 }, { x: 960, y: 360 }, { x: 1560, y: 360 }, { x: 1560, y: 720 }]} connections={[[0, 1], [1, 2], [1, 3]]} cycle={45} stagger={8} curvature={0.25} />\n' +
        [["Client", 290, 510], ["Gateway", 880, 330], ["Search", 1490, 330], ["Store", 1500, 690]].map(([t, x, y]) => at(x, y, `<Pill size={30}>${t}</Pill>`)).join("\n"),
    ),
  },
  {
    id: "spotlight",
    shows: ["Spotlight"],
    scene: cine(
      ["Spotlight", "Glass", "Words"],
      [380, 820, 1260].map((x, i) => at(x, 360, `<Glass><div style={{ width: 280, height: 300, display: "flex", alignItems: "center", justifyContent: "center" }}><Words text="${["Free", "Team", "Scale"][i]}" at={0} size={56} /></div></Glass>`)).join("\n") +
        '\n    <Spotlight mode="dim" radius={260} path={[{ frame: 0, x: 540, y: 520 }, { frame: 35, x: 980, y: 520 }, { frame: 70, x: 1420, y: 520 }]} />',
    ),
  },
  {
    id: "marquee",
    shows: ["Marquee"],
    scene: cine(["Marquee"], '    <div style={{ position: "absolute", left: 0, top: 380, width: 1920 }}><Marquee items={["captures", "narration", "captions", "music", "render"]} itemSize={300} period={75} edgeFade={0.12} /></div>\n    <div style={{ position: "absolute", left: 0, top: 560, width: 1920 }}><Marquee items={["16:9", "9:16", "1:1", "4:5"]} itemSize={220} period={75} direction="right" edgeFade={0.12} /></div>'),
  },
  {
    id: "window-json-view",
    shows: ["Window", "JsonView"],
    scene: cine(["Window", "JsonView"], zoom(1.3, '<Window title="status.json" width={880} height={620}><JsonView value={{ ok: true, tools: 43, beats: 12, loudnessLufs: -14 }} at={4} fontSize={30} /></Window>')),
  },
  {
    id: "tool-chip-pill",
    shows: ["ToolChip", "Pill"],
    scene: cine(["ToolChip", "Pill"], zoom(1.7, '<div style={{ display: "flex", gap: 24, alignItems: "center" }}><ToolChip name="render_stills" at={0} doneAt={40} size={36} /><Pill color={color.success} size={30}>verified</Pill><Pill size={30}>12 beats</Pill></div>')),
  },
  {
    id: "check-cross-glass",
    shows: ["Check", "Cross", "Glass"],
    scene: cine(["Check", "Cross", "Glass"], zoom(1.6, '<Glass><div style={{ display: "flex", gap: 60, padding: 20, alignItems: "center" }}><Check size={120} at={6} /><Cross size={120} /></div></Glass>')),
  },
  {
    id: "chapter-hud",
    shows: ["ChapterHud"],
    scene: cine(["ChapterHud", "Words"], at(160, 460, '<Words text="Chapter rail and label" at={0} size={84} />'), { overlay: `<ChapterHud chapters={[{ label: "SETUP" }, { label: "CAPTURE" }, { label: "RENDER" }]} activeIndex={1} fillDurationInFrames={${CLIP_FRAMES}} />` }),
  },
  {
    id: "transition-overlay",
    shows: ["TransitionOverlay"],
    scene: raw((cn) => `import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { TransitionOverlay, color } from "@openvidstudio/core";

// A hard cut at frame 37 with a wipe drawn over it, the way stitch_composition mounts one.
export const ${cn}: React.FC = () => {
  const frame = useCurrentFrame();
  const before = frame < 37;
  return (
    <AbsoluteFill style={{ background: before ? "#2B4C8C" : "#0B0E14" }}>
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", fontFamily: "monospace", fontSize: 120, color: before ? "#E6EAF2" : color.success }}>
        {before ? "BEFORE" : "AFTER"}
      </AbsoluteFill>
      <Sequence from={25} durationInFrames={24} layout="none">
        <TransitionOverlay type="wipe" length={24} />
      </Sequence>
    </AbsoluteFill>
  );
};
`),
  },
  {
    id: "look-pass",
    shows: ["LookPass", "FilmGrain", "Vignette", "ColorGrade"],
    scene: raw((cn) => `import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { LookPass } from "@openvidstudio/core";

// CinematicScene applies the look pass already; outside one, LookPass adds the grade, grain and
// vignette together. Pushed harder than the defaults here so the change reads in a small clip:
// the first half is the plain capture, the second half has the pass.
export const ${cn}: React.FC = () => {
  const on = useCurrentFrame() >= 37;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Img src={staticFile("images/dashboard.png")} style={{ width: "100%", height: "100%" }} />
      {on ? <LookPass grain={0.12} vignette={0.7} warmth={0.25} /> : null}
    </AbsoluteFill>
  );
};
`),
  },
  {
    id: "music-clock",
    shows: ["MusicClockProvider"],
    scene: raw((cn) => `import React from "react";
import { CinematicScene, E, useMusicClock, color } from "@openvidstudio/core";

// stitch_composition mounts MusicClockProvider when the project has a music bed with a cue file;
// this scene only reads the clock it provides.
const ClockPulse: React.FC = () => {
  const clock = useMusicClock("music-clock");
  const pulse = clock.beatPulse();
  return (
    <div style={{ position: "absolute", left: 760, top: 340, width: 400, height: 400, borderRadius: 200, background: color.accent, opacity: 0.25 + 0.75 * pulse, transform: "scale(" + (0.8 + 0.4 * pulse) + ")" }} />
  );
};

export const ${cn}: React.FC = () => (
  <CinematicScene ${CAM}>
    <ClockPulse />
  </CinematicScene>
);
`),
  },
];

/** Components with no picture of their own, and what to say instead. Checked against the list so none is forgotten. */
const NO_PICTURE = {
  NarrationWordsProvider: "No picture of its own: it hands word timings to useNarrationWords, which a scene uses to time text to the voice.",
};

// ------------------------------------------------------------------ the manifest

/** The file a sound component plays: a staticFile("...") in its own body, or a module constant it names. */
export function soundFile(src, name) {
  const start = src.search(new RegExp(`export const ${name}\\b`));
  if (start === -1) return null;
  const rest = src.slice(start + 1);
  const next = rest.search(/\nexport /);
  const body = next === -1 ? rest : rest.slice(0, next);
  const literal = /staticFile\("([^"]+)"\)/.exec(body);
  if (literal) return literal[1];
  const named = /staticFile\(([A-Za-z_][A-Za-z0-9_]*)\)/.exec(body);
  if (!named) return null;
  const constant = new RegExp(`const ${named[1]}\\s*=\\s*"([^"]+)"`).exec(src);
  return constant ? constant[1] : null;
}

/**
 * Sound files the site does not host as a standalone player, with the reason shown instead. They
 * ship with the video tool, but templates/default/public/sfx/CREDITS.md says the click's licence
 * terms on redistribution are unconfirmed and the typing recording has no named source, so a
 * gallery that plays them on their own would be republishing them as a sound library.
 */
const SOUND_NOT_HOSTED = {
  "sfx/click.wav": "Not played here: a Mixkit sound licensed for use in videos, whose terms for republishing it on its own are unconfirmed (see sfx/CREDITS.md).",
  "sfx/typing-effect.mp3": "Not played here: a typing recording with no named source, shipped for use in videos only (see sfx/CREDITS.md).",
};

export function buildManifest() {
  const api = fs.readFileSync(apiPath, "utf8");
  const components = coreComponents(fs.readFileSync(path.join(coreSrc, "index.ts"), "utf8"));
  const primitives = components.map(({ name, module }) => {
    const file = sourceFile(module);
    const kind = SOUND_MODULES.has(module) ? "sound" : PROVIDER_NAMES.has(name) ? "provider" : "visual";
    const example = EXAMPLES.find((e) => e.shows.includes(name)) ?? null;
    const entry = apiEntry(api, name);
    return {
      name,
      kind,
      source: path.relative(root, file).split(path.sep).join("/"),
      line: exportLine(file, name),
      api: entry ? { heading: entry.heading, anchor: entry.anchor } : null,
      summary: entry?.summary ?? "",
      props: entry?.props ?? [],
      propsText: entry?.propsText ?? null,
      clip: example ? `img/primitives/${example.id}.mp4` : null,
      poster: example ? `img/primitives/${example.id}.jpg` : null,
      shownWith: example ? example.shows.filter((n) => n !== name) : [],
      sound: kind === "sound" ? soundFile(fs.readFileSync(file, "utf8"), name) : null,
      soundHosted: kind === "sound" ? !SOUND_NOT_HOSTED[soundFile(fs.readFileSync(file, "utf8"), name)] : null,
      note: NO_PICTURE[name] ?? (kind === "sound" ? SOUND_NOT_HOSTED[soundFile(fs.readFileSync(file, "utf8"), name)] ?? null : null),
    };
  });
  return { generatedFrom: ["packages/core/src/index.ts", "packages/docs/API.md"], primitives };
}

function problems(manifest) {
  const out = [];
  for (const p of manifest.primitives) {
    if (!p.api) out.push(`${p.name} is exported from core but API.md never names it`);
    if (p.kind === "visual" && !p.clip) out.push(`${p.name} has no example in scripts/build-primitive-gallery.mjs`);
    for (const f of [p.clip, p.poster]) if (f && !fs.existsSync(path.join(root, "packages", "docs", f))) out.push(`${p.name}: ${f} is missing (run with --render)`);
    if (p.kind === "sound" && !(p.sound && fs.existsSync(path.join(sfxDir, p.sound)))) out.push(`${p.name}: its sound file ${p.sound} is not in templates/default/public`);
    if (p.kind === "provider" && !p.clip && !p.note) out.push(`${p.name} is a provider with no clip and no note`);
  }
  const names = new Set(manifest.primitives.map((p) => p.name));
  for (const e of EXAMPLES) for (const n of e.shows) if (!names.has(n)) out.push(`example ${e.id} shows ${n}, which core does not export`);
  return out;
}

// ------------------------------------------------------------------ rendering

async function render() {
  const dist = path.join(root, "packages", "mcp-server", "dist");
  const templateModules = path.join(root, "templates", "default", "node_modules");
  if (!fs.existsSync(path.join(dist, "server.js"))) throw new Error("Build first: pnpm --filter @openvidstudio/mcp-server build");
  const sharp = require(path.join(root, "packages", "mcp-server", "node_modules", "sharp"));
  const { runInitProject } = require(path.join(dist, "tools", "initProject.js"));
  const { runStitchComposition } = require(path.join(dist, "tools", "stitchComposition.js"));
  const { runRenderVideo } = require(path.join(dist, "tools", "renderVideo.js"));

  const project = fs.mkdtempSync(path.join(os.tmpdir(), "ovs-primitive-gallery-"));
  runInitProject({ name: "gallery", projectRoot: project });
  fs.symlinkSync(templateModules, path.join(project, "node_modules"), "junction");
  const videoDir = path.join(project, "src", "videos", "gallery");
  const scenesDir = path.join(videoDir, "custom-scenes");
  fs.mkdirSync(scenesDir, { recursive: true });
  fs.mkdirSync(path.join(project, "public", "images"), { recursive: true });
  fs.mkdirSync(path.join(project, "public", "audio"), { recursive: true });

  // A sample capture (a mock board drawn as SVG and labelled as a sample) and one card cut out of it.
  const board = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080">
  <rect width="1920" height="1080" fill="#0f172a"/><rect width="1920" height="72" fill="#111c33"/>
  <text x="40" y="47" font-family="Arial" font-size="28" fill="#94a3b8">Acme Tasks  /  Sprint 14  /  sample capture</text>
  <rect x="40" y="120" width="560" height="860" rx="16" fill="#16223d"/><rect x="680" y="120" width="560" height="860" rx="16" fill="#16223d"/>
  <rect x="1320" y="120" width="560" height="860" rx="16" fill="#1d2b4d" stroke="#38bdf8" stroke-width="4"/>
  <text x="70" y="170" font-family="Arial" font-size="30" font-weight="700" fill="#e2e8f0">To do</text>
  <text x="710" y="170" font-family="Arial" font-size="30" font-weight="700" fill="#e2e8f0">In progress</text>
  <text x="1350" y="170" font-family="Arial" font-size="30" font-weight="700" fill="#38bdf8">Done: 12 tasks</text>
  <rect x="1350" y="210" width="500" height="120" rx="12" fill="#0f172a"/><text x="1380" y="262" font-family="Arial" font-size="28" fill="#e2e8f0">Ship the release notes</text>
  <text x="1380" y="302" font-family="Arial" font-size="22" fill="#34d399">Closed today</text>
  <rect x="70" y="210" width="500" height="120" rx="12" fill="#0f172a"/><text x="100" y="262" font-family="Arial" font-size="28" fill="#e2e8f0">Write the changelog</text>
  <rect x="710" y="210" width="500" height="120" rx="12" fill="#0f172a"/><text x="740" y="262" font-family="Arial" font-size="28" fill="#e2e8f0">Review the design</text>
</svg>`;
  await sharp(Buffer.from(board)).png().toFile(path.join(project, "public", "images", "dashboard.png"));
  await sharp(Buffer.from(board)).extract({ left: 1350, top: 210, width: 500, height: 120 }).png().toFile(path.join(project, "public", "images", "dash-card.png"));
  // A silent bed with a 120 bpm cue grid, so the music clock has something to read.
  spawnSync("ffmpeg", ["-nostdin", "-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "120", "-q:a", "9", path.join(project, "public", "audio", "music-bed.mp3")]);
  fs.writeFileSync(path.join(project, "public", "audio", "music-bed.cues.json"), JSON.stringify({ bpm: 120, beats: [0], sections: [{ label: "intro", startBar: 0, durationBars: 64 }], impacts: [] }));

  const pascal = (id) => id.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join("");
  const beats = [];
  let start = 0;
  for (const e of EXAMPLES) {
    // The scene's own name gets a G prefix: an example named after its component ("words" to Words)
    // would otherwise shadow the core import and render itself until the page runs out of memory.
    // stitch_composition imports each scene by the PascalCase of its beat id, so that name is
    // exported as an alias.
    const cn = "G" + pascal(e.id);
    fs.writeFileSync(path.join(scenesDir, `${cn}.tsx`), e.scene(cn) + `export { ${cn} as ${pascal(e.id)} };\n`);
    const duration = e.frames ?? CLIP_FRAMES;
    beats.push({ id: e.id, start, duration, scene: `./custom-scenes/${cn}.tsx` });
    start += duration;
  }
  fs.writeFileSync(path.join(videoDir, "beats.json"), JSON.stringify({ fps: 30, beats }));
  runStitchComposition({ projectRoot: project, videoName: "gallery" });
  console.log(`rendering ${beats.length} examples, ${start} frames, as one draft...`);
  // The gallery shows the default tokens on purpose, so there is no brand to lock.
  const res = await runRenderVideo({ projectRoot: project, videoName: "gallery", draft: true, skipBrandLock: true });
  if (!res.success) {
    const tail = (t) => String(t ?? "").split(/\r?\n/).filter((l) => !/^\s*$/.test(l)).slice(-25).join("\n");
    throw new Error(`render_video failed in ${project}.\nstderr:\n${tail(res.stderr)}\nstdout:\n${tail(res.stdout)}`);
  }

  fs.mkdirSync(clipDir, { recursive: true });
  for (const b of beats) {
    const out = path.join(clipDir, `${b.id}.mp4`);
    const cut = spawnSync("ffmpeg", [
      "-nostdin", "-y", "-v", "error",
      "-ss", (b.start / 30).toFixed(3), "-t", (b.duration / 30).toFixed(3), "-i", res.outPath,
      "-an", "-vf", "scale=640:-2", "-c:v", "libx264", "-crf", "30", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
      out,
    ], { encoding: "utf8" });
    if (cut.status !== 0) throw new Error(`ffmpeg could not cut ${b.id}: ${cut.stderr}`);
    // The poster is a frame 60% in, where every example has finished arriving.
    const poster = path.join(clipDir, `${b.id}.jpg`);
    const still = spawnSync("ffmpeg", ["-nostdin", "-y", "-v", "error", "-ss", ((b.duration * 0.6) / 30).toFixed(3), "-i", out, "-frames:v", "1", "-q:v", "4", poster], { encoding: "utf8" });
    if (still.status !== 0) throw new Error(`ffmpeg could not write the poster for ${b.id}: ${still.stderr}`);
    console.log(`wrote img/primitives/${b.id}.mp4  (${fs.statSync(out).size} bytes) and its poster`);
  }
  fs.rmSync(project, { recursive: true, force: true });
}

// ------------------------------------------------------------------ main

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const mode = process.argv[2] ?? "";
  if (mode === "--render") await render();
  const manifest = buildManifest();
  const text = JSON.stringify(manifest, null, 2) + "\n";
  const issues = problems(manifest);
  if (mode === "--check") {
    const current = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, "utf8").replace(/\r\n/g, "\n") : "";
    if (current !== text) issues.push("packages/docs/primitives.json is stale: run node scripts/build-primitive-gallery.mjs");
    if (issues.length) {
      for (const i of issues) console.error(`primitive gallery: ${i}`);
      process.exit(1);
    }
    console.log(`primitive gallery ok: ${manifest.primitives.length} components, ${EXAMPLES.length} clips`);
  } else {
    fs.writeFileSync(manifestPath, text);
    console.log(`wrote packages/docs/primitives.json (${manifest.primitives.length} components)`);
    for (const i of issues) console.warn(`  warning: ${i}`);
  }
}
