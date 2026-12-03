/**
 * Scene templates.
 *
 * scaffold_scene used to emit a TODO comment and an empty fragment for dom-demo
 * beats, which meant the calling agent had to invent a scene from primitives for
 * every beat in the video. Building one real 20 beat video that way took over two
 * thousand lines of hand written React. Agents edit a working thing far better than
 * they compose one from nothing, so every template here renders on its own with no
 * edits, and the agent's job becomes changing content rather than building structure.
 *
 * Templates only use what `@openvidstudio/core` exports, because that is all a
 * scaffolded project has.
 *
 * Two things encoded here that are easy to get wrong and expensive to discover:
 *
 * 1. Camera scale. The visible area is the stage divided by the camera scale, so at
 *    1.4 only 1371x771 of the 1920x1080 stage is on screen. Panels built at stage
 *    size get cropped at the frame edge with no warning. Constructed scenes
 *    therefore use a gentle push (1.04 to 1.15) and keep content inside a safe box.
 *    STYLE.md's 120-250% rule is about not showing flat full screen screenshots,
 *    which is a capture-beat concern, and capture templates do use it.
 *
 * 2. Real captures get their frame size from the file on disk, not from a guess.
 */

import { MAX_CHANGELOG_ITEMS, type ChangelogData, type ChangelogSource } from "./changelogInfo";
import type { DiffForScene } from "./diffInfo";

export type SceneKind =
  | "real-screenshot"
  | "real-recording"
  | "dom-demo"
  | "higgsfield-clip"
  | "terminal-cast"
  | "existing-asset";

export type TemplateName =
  | "browser-capture"
  | "recording"
  | "terminal"
  | "split-panel"
  | "checklist"
  | "stat"
  | "code"
  | "code-diff"
  | "comparison"
  | "before-after"
  | "cta"
  | "changelog-list"
  | "title"
  | "terminal-cast"
  | "existing-asset";

export interface SceneContext {
  beatId: string;
  componentName: string;
  /** The beat's `visual.description`, used as on-screen copy so the first render says something. */
  description: string;
  /** The beat's narration line, used for the caption. */
  vo: string;
  durationFrames: number;
  /**
   * The composition's frame size, read from the project's openvidstudio.config.json. Every
   * coordinate a template writes (camera centre, frame position, safe width) comes from it, so a
   * 1080x1920 project gets a centred camera and layouts that fit a phone. Defaults to 1920x1080.
   */
  stageWidth?: number;
  stageHeight?: number;
  /** For capture templates. */
  url?: string;
  captureWidth?: number;
  captureHeight?: number;
  /**
   * How a screenshot sits on the stage (#239): "browser" (the default) inside a BrowserFrame window,
   * "none" full-bleed, the capture covering the whole stage under the camera, like a recording.
   */
  captureFrame?: "browser" | "none";
  /**
   * The real recording's own length, in frames at the beat's fps, probed from the file on
   * disk (see scenes/videoDuration.ts). When it's shorter than durationFrames -- almost
   * every beat, since a beat's duration is planned and a recording's is whatever actually
   * happened -- the recording template holds the true last frame for the remainder rather
   * than whatever OffthreadVideo happens to show once asked for a frame past the source's
   * own end. Absent (ffprobe unavailable, or the beat wasn't captured yet) falls back to
   * the old unclamped behaviour.
   */
  recordingDurationFrames?: number;
  /**
   * Real click/hover/fill/select target centers from capture_screenshot/
   * capture_screen_recording's cursor sidecar, already assigned a frame number by
   * scaffold_scene (order-spread across the beat for a still; the sidecar's own real
   * elapsed-time-based atMs for a recording, so the overlay stays in sync with what the
   * video is actually doing). Coordinates are in the CSS-pixel space cursorViewport
   * describes -- the template converts them into its own stage geometry, since only the
   * template knows its own frame/crop math (BrowserFrame's content area for a still,
   * object-fit: cover for a full-bleed recording).
   */
  cursorPoints?: { frame: number; x: number; y: number; click: boolean }[];
  /** The CSS-pixel viewport cursorPoints' x/y were measured in. */
  cursorViewport?: { width: number; height: number };
  /**
   * Serialized TermStep[] for the terminal-cast template, built at scaffold time from
   * the real cast on disk. Inlined rather than fetched at render time for the same
   * reason browser-capture reads pngSize at scaffold time: the artifact already exists
   * by then, and a static scene renders deterministically with no delayRender dance.
   */
  termSteps?: string;
  /** Terminal window title, taken from the recorded command. */
  termTitle?: string;
  /** For existing-asset: the staticFile-relative path and the mandatory credit. */
  assetStaticPath?: string;
  attribution?: string;
  /**
   * For the cta template: the real repo (git remote, falling back to package.json's
   * "repository" field), its license, and a simple language guess -- so RepoCta never
   * ships "your-org"/"your-repo" placeholders for a project that has a real remote.
   */
  repo?: { owner: string; name: string; license?: string; language?: string; isFallback: boolean };
  /**
   * For the before-after template: the two real captures, from public/images/<beatId>-before.png and
   * -after.png, sized from the files on disk. A missing one is left out and the scene draws a labelled
   * placeholder in its place, so the scene renders as it is. `variant` is how they are shown: "wipe" lays
   * the after over the before and sweeps a line across; "split" puts them side by side (stacked in a
   * portrait frame). It comes from the beat's description and is a constant at the top of the scene.
   */
  beforeAfter?: {
    before?: { staticPath: string; width: number; height: number };
    after?: { staticPath: string; width: number; height: number };
    variant: "wipe" | "split";
  };
  /**
   * For the changelog-list template: the release to show (a version, its date and what changed), and where it came
   * from: the changelog input, a changelog.json beside the video, the newest release in CHANGELOG.md, or placeholders.
   */
  changelog?: { data: ChangelogData; source: ChangelogSource };
  /**
   * For the code-diff template: a unified diff read, capped and fitted to the panel (see diffInfo.ts), and where it came
   * from. With no diff the scene shows a small placeholder one.
   */
  codeDiff?: { diff: DiffForScene; source: "input" | "placeholder" };
}

/** The 1920x1080 stage every template was first laid out for. */
const DEFAULT_STAGE_W = 1920;
const DEFAULT_STAGE_H = 1080;

interface Stage {
  w: number;
  h: number;
  /** Taller than wide: content that sits side by side on a landscape stage stacks instead. */
  portrait: boolean;
  /** Content wider than this gets cropped once the camera pushes in: 1560 on a 1920 stage. */
  safeW: number;
}

function stageOf(ctx: SceneContext): Stage {
  const w = ctx.stageWidth ?? DEFAULT_STAGE_W;
  const h = ctx.stageHeight ?? DEFAULT_STAGE_H;
  return { w, h, portrait: h > w, safeW: Math.round(w * 0.8125) };
}

/** A fixed width from the landscape layout, never wider than the safe box of the real stage. */
const fitW = (stage: Stage, landscapeWidth: number) => Math.min(landscapeWidth, stage.safeW);

const HEADER = (beatId: string, template: TemplateName, direction = "") =>
  `// Scene for beat "${beatId}", generated by scaffold_scene from the "${template}" template.
//
// This renders as-is. Edit the copy and the timings; the structure, camera and
// safe-area sizing are already correct.${
    direction ? `
//
// The beat asks for: ${direction.replace(/\s+/g, " ").slice(0, 240)}` : ""
  }`;

/**
 * Heading text.
 *
 * Deliberately not `visual.description`. That field is a stage direction written for
 * whoever builds the scene ("two labelled panels built from this project's tokens"),
 * and putting it on screen reads as instructions leaking into the video. The beat id
 * is short, already names the beat's subject, and title-cases into a usable heading.
 */
function headline(ctx: SceneContext): string {
  const words = ctx.beatId.replace(/[-_]+/g, " ").trim().split(/\s+/);
  const text = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return esc(text || "Untitled beat");
}

/** First sentence of the narration, for supporting copy under a heading. */
function leadLine(ctx: SceneContext, max = 150): string {
  const first = (ctx.vo || "").split(/(?<=[.!?])\s/)[0]?.trim() ?? "";
  const text = first || ctx.description || "";
  return esc(text.length > max ? `${text.slice(0, max - 3).trimEnd()}...` : text);
}

function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ");
}

/** Caption timing: in after the opening settle, out before the cut. */
/**
 * The caption line for a beat, taken from its narration.
 *
 * A caption is not the whole VO line: it is the phrase a viewer reads while hearing it,
 * and a long sentence does not fit on one line at 30px. The old rule was a hard
 * `slice(0, 70)`, which cut mid-word and put "This is their real installer, rec" on screen.
 *
 * So: prefer the first complete sentence when there is one short enough, otherwise cut at
 * the last word boundary that fits. Either way the line on screen is a whole thought, and
 * the rest of the sentence is still spoken.
 *
 * A sentence ends at . ! ? or at the Devanagari danda (U+0964) or double danda (U+0965), which is
 * what Hindi uses instead of a full stop.
 */
export function captionLine(vo: string, max = 82): string {
  const text = vo.trim();
  if (text.length <= max) return text;

  const firstStop = text.search(/[.!?।॥](\s|$)/);
  if (firstStop > 0 && firstStop + 1 <= max) return text.slice(0, firstStop + 1);

  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).replace(/[,;:]$/, "");
}

function captionWindow(frames: number): { at: number; out: number } {
  return { at: Math.round(frames * 0.18), out: Math.max(24, Math.round(frames * 0.82)) };
}

const CAPTION_SPOTS = ["bottom", "top", "right", "left"] as const;

/**
 * Which edge a scaffolded scene's caption sits on.
 *
 * Every scene used to put its caption in the same place, so the card covered the same part of
 * the product in every beat. The spot now comes from a hash of the beat id: different beats land
 * on different edges, and re-scaffolding the same beat gives the same file. It is a starting
 * point; a scene that knows where its product sits should pass `position="auto"` with `avoid`.
 */
function captionPosition(beatId: string): (typeof CAPTION_SPOTS)[number] {
  let h = 2166136261;
  for (let i = 0; i < beatId.length; i++) {
    h ^= beatId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return CAPTION_SPOTS[(h >>> 0) % CAPTION_SPOTS.length];
}

/** Text on a capture has to stay readable through the push: no template goes past this zoom. */
const MAX_CAPTURE_PUSH = 1.6;

/**
 * Builds a <CursorActor> element from real cursor points, already frame-assigned by
 * scaffold_scene, transformed from the CSS-pixel capture viewport into whatever stage
 * coordinate space `toStage` describes. Null when there's nothing to draw, so callers can
 * splice the result straight into a template without an extra existence check at every
 * call site.
 */
function cursorActorJsx(
  points: SceneContext["cursorPoints"],
  viewport: SceneContext["cursorViewport"],
  toStage: (x: number, y: number) => { x: number; y: number },
): string | null {
  if (!points || points.length === 0 || !viewport) return null;
  const path = points
    .map((p) => {
      const s = toStage(p.x, p.y);
      return `{ frame: ${p.frame}, x: ${Math.round(s.x)}, y: ${Math.round(s.y)} }`;
    })
    .join(", ");
  const clicks = points.filter((p) => p.click).map((p) => p.frame);
  return `<CursorActor path={[${path}]} clicks={[${clicks.join(", ")}]} />`;
}

/* ------------------------------------------------------------------ capture */

function browserCapture(ctx: SceneContext): string {
  if (ctx.captureFrame === "none") return browserCaptureFullBleed(ctx);
  const w = ctx.captureWidth ?? 1440;
  const h = ctx.captureHeight ?? 900;
  // BrowserFrame adds a chrome bar above the page.
  //
  // 1200 rather than 1600: the frame has to leave the camera somewhere to go. A 1440x900
  // capture at the old cap produced a 1520x1006 frame, which very nearly fills the
  // 1920x1080 stage, and the camera then pushed to 1.78 anyway. That crops the page at the
  // frame edge with no error at render time, which is precisely what validate_scenes
  // exists to catch, so scaffold_scene was generating scenes its own sibling tool rejected
  // on the single commonest path there is (CAPTURE.md's own default viewport). The push is also
  // capped at MAX_CAPTURE_PUSH: a heavier push on a capture is where the product text gets soft.
  const stage = stageOf(ctx);
  const frameW = Math.min(stage.portrait ? Math.round(stage.w * 0.85) : 1200, w + 80);
  const frameH = Math.round(frameW * (h / w)) + 56;

  // Camera derived from the frame rather than hardcoded. The push-in can only go as far as
  // the point where the frame still fits inside the visible box, on both axes: the visible
  // stage is 1920/scale by 1080/scale, so the binding limit is whichever runs out first.
  const floor2 = (n: number) => Math.floor(n * 100) / 100;
  const maxScale = Math.min(MAX_CAPTURE_PUSH, floor2(stage.w / frameW), floor2(stage.h / frameH));
  const startScale = Math.max(1.02, floor2(maxScale - 0.24));
  const midScale = floor2((startScale + maxScale) / 2);
  const mid = Math.round(ctx.durationFrames * 0.55);
  const cap = captionWindow(ctx.durationFrames);

  // Cursor overlay, in the same stage-space math LEFT/TOP below use, computed here (not in
  // the generated source) because only Node has the real numbers to transform with -- the
  // generated file gets the already-computed pixel positions baked in as literals, same as
  // FRAME_W/FRAME_H themselves. Scale is against cursorViewport (the CSS-pixel viewport the
  // points were measured in), never against w/h (the capture PNG's raw pixel dimensions,
  // which are deviceScaleFactor times larger) -- using the PNG's pixel size here would
  // silently misplace every point by exactly deviceScaleFactor.
  const left = (stage.w - frameW) / 2;
  const top = (stage.h - frameH) / 2;
  const cx = Math.round(stage.w / 2);
  const cy = Math.round(stage.h / 2);
  const cursorJsx = ctx.cursorViewport
    ? cursorActorJsx(ctx.cursorPoints, ctx.cursorViewport, (x, y) => ({
        x: left + x * (frameW / ctx.cursorViewport!.width),
        y: top + 56 + y * ((frameH - 56) / ctx.cursorViewport!.height),
      }))
    : null;
  const coreImports = ["CinematicScene", "Layer", "BrowserFrame", "Caption", "E"];
  if (cursorJsx) coreImports.push("CursorActor");

  return `${HEADER(ctx.beatId, "browser-capture", ctx.description)}
//
// Frame size comes from the real capture on disk (${w}x${h}), not a guess, so the
// page is not letterboxed or stretched. Camera sits inside the UI and keeps moving.
${cursorJsx ? "//\n// Cursor path is real: measured from each interaction's DOM target during capture, not\n// hand-picked. Re-run scaffold_scene with overwrite: true after re-capturing to refresh it.\n" : ""}
import React from "react";
import { Img, staticFile } from "remotion";
import { ${coreImports.join(", ")} } from "@openvidstudio/core";

const FRAME_W = ${frameW};
const FRAME_H = ${frameH};
const LEFT = (${stage.w} - FRAME_W) / 2;
const TOP = (${stage.h} - FRAME_H) / 2;

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
      camera={[
        { frame: 0, x: ${cx}, y: ${cy - 70}, scale: ${startScale}, rotZ: -0.3 },
        { frame: ${mid}, x: ${cx}, y: ${cy + 20}, scale: ${midScale}, rotZ: 0.2, easing: E.cinematic },
        { frame: ${ctx.durationFrames}, x: ${cx + 25}, y: ${cy + 80}, scale: ${maxScale}, rotZ: 0.4, easing: E.drift },
      ]}
      overlay={<Caption text="${esc(captionLine(ctx.vo))}" at={${cap.at}} out={${cap.out}} fontSize={30} position="${captionPosition(ctx.beatId)}" />}
    >
      <Layer depth={0}>
        <div style={{ position: "absolute", left: LEFT, top: TOP }}>
          <BrowserFrame url="${esc(ctx.url ?? "localhost:3000")}" width={FRAME_W} height={FRAME_H}>
            <Img
              src={staticFile("images/${ctx.beatId}.png")}
              style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }}
            />
          </BrowserFrame>
        </div>
        ${cursorJsx ?? ""}
      </Layer>
    </CinematicScene>
  );
};
`;
}

/**
 * A screenshot with no window around it (#239): the capture covers the whole stage, top aligned, and
 * the camera pushes in from the full frame. For a video of a real site that should fill the frame,
 * which the default BrowserFrame window does not. The capture is scaled up to cover, so a 2x capture
 * keeps the text sharp; the push is held to MAX_CAPTURE_PUSH for the same reason as the window version.
 */
function browserCaptureFullBleed(ctx: SceneContext): string {
  const w = ctx.captureWidth ?? 1440;
  const h = ctx.captureHeight ?? 900;
  const stage = stageOf(ctx);
  const cx = Math.round(stage.w / 2);
  const cy = Math.round(stage.h / 2);
  const end = Math.min(MAX_CAPTURE_PUSH, 1.12);
  const mid = Math.round(ctx.durationFrames * 0.55);
  const cap = captionWindow(ctx.durationFrames);
  // Drift down the page as the camera pushes, never past what a push of this size keeps on screen.
  const drift = Math.round((stage.h / 2) * (1 - 1 / end) * 0.8);

  const cursorJsx = ctx.cursorViewport
    ? (() => {
        const vw = ctx.cursorViewport!.width;
        const vh = ctx.cursorViewport!.height;
        // object-fit: cover, top aligned: scale to cover both axes, centre horizontally, top at 0.
        const scale = Math.max(stage.w / vw, stage.h / vh);
        const offsetX = (stage.w - vw * scale) / 2;
        return cursorActorJsx(ctx.cursorPoints, ctx.cursorViewport, (x, y) => ({ x: offsetX + x * scale, y: y * scale }));
      })()
    : null;
  const coreImports = ["CinematicScene", "Layer", "Caption", "E"];
  if (cursorJsx) coreImports.push("CursorActor");

  return `${HEADER(ctx.beatId, "browser-capture", ctx.description)}
//
// Full-bleed (frame: "none"): the real capture (${w}x${h}) covers the whole stage, top aligned,
// with no browser window around it, and the camera pushes in from the full frame. For a window,
// re-run scaffold_scene with frame: "browser" (the default).
${cursorJsx ? "//\n// Cursor path is real: measured from each interaction's DOM target during capture.\n" : ""}
import React from "react";
import { Img, staticFile } from "remotion";
import { ${coreImports.join(", ")} } from "@openvidstudio/core";

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
      camera={[
        { frame: 0, x: ${cx}, y: ${cy}, scale: 1 },
        { frame: ${mid}, x: ${cx}, y: ${cy + Math.round(drift / 2)}, scale: ${Math.round(((1 + end) / 2) * 100) / 100}, easing: E.cinematic },
        { frame: ${ctx.durationFrames}, x: ${cx}, y: ${cy + drift}, scale: ${end}, easing: E.drift },
      ]}
      overlay={<Caption text="${esc(captionLine(ctx.vo))}" at={${cap.at}} out={${cap.out}} fontSize={30} position="${captionPosition(ctx.beatId)}" />}
    >
      <Layer depth={0}>
        <Img
          src={staticFile("images/${ctx.beatId}.png")}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }}
        />
        ${cursorJsx ?? ""}
      </Layer>
    </CinematicScene>
  );
};
`;
}

function recording(ctx: SceneContext, higgsfield: boolean): string {
  const note = higgsfield
    ? `// The asset comes from import_higgsfield_clip. Composited as a bare Layer and
// OffthreadVideo, never a BrowserFrame: an AI generated clip must not carry the
// visual signature of real captured UI (STYLE.md's provenance rule).`
    : `// Composited as a bare Layer and OffthreadVideo, per STYLE.md's convention for
// recordings. The camera moves over the recording exactly as it would over a still.`;
  const cap = captionWindow(ctx.durationFrames);
  const stage = stageOf(ctx);
  const cx = Math.round(stage.w / 2);
  const cy = Math.round(stage.h / 2);
  const holdFrames = ctx.recordingDurationFrames;
  // A beat's duration is planned; a recording's is whatever the real interaction actually
  // took. When the two differ (almost always) and OffthreadVideo is simply asked to keep
  // playing past the source's own end, what lands on screen for the remainder is whatever
  // frame Remotion happens to have, not deliberately the final one. Freeze pins playback at
  // the last real frame instead, so a beat that runs long past its recording holds on the
  // product's actual end state rather than an arbitrary mid-point.
  const videoTag = holdFrames
    ? `<Freeze frame={Math.min(useCurrentFrame(), ${holdFrames - 1})}>
          <OffthreadVideo
            src={staticFile("video/${ctx.beatId}.mp4")}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </Freeze>`
    : `<OffthreadVideo
          src={staticFile("video/${ctx.beatId}.mp4")}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />`;
  const remotionImports = holdFrames
    ? `import { Freeze, OffthreadVideo, staticFile, useCurrentFrame } from "remotion";`
    : `import { OffthreadVideo, staticFile } from "remotion";`;
  const holdNote = holdFrames
    ? `//
// The real recording is ${holdFrames} frames; this beat is ${ctx.durationFrames}. Frame is
// clamped to the recording's own last frame (Remotion's documented pattern for holding a
// video's end state) rather than left to play past the source, which is whatever frame
// OffthreadVideo happens to have at that point, not deliberately the final one. Re-run
// scaffold_scene with overwrite: true if the recording is re-captured at a different length.`
    : "";

  // The video fills the full 1920x1080 stage at objectFit: cover (Layer depth={0} is
  // position: absolute, inset: 0 over the whole stage), so the cursor transform is
  // standard CSS object-fit: cover math -- scale to cover both axes, then center-crop --
  // against cursorViewport (the CSS-pixel viewport the points were measured in), not
  // against any pixel dimension of the encoded mp4 itself.
  const cursorJsx = ctx.cursorViewport
    ? (() => {
        const vw = ctx.cursorViewport!.width;
        const vh = ctx.cursorViewport!.height;
        const scale = Math.max(stage.w / vw, stage.h / vh);
        const offsetX = (stage.w - vw * scale) / 2;
        const offsetY = (stage.h - vh * scale) / 2;
        return cursorActorJsx(ctx.cursorPoints, ctx.cursorViewport, (x, y) => ({
          x: offsetX + x * scale,
          y: offsetY + y * scale,
        }));
      })()
    : null;
  const coreImports = ["CinematicScene", "Layer", "Caption", "E"];
  if (cursorJsx) coreImports.push("CursorActor");
  const cursorNote = cursorJsx
    ? "//\n// Cursor path is real: measured from each interaction's DOM target during capture, timed\n" +
      "// to when it actually happened in this recording (not evenly spread), so it stays in sync\n" +
      "// with the video. Re-run scaffold_scene with overwrite: true after re-capturing to refresh it.\n"
    : "";

  return `${HEADER(ctx.beatId, "recording", ctx.description)}
//
${note}
${holdFrames ? `${holdNote}\n` : ""}${cursorNote}
import React from "react";
${remotionImports}
import { ${coreImports.join(", ")} } from "@openvidstudio/core";

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
      camera={[
        { frame: 0, x: ${cx}, y: ${cy - 20}, scale: 1.28, rotZ: 0.4 },
        { frame: ${ctx.durationFrames}, x: ${cx}, y: ${cy + 20}, scale: 1.5, rotZ: -0.3, easing: E.drift },
      ]}
      overlay={<Caption text="${esc(captionLine(ctx.vo))}" at={${cap.at}} out={${cap.out}} fontSize={30} position="${captionPosition(ctx.beatId)}" />}
    >
      <Layer depth={0}>
        ${videoTag}
        ${cursorJsx ?? ""}
      </Layer>
    </CinematicScene>
  );
};
`;
}

/* ------------------------------------------------------------- constructed */

const SAFE_WRAP = (stage: Stage, inner: string) => `      <Layer depth={0}>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0 ${Math.round((stage.w - stage.safeW) / 2)}px",
          }}
        >
${inner}
        </div>
      </Layer>`;

const GENTLE_CAMERA = (stage: Stage, frames: number, a = 1.04, b = 1.15) => `      camera={[
        { frame: 0, x: ${Math.round(stage.w / 2)}, y: ${Math.round(stage.h / 2)}, scale: ${a}, rotZ: -0.4 },
        { frame: ${frames}, x: ${Math.round(stage.w / 2)}, y: ${Math.round(stage.h / 2) + 8}, scale: ${b}, rotZ: 0.35, easing: E.drift },
      ]}`;

function terminal(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  return `${HEADER(ctx.beatId, "terminal", ctx.description)}

import React from "react";
import { CinematicScene, Layer, TerminalReplay, color, E } from "@openvidstudio/core";

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames, 1.05, 1.16)}
    >
${SAFE_WRAP(stage, `          <TerminalReplay
            title="Project"
            width={${fitW(stage, 1400)}}
            fontSize={27}
            cps={24}
            steps={[
              { type: "cmd", text: "echo replace me with the real command" },
              {
                type: "out",
                lines: [
                  { text: "replace with the real output", color: color.textSecondary },
                  { text: "done", color: color.success, glow: true },
                ],
              },
            ]}
          />`)}
    </CinematicScene>
  );
};
`;
}

/**
 * Replays a real recorded session captured by capture_terminal.
 *
 * The steps are inlined rather than loaded at render time. capture_terminal always runs
 * before scaffold_scene, so the cast exists on disk by now, and baking it in keeps the
 * scene a pure function of its props: no fetch, no delayRender, and the same frame
 * every render. stderr keeps its own colour so a real error in a real run stays legible
 * as an error rather than blending into the output.
 */
function terminalCast(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  const cap = captionWindow(ctx.durationFrames);
  return `${HEADER(ctx.beatId, "terminal-cast", ctx.description)}
//
// Steps below are the REAL recorded session from public/terminal/${ctx.beatId}.json,
// with the original inter-chunk timing preserved as pause steps. Re-run
// capture_terminal and re-scaffold to refresh them; editing them by hand makes the
// video stop matching the recording.

import React from "react";
import { CinematicScene, Layer, TerminalReplay, Caption, color, E } from "@openvidstudio/core";

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames, 1.05, 1.16)}
      overlay={<Caption text="${esc(captionLine(ctx.vo))}" at={${cap.at}} out={${cap.out}} fontSize={30} position="${captionPosition(ctx.beatId)}" />}
    >
${SAFE_WRAP(stage, `          <TerminalReplay
            title="${esc(ctx.termTitle ?? "terminal")}"
            width={${fitW(stage, 1560)}}
            fontSize={30}
            cps={34}
            steps={${ctx.termSteps ?? "[]"}}
          />`)}
    </CinematicScene>
  );
};
`;
}

/**
 * Shows a real asset the project already published, which this pipeline did not capture.
 *
 * The credit is rendered for the beat's whole duration, not flashed. validate_beats makes
 * `attribution` mandatory precisely so this can be on screen; a borrowed frame without a
 * visible source reads to a viewer as a capture of the running product, which is the one
 * thing the honesty rules exist to prevent.
 */
function existingAsset(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  const w = ctx.captureWidth ?? 1440;
  const h = ctx.captureHeight ?? 900;
  const frameW = Math.min(stage.portrait ? Math.round(stage.w * 0.85) : 1500, w);
  const frameH = Math.round(frameW * (h / w));
  const cap = captionWindow(ctx.durationFrames);
  return `${HEADER(ctx.beatId, "existing-asset", ctx.description)}
//
// This frame was NOT captured by this pipeline. It is an asset the project already
// publishes, sized from the real file on disk (${w}x${h}). The credit below is
// required, not decorative: it is what keeps a borrowed frame honest on screen.

import React from "react";
import { Img, staticFile } from "remotion";
import { CinematicScene, Layer, Caption, color, font, radius, E } from "@openvidstudio/core";

const FRAME_W = ${frameW};
const FRAME_H = ${frameH};
const LEFT = (${stage.w} - FRAME_W) / 2;
const TOP = (${stage.h} - FRAME_H) / 2;

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames, 1.03, 1.12)}
      overlay={<Caption text="${esc(captionLine(ctx.vo))}" at={${cap.at}} out={${cap.out}} fontSize={30} position="${captionPosition(ctx.beatId)}" />}
    >
      <Layer depth={0}>
        <div style={{ position: "absolute", left: LEFT, top: TOP, width: FRAME_W }}>
          <Img
            src={staticFile("${esc(ctx.assetStaticPath ?? `images/${ctx.beatId}.png`)}")}
            style={{ width: FRAME_W, height: FRAME_H, objectFit: "contain", borderRadius: radius.card }}
          />
          <div
            style={{
              marginTop: 14,
              fontFamily: font.mono,
              fontSize: 20,
              letterSpacing: 0.4,
              color: color.textSecondary,
              textAlign: "right",
            }}
          >
            ${esc(ctx.attribution ?? "source not stated")}
          </div>
        </div>
      </Layer>
    </CinematicScene>
  );
};
`;
}

function splitPanel(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  return `${HEADER(ctx.beatId, "split-panel", ctx.description)}

import React from "react";
import { CinematicScene, Layer, color, radius, panelShadow, monoStack, uiStack, E } from "@openvidstudio/core";


export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames)}
    >
${SAFE_WRAP(stage, `          <div style={{ display: "flex", ${stage.portrait ? 'flexDirection: "column", ' : ""}alignItems: "center", gap: ${stage.portrait ? 48 : 72}, width: "100%" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 20, flex: "${stage.portrait ? "0 0 auto" : "0 0 560px"}"${stage.portrait ? ", width: \"100%\"" : ""} }}>
              <span style={{ fontFamily: monoStack(), fontSize: 20, letterSpacing: 4, textTransform: "uppercase", color: color.accent }}>
                ${esc(ctx.beatId.replace(/[-_]/g, " "))}
              </span>
              <h2 style={{ margin: 0, fontFamily: monoStack(), fontSize: 60, fontWeight: 700, lineHeight: 1.1, color: color.textPrimary }}>
                ${headline(ctx)}
              </h2>
              <p style={{ margin: 0, fontFamily: uiStack(), fontSize: 26, lineHeight: 1.5, color: color.textSecondary }}>
                ${leadLine(ctx, 150)}
              </p>
            </div>
            <div
              style={{
                flex: 1,${stage.portrait ? "\n                width: \"100%\"," : ""}
                minHeight: 460,
                borderRadius: radius.window,
                background: "#10141D",
                border: \`1px solid \${color.panelBorder}\`,
                boxShadow: panelShadow(true),
                padding: 30,
                fontFamily: uiStack(),
                fontSize: 26,
                color: color.textSecondary,
              }}
            >
              ${leadLine(ctx, 180)}
            </div>
          </div>`)}
    </CinematicScene>
  );
};
`;
}

function checklist(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  const step = Math.max(20, Math.floor(ctx.durationFrames / 6));
  return `${HEADER(ctx.beatId, "checklist", ctx.description)}

import React from "react";
import { CinematicScene, Layer, ChecklistPanel, E } from "@openvidstudio/core";

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames)}
    >
${SAFE_WRAP(stage, `          <ChecklistPanel
            title="${headline(ctx)}"
            width={${fitW(stage, 860)}}
            fontSize={27}
            items={[
              { label: "First item", flipAt: ${step} },
              { label: "Second item", flipAt: ${step * 2} },
              { label: "Third item", flipAt: ${step * 3} },
              { label: "Fourth item", flipAt: ${step * 4} },
            ]}
          />`)}
    </CinematicScene>
  );
};
`;
}

function stat(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  return `${HEADER(ctx.beatId, "stat", ctx.description)}

import React from "react";
import { CinematicScene, Layer, color, glow, monoStack, E } from "@openvidstudio/core";


export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames, 1.06, 1.18)}
    >
${SAFE_WRAP(stage, `          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 24 }}>
            <span style={{ fontFamily: monoStack(), fontSize: 190, fontWeight: 700, lineHeight: 1, color: color.accent, ...glow(color.accent, 0.8) }}>
              0
            </span>
            <span style={{ fontFamily: monoStack(), fontSize: 34, color: color.textSecondary, textAlign: "center", maxWidth: ${fitW(stage, 900)} }}>
              ${headline(ctx)}
            </span>
          </div>`)}
    </CinematicScene>
  );
};
`;
}

function code(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  return `${HEADER(ctx.beatId, "code", ctx.description)}

import React from "react";
import { CinematicScene, Layer, CodePanel, E } from "@openvidstudio/core";

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames)}
    >
${SAFE_WRAP(stage, `          <CodePanel
            title="${esc(ctx.beatId)}"
            width={${fitW(stage, 1000)}}
            height={560}
            fontSize={24}
            highlight={[1]}
            lines={[
              [{ t: "{", c: "plain" }],
              [{ t: "  \\"replace\\"", c: "str" }, { t: ": ", c: "plain" }, { t: "\\"me\\"", c: "str" }],
              [{ t: "}", c: "plain" }],
            ]}
          />`)}
    </CinematicScene>
  );
};
`;
}

/**
 * A unified diff with its changed lines highlighted, in the code panel the code template uses.
 *
 * Added lines are tinted in the success token with a +, removed lines in the danger token with a -, and unchanged lines are
 * left plain, so the change reads at a glance. The panel is core's CodePanel, given `marks`, so the look follows the
 * brand and nothing here is a literal colour. A diff longer than the panel scrolls through, on the beat's own timing; a
 * line wider than the panel is cut with an ellipsis, because a clipped line reads as a bug. In a portrait frame the panel
 * is as wide as the safe box and much taller, so a diff that would be cramped side by side has room.
 */
function codeDiff(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  const d = ctx.codeDiff?.diff;
  const fontSize = 22;
  const width = fitW(stage, 1200);
  const height = stage.portrait ? 1000 : 560;
  const lineH = fontSize * 1.65;
  // The code body's height: the panel minus the 48px title bar, with a 0.7em pad above and below.
  const bodyH = height - 48 - fontSize * 0.7 * 2;
  const visible = Math.max(1, Math.floor(bodyH / lineH));
  const total = d?.lines.length ?? 0;
  const overflow = Math.max(0, total - visible);
  const maxScroll = Math.round(overflow * lineH + (overflow > 0 ? fontSize * 0.7 : 0));
  const start = Math.round(ctx.durationFrames * 0.25);
  const end = Math.round(ctx.durationFrames * 0.85);
  const lines = (d?.lines ?? []).map((l) => [{ t: l.text, c: l.kind === "hunk" || l.kind === "file" ? "cm" : "plain" }]);
  const marks = (d?.lines ?? []).map((l) => (l.kind === "add" ? "add" : l.kind === "remove" ? "remove" : null));
  const stats = d ? `+${d.added} -${d.removed}` : "";
  const title = d ? `${d.title}   ${stats}` : "diff";
  const lit = (v: unknown) => JSON.stringify(v);
  const more = d && d.hidden > 0 ? `\n// ${d.hidden} more line(s) of the diff were cut: the first 60 are shown.` : "";
  return `${HEADER(ctx.beatId, "code-diff", ctx.description)}
//
// ${ctx.codeDiff?.source === "input" ? "From the diff input" : "No diff was given, so this shows a placeholder one. Pass `diff` (a unified diff) to scaffold_scene"}; edit LINES and MARKS to change it, or re-run scaffold_scene with overwrite: true.
// A + line is tinted in the success token, a - line in the danger token; the rest are unchanged context.${more}

import React from "react";
import { useCurrentFrame } from "remotion";
import { CinematicScene, Layer, CodePanel, tween, E } from "@openvidstudio/core";
import type { CodeLine, DiffMark } from "@openvidstudio/core";

const LINES: CodeLine[] = ${lit(lines)};

const MARKS: (DiffMark | null)[] = ${lit(marks)};

// ${visible} lines fit the panel. A longer diff scrolls through, from ${start} to ${end}.
const MAX_SCROLL = ${maxScroll};

export const ${ctx.componentName}: React.FC = () => {
  const frame = useCurrentFrame();
  const scroll = MAX_SCROLL > 0 ? tween(frame, [${start}, ${end}], [0, MAX_SCROLL], E.cinematic) : 0;
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames)}
    >
${SAFE_WRAP(stage, `          <CodePanel
            title=${lit(title)}
            width={${width}}
            height={${height}}
            fontSize={${fontSize}}
            lines={LINES}
            marks={MARKS}
            scroll={scroll}
          />`)}
    </CinematicScene>
  );
};
`;
}

function comparison(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  return `${HEADER(ctx.beatId, "comparison", ctx.description)}

import React from "react";
import { CinematicScene, Layer, color, radius, panelShadow, monoStack, uiStack, E } from "@openvidstudio/core";


const Side: React.FC<{ tag: string; title: string; accent: string; body: string }> = ({
  tag, title, accent, body,
}) => (
  <div
    style={{
      flex: 1,
      borderRadius: radius.window,
      background: "#10141D",
      border: \`1px solid \${accent}55\`,
      boxShadow: panelShadow(true),
      padding: 34,
      display: "flex",
      flexDirection: "column",
      gap: 16,
    }}
  >
    <span style={{ fontFamily: monoStack(), fontSize: 20, color: accent }}>{tag}</span>
    <span style={{ fontFamily: monoStack(), fontSize: 34, color: color.textPrimary }}>{title}</span>
    <span style={{ fontFamily: uiStack(), fontSize: 26, lineHeight: 1.45, color: color.textSecondary }}>{body}</span>
  </div>
);

export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames)}
    >
${SAFE_WRAP(stage, `          <div style={{ display: "flex", ${stage.portrait ? 'flexDirection: "column", ' : ""}gap: ${stage.portrait ? 32 : 44}, width: "100%", alignItems: "stretch" }}>
            <Side tag="option one" title="Replace me" accent={color.danger} body="Replace with the first option" />
            <Side tag="option two" title="Replace me" accent={color.accent} body="${leadLine(ctx, 110)}" />
          </div>`)}
    </CinematicScene>
  );
};
`;
}

/**
 * Two captures of the same screen, before and after a change, for a visual-change beat.
 *
 * "wipe" lays the after over the before and sweeps a line left to right, so the eye is shown exactly what
 * moved; "split" puts them side by side (stacked in a portrait frame, where side by side would be two
 * thumbnails). Both are in the one scene file behind a `MODE` constant, so changing the look is one word.
 * The frame is sized from the real capture, the same as browser-capture, and a capture that is not on disk
 * yet is a labelled placeholder rather than a broken image, so the scene always renders.
 */
function beforeAfter(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  const ba = ctx.beforeAfter ?? { variant: "wipe" as const };
  const ref = ba.before ?? ba.after;
  const w = ref?.width ?? 1440;
  const h = ref?.height ?? 900;
  const aspect = h / w;
  // The wipe is one frame; the split is two. A landscape split shares the safe width, a portrait one stacks.
  const wipeW = Math.min(stage.portrait ? Math.round(stage.w * 0.85) : 1200, Math.max(w, 640));
  const gap = 48;
  const splitW = stage.portrait ? Math.round(stage.w * 0.85) : Math.floor((stage.safeW - gap) / 2);
  const cap = captionWindow(ctx.durationFrames);
  const start = Math.round(ctx.durationFrames * 0.3);
  const end = Math.round(ctx.durationFrames * 0.72);
  const asset = (a: { staticPath: string } | undefined, label: string) =>
    a ? `<Img src={staticFile("${esc(a.staticPath)}")} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }} />` : `<Placeholder label="${label}" />`;
  return `${HEADER(ctx.beatId, "before-after", ctx.description)}
//
// Two captures of the same screen. Capture them with capture_screenshot, beatId "${ctx.beatId}-before" and
// "${ctx.beatId}-after", so they land at public/images/${ctx.beatId}-before.png and -after.png, then re-run
// scaffold_scene with overwrite: true to size the frame from them. A capture that is missing shows a
// labelled placeholder, so this renders as it is.
//
// MODE is the look: "wipe" sweeps the after over the before, "split" shows them side by side${stage.portrait ? " (stacked, in this portrait frame)" : ""}.

import React from "react";
import { Img, staticFile, useCurrentFrame } from "remotion";
import { CinematicScene, Layer, Caption, Pill, color, radius, panelShadow, monoStack, tween, E } from "@openvidstudio/core";

const MODE: "wipe" | "split" = "${ba.variant}";

const WIPE_W = ${wipeW};
const WIPE_H = ${Math.round(wipeW * aspect)};
const SPLIT_W = ${splitW};
const SPLIT_H = ${Math.round(splitW * aspect)};
const GAP = ${gap};

const Placeholder: React.FC<{ label: string }> = ({ label }) => (
  <div
    style={{
      width: "100%",
      height: "100%",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      background: color.panel,
      color: color.textSecondary,
      fontFamily: monoStack(),
      fontSize: 30,
    }}
  >
    capture the {label} here
  </div>
);

const Frame: React.FC<{ width: number; height: number; children: React.ReactNode }> = ({ width, height, children }) => (
  <div
    style={{
      position: "relative",
      width,
      height,
      overflow: "hidden",
      borderRadius: radius.window,
      border: \`1px solid \${color.panelBorder}\`,
      boxShadow: panelShadow(true),
      background: color.panel,
    }}
  >
    {children}
  </div>
);

export const ${ctx.componentName}: React.FC = () => {
  const frame = useCurrentFrame();
  // How much of the after is showing, as a percentage of the frame's width, left to right.
  const shown = tween(frame, [${start}, ${end}], [0, 100], E.cinematic);
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames, 1.03, 1.1)}
      overlay={<Caption text="${esc(captionLine(ctx.vo))}" at={${cap.at}} out={${cap.out}} fontSize={30} position="${captionPosition(ctx.beatId)}" />}
    >
      <Layer depth={0}>
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          {MODE === "wipe" ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 28 }}>
              <div style={{ display: "flex", width: WIPE_W, justifyContent: "space-between" }}>
                <Pill color={color.danger} size={24}>Before</Pill>
                <Pill color={color.success} size={24}>After</Pill>
              </div>
              <Frame width={WIPE_W} height={WIPE_H}>
                <div style={{ position: "absolute", inset: 0 }}>${asset(ba.before, "before")}</div>
                <div style={{ position: "absolute", inset: 0, clipPath: \`inset(0 \${100 - shown}% 0 0)\` }}>${asset(ba.after, "after")}</div>
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: \`\${shown}%\`,
                    width: 4,
                    marginLeft: -2,
                    background: color.accent,
                    boxShadow: \`0 0 24px \${color.accent}\`,
                    opacity: shown > 0 && shown < 100 ? 1 : 0,
                  }}
                />
              </Frame>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "${stage.portrait ? "column" : "row"}", alignItems: "center", gap: GAP }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 20 }}>
                <Pill color={color.danger} size={24}>Before</Pill>
                <Frame width={SPLIT_W} height={SPLIT_H}>${asset(ba.before, "before")}</Frame>
              </div>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 20 }}>
                <Pill color={color.success} size={24}>After</Pill>
                <Frame width={SPLIT_W} height={SPLIT_H}>${asset(ba.after, "after")}</Frame>
              </div>
            </div>
          )}
        </div>
      </Layer>
    </CinematicScene>
  );
};
`;
}

function cta(ctx: SceneContext): string {
  const owner = ctx.repo?.owner ?? "your-org";
  const name = ctx.repo?.name ?? "your-repo";
  const chips = [ctx.repo?.language ?? "code", ctx.repo?.license ?? "source available"];
  return `${HEADER(ctx.beatId, "cta", ctx.description)}
//
// RepoCta ships without a star action by default, per OVERVIEW.md.
${
    ctx.repo && !ctx.repo.isFallback
      ? "//\n// owner/name/chips read from the real git remote (or package.json's \"repository\" field) and\n" +
        "// package.json's \"license\" field -- re-run scaffold_scene with overwrite: true if either changes.\n"
      : "//\n// No git remote or package.json \"repository\" field found, so this still ships the your-org/\n" +
        "// your-repo placeholders. Fix package.json or the remote, then re-run with overwrite: true.\n"
  }
import React from "react";
import { RepoCta } from "@openvidstudio/core";

export const ${ctx.componentName}: React.FC = () => {
  return (
    <RepoCta
      owner="${owner}"
      name="${name}"
      description="${leadLine(ctx, 110)}"
      chips={${JSON.stringify(chips)}}
      titleText="${headline(ctx)}"
      durationInFrames={${ctx.durationFrames}}
    />
  );
};
`;
}

/**
 * A "what's new" beat: a version and the lines of what changed, revealed one by one.
 *
 * The release is baked into the scene as a literal object (RELEASE) from structured input, the way cta bakes in the
 * repo: no fetch and no delayRender at render time, and the file is a pure function of its constants. Edit RELEASE to
 * change the copy. Each line carries a tag (added, changed, fixed...) in the token colours. More lines than fit in a
 * beat are cut to the first few with an "and N more" line, because a list nobody can read in the time is not "what's
 * new", it is a wall of text.
 */
function changelogList(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  const found = ctx.changelog ?? { data: { version: "1.0.0", items: [{ text: "Replace with the first change", kind: "added" as const }] }, source: "placeholder" as const };
  const shown = found.data.items.slice(0, MAX_CHANGELOG_ITEMS);
  const more = found.data.items.length - shown.length;
  const release = { version: found.data.version, ...(found.data.date ? { date: found.data.date } : {}), items: shown, ...(more > 0 ? { more } : {}) };
  const step = Math.max(8, Math.floor((ctx.durationFrames * 0.6) / Math.max(1, shown.length)));
  const sourceNote =
    found.source === "placeholder"
      ? "No release was given and there is no changelog.json or CHANGELOG.md, so these are placeholders. Pass `changelog` to scaffold_scene, or put a changelog.json in the video folder."
      : found.source === "input"
        ? "From the changelog input."
        : `From ${found.source}.`;
  return `${HEADER(ctx.beatId, "changelog-list", ctx.description)}
//
// ${sourceNote}
// Edit RELEASE to change the copy: a version, an optional date, and items of { text, kind } where kind is
// added, changed, fixed, removed, deprecated or security. Re-run scaffold_scene with overwrite: true to refresh it.

import React from "react";
import { useCurrentFrame } from "remotion";
import { CinematicScene, Layer, Pill, color, radius, panelShadow, monoStack, uiStack, tween, E } from "@openvidstudio/core";

type Kind = "added" | "changed" | "fixed" | "removed" | "deprecated" | "security";

const RELEASE: { version: string; date?: string; items: { text: string; kind?: Kind }[]; more?: number } = ${JSON.stringify(release, null, 2).replace(/\n/g, "\n")};

const STEP = ${step};

export const ${ctx.componentName}: React.FC = () => {
  const frame = useCurrentFrame();
  // Read now, not at module scope: extract_brand's palette is applied before a scene renders.
  const tag: Record<Kind, string> = {
    added: color.success,
    changed: color.accent,
    fixed: color.warn,
    removed: color.danger,
    deprecated: color.textSecondary,
    security: color.danger,
  };
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames, 1.04, 1.12)}
    >
${SAFE_WRAP(stage, `          <div
            style={{
              width: ${fitW(stage, 1100)},
              boxSizing: "border-box",
              borderRadius: radius.window,
              background: color.panel,
              border: \`1px solid \${color.panelBorder}\`,
              boxShadow: panelShadow(true),
              padding: "40px 44px",
              display: "flex",
              flexDirection: "column",
              gap: 26,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <Pill color={color.accent} size={28}>{\`v\${RELEASE.version}\`}</Pill>
              {RELEASE.date ? (
                <span style={{ fontFamily: monoStack(), fontSize: 26, color: color.textSecondary }}>{RELEASE.date}</span>
              ) : null}
            </div>
            {RELEASE.items.map((item, i) => {
              const d = 14 + i * STEP;
              const p = tween(frame, [d, d + 10], [0, 1], E.snap);
              return (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 22,
                    clipPath: \`inset(0 \${(1 - p) * 100}% 0 0)\`,
                    transform: \`translateY(\${(1 - p) * 14}px)\`,
                  }}
                >
                  {item.kind ? (
                    <Pill color={tag[item.kind]} size={22} style={{ minWidth: 118, justifyContent: "center" }}>{item.kind}</Pill>
                  ) : null}
                  <span style={{ fontFamily: uiStack(), fontSize: 34, lineHeight: 1.25, color: color.textPrimary }}>{item.text}</span>
                </div>
              );
            })}
            {RELEASE.more ? (
              <span style={{ fontFamily: monoStack(), fontSize: 26, color: color.textSecondary }}>{\`and \${RELEASE.more} more\`}</span>
            ) : null}
          </div>`)}
    </CinematicScene>
  );
};
`;
}

function title(ctx: SceneContext): string {
  const stage = stageOf(ctx);
  return `${HEADER(ctx.beatId, "title", ctx.description)}

import React from "react";
import { CinematicScene, Layer, color, monoStack, uiStack, E } from "@openvidstudio/core";


export const ${ctx.componentName}: React.FC = () => {
  return (
    <CinematicScene
${GENTLE_CAMERA(stage, ctx.durationFrames, 1.05, 1.17)}
    >
${SAFE_WRAP(stage, `          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 28, textAlign: "center" }}>
            <h2 style={{ margin: 0, fontFamily: monoStack(), fontSize: 72, fontWeight: 700, lineHeight: 1.1, color: color.textPrimary, maxWidth: ${fitW(stage, 1300)} }}>
              ${headline(ctx)}
            </h2>
            <p style={{ margin: 0, fontFamily: uiStack(), fontSize: 30, lineHeight: 1.5, color: color.textSecondary, maxWidth: ${fitW(stage, 1000)} }}>
              ${leadLine(ctx, 160)}
            </p>
          </div>`)}
    </CinematicScene>
  );
};
`;
}

/* -------------------------------------------------------------- selection */

const KEYWORDS: [RegExp, TemplateName][] = [
  [/\bterminal|command|shell|cli\b|npm |npx |install|clone|build\b/i, "terminal"],
  [/\bchecklist|requirement|prereq|steps?\b|tick|verify\b/i, "checklist"],
  [/\bdiff\b|\bpatch\b|pull request|code change/i, "code-diff"],
  [/\bconfig|json|code panel|snippet|mcp\.json|package\.json\b/i, "code"],
  [/\bbefore\b.*\bafter\b|\bbefore\/after\b|\bwipe\b|\bredesign|\bold (ui|design|version)\b/i, "before-after"],
  [/\bversus|vs\.?\b|compare|comparison|two (options|panels|tiers)|either\b/i, "comparison"],
  [/\bchangelog|release notes|what'?s new|new in v?\d|changes in v?\d/i, "changelog-list"],
  [/\bcta|call to action|repo|github|star\b/i, "cta"],
  [/\bstat|number|percent|count|figure|\$\d/i, "stat"],
  [/\bpanel|split|beside|alongside|left|right\b/i, "split-panel"],
];

/** Pick a template from the beat's capture method and what its description talks about. */
export function pickTemplate(kind: SceneKind, description: string): TemplateName {
  if (kind === "real-screenshot") return "browser-capture";
  if (kind === "real-recording" || kind === "higgsfield-clip") return "recording";
  if (kind === "terminal-cast") return "terminal-cast";
  if (kind === "existing-asset") return "existing-asset";
  for (const [re, name] of KEYWORDS) {
    if (re.test(description)) return name;
  }
  return "title";
}

export function renderTemplate(
  template: TemplateName,
  ctx: SceneContext,
  kind: SceneKind,
): string {
  switch (template) {
    case "browser-capture":
      return browserCapture(ctx);
    case "recording":
      return recording(ctx, kind === "higgsfield-clip");
    case "terminal":
      return terminal(ctx);
    case "terminal-cast":
      return terminalCast(ctx);
    case "existing-asset":
      return existingAsset(ctx);
    case "split-panel":
      return splitPanel(ctx);
    case "checklist":
      return checklist(ctx);
    case "stat":
      return stat(ctx);
    case "code":
      return code(ctx);
    case "code-diff":
      return codeDiff(ctx);
    case "comparison":
      return comparison(ctx);
    case "before-after":
      return beforeAfter(ctx);
    case "cta":
      return cta(ctx);
    case "changelog-list":
      return changelogList(ctx);
    case "title":
    default:
      return title(ctx);
  }
}
