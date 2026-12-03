import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Interaction, Viewport } from "@openvidstudio/capture";
import { resolveProjectRoot, sanitizeSegment } from "../util";
import { loadConfig } from "../config";
import { runTool } from "./mcp";
import { runCaptureScreenshot, type CaptureScreenshotInput } from "./captureScreenshot";
import { runCaptureScreenRecording, type CaptureScreenRecordingInput } from "./captureScreenRecording";

/**
 * capture_beats (#238): one call that captures every screenshot and recording beat of a video from
 * its beats.json. Each beat already carries visual.url and visual.interactions, so the agent no longer
 * retypes them into a capture call per beat, and the viewport comes from the composition's aspect
 * ratio rather than the config's 16:10 capture size, so a capture fills a 16:9 frame. Each asset lands
 * at the path the other tools expect: public/images/<beatId>.png and public/video/<beatId>.mp4.
 *
 * capture_screenshot and capture_screen_recording are unchanged; this calls them.
 */

export interface CaptureBeatsInput {
  projectRoot?: string;
  videoName: string;
  /** Only these beats. Defaults to every screenshot and recording beat. */
  beatIds?: string[];
  /** Capture again when the asset already exists. Defaults to false, so a re-run fills only the gaps. */
  overwrite?: boolean;
  /** Pixels per CSS pixel, passed to both capture tools. Their default (2) applies when left out. */
  deviceScaleFactor?: number;
}

export type BeatCaptureStatus = "captured" | "skipped" | "failed";

export interface BeatCaptureReport {
  beatId: string;
  kind: "screenshot" | "recording";
  status: BeatCaptureStatus;
  /** The asset path, relative to the project. */
  path: string;
  /** Why a beat was skipped or failed. */
  reason?: string;
}

export interface CaptureBeatsResult {
  videoName: string;
  /** The viewport every beat without its own visual.viewport was captured at. */
  viewport: Viewport;
  captured: number;
  skipped: number;
  failed: number;
  beats: BeatCaptureReport[];
}

/** The capture tools this calls. Injectable so a test can check the calls without a browser. */
export interface CaptureBeatsDeps {
  screenshot: (input: CaptureScreenshotInput) => Promise<unknown>;
  recording: (input: CaptureScreenRecordingInput) => Promise<unknown>;
}

const DEFAULT_DEPS: CaptureBeatsDeps = {
  screenshot: (input) => runCaptureScreenshot(input),
  recording: (input) => runCaptureScreenRecording(input),
};

/**
 * A viewport with the composition's aspect ratio. A landscape video keeps the config's capture width
 * (1440 by default, so 1440x810 for 16:9); a portrait one keeps the capture height (900, so 506x900 for
 * 9:16), which reads as a phone rather than a stretched desktop page.
 */
export function viewportForComposition(
  capture: { width: number; height: number },
  video: { width: number; height: number },
): Viewport {
  if (video.width >= video.height) {
    return { width: capture.width, height: Math.round((capture.width * video.height) / video.width) };
  }
  return { width: Math.round((capture.height * video.width) / video.height), height: capture.height };
}

interface BeatLike {
  id?: unknown;
  visual?: {
    captureMethod?: unknown;
    url?: unknown;
    interactions?: unknown;
    viewport?: unknown;
    speed?: unknown;
  };
}

function isViewport(v: unknown): v is Viewport {
  const o = v as { width?: unknown; height?: unknown } | null;
  return typeof o === "object" && o !== null && typeof o.width === "number" && typeof o.height === "number";
}

export async function runCaptureBeats(
  input: CaptureBeatsInput,
  deps: CaptureBeatsDeps = DEFAULT_DEPS,
): Promise<CaptureBeatsResult> {
  const projectRoot = resolveProjectRoot(input.projectRoot);
  const videoName = sanitizeSegment(input.videoName, "videoName");
  const beatsPath = path.join(projectRoot, "src", "videos", videoName, "beats.json");
  if (!fs.existsSync(beatsPath)) {
    throw new Error(`No beats.json for "${videoName}" at ${beatsPath}. Write it with write_beats_file first.`);
  }
  let manifest: { beats?: unknown };
  try {
    manifest = JSON.parse(fs.readFileSync(beatsPath, "utf8")) as { beats?: unknown };
  } catch (err) {
    throw new Error(`${beatsPath} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const beats: BeatLike[] = Array.isArray(manifest.beats) ? (manifest.beats as BeatLike[]) : [];

  const config = loadConfig(projectRoot);
  const viewport = viewportForComposition(config.capture, config.videoConfig);

  const wanted = input.beatIds && input.beatIds.length > 0 ? new Set(input.beatIds) : null;
  if (wanted) {
    const known = new Set(beats.map((b) => String(b.id)));
    const unknown = [...wanted].filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new Error(`beatIds names beats beats.json does not have: ${unknown.map((id) => `"${id}"`).join(", ")}.`);
    }
  }

  const reports: BeatCaptureReport[] = [];
  for (const beat of beats) {
    const beatId = typeof beat.id === "string" ? beat.id : "";
    const method = beat.visual?.captureMethod;
    if (!beatId || (method !== "screenshot" && method !== "recording")) continue;
    if (wanted && !wanted.has(beatId)) continue;

    const kind = method;
    const rel = kind === "screenshot" ? `public/images/${beatId}.png` : `public/video/${beatId}.mp4`;
    const report: BeatCaptureReport = { beatId, kind, status: "skipped", path: rel };
    reports.push(report);

    const url = beat.visual?.url;
    if (typeof url !== "string" || url.trim() === "") {
      report.reason = "the beat has no visual.url to capture";
      continue;
    }
    if (!input.overwrite && fs.existsSync(path.join(projectRoot, rel))) {
      report.reason = "already captured; pass overwrite: true to capture it again";
      continue;
    }

    const interactions = Array.isArray(beat.visual?.interactions) ? (beat.visual!.interactions as Interaction[]) : [];
    const beatViewport = isViewport(beat.visual?.viewport) ? beat.visual!.viewport : viewport;
    const common = {
      projectRoot,
      beatId,
      url,
      interactions,
      viewport: beatViewport,
      ...(input.deviceScaleFactor !== undefined ? { deviceScaleFactor: input.deviceScaleFactor } : {}),
    };
    try {
      if (kind === "screenshot") {
        await deps.screenshot(common);
      } else {
        const speed = typeof beat.visual?.speed === "number" ? beat.visual.speed : undefined;
        await deps.recording({ ...common, ...(speed !== undefined ? { speed } : {}) });
      }
      report.status = "captured";
    } catch (err) {
      report.status = "failed";
      report.reason = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    videoName,
    viewport,
    captured: reports.filter((r) => r.status === "captured").length,
    skipped: reports.filter((r) => r.status === "skipped").length,
    failed: reports.filter((r) => r.status === "failed").length,
    beats: reports,
  };
}

export function registerCaptureBeats(server: McpServer): void {
  server.registerTool(
    "capture_beats",
    {
      title: "Capture every screenshot and recording beat from beats.json in one call",
      description:
        "Reads src/videos/<videoName>/beats.json and captures each beat whose visual.captureMethod is " +
        "\"screenshot\" or \"recording\", using that beat's own visual.url and visual.interactions, so they " +
        "are not retyped into a capture call per beat. The viewport takes the composition's aspect ratio " +
        "(videoConfig in openvidstudio.config.json): a landscape video keeps capture.width (1440x810 for 16:9), " +
        "a portrait one keeps capture.height (506x900 for 9:16), so a capture fills the frame instead of the " +
        "config's 16:10 default. A beat's own visual.viewport wins, and a recording beat's visual.speed is passed " +
        "on. Each asset lands where the other tools look: public/images/<beatId>.png and public/video/<beatId>.mp4. " +
        "An asset that already exists is skipped unless overwrite is true, so a re-run fills only the gaps. Each " +
        "beat is captured with capture_screenshot or capture_screen_recording, unchanged, with their defaults " +
        "(settle, deviceScaleFactor 2); one beat failing does not stop the others, and every beat is reported " +
        "as captured, skipped or failed with the reason. Pass beatIds to capture some beats only. For anything " +
        "the beat does not carry (a crop selector, a scenario file, several viewports), call the capture tool directly.",
      inputSchema: {
        projectRoot: z.string().optional(),
        videoName: z.string(),
        beatIds: z.array(z.string()).optional().describe("Only these beats. Defaults to every screenshot and recording beat."),
        overwrite: z.boolean().optional().describe("Capture again when the asset already exists. Defaults to false."),
        deviceScaleFactor: z.number().positive().optional().describe("Pixels per CSS pixel. The capture tools default to 2."),
      },
    },
    async (input) => runTool("capture_beats", () => runCaptureBeats(input)),
  );
}
