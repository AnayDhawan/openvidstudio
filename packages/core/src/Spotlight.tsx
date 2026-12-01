// Spotlight: a soft pool of light that sits on a point or travels a path, for pulling the eye to one place in a
// shot (a button about to be clicked, a number that matters) or for a cursor glow. Two looks: "glow" adds a coloured
// light over the picture, and "dim" darkens everything except a soft-edged circle, the classic spotlight on a stage.
//
// The spotlight and cursor-glow effects in the component registries are pointer driven: a mousemove handler moves a
// radial gradient, often with a CSS transition. A render has no pointer and no clock, so here the position is a
// function of the frame along keyframes, like CursorActor's path. Nothing uses a CSS animation, a transition, a hover
// state, requestAnimationFrame or Math.random, so two renders of one frame are identical and a still at any frame is
// exactly what the video shows.
//
// Colours come from the design tokens, read at render time (see tokens.ts): the glow is the accent, the dim is the stage
// background, so both follow a brand.

import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { E, tween } from "./motion";
import { color } from "./tokens";

export interface SpotlightPoint {
  /** Scene-local frame the light is at this point. */
  frame: number;
  x: number;
  y: number;
}

export type SpotlightMode = "glow" | "dim";

export interface SpotlightProps {
  /** Where the light is. One point holds it still; several move it between them, eased, in frame order. */
  path: SpotlightPoint[];
  /** "glow" adds light over the picture (a cursor glow). "dim" darkens everything outside the circle. Default "glow". */
  mode?: SpotlightMode;
  /** Radius of the lit circle in px, out to where it has faded to nothing. Default 280. */
  radius?: number;
  /** How strong it is, 0 to 1: the glow's peak opacity or the dim's opacity at the edge. Default 0.55 for glow, 0.7 for dim. */
  intensity?: number;
  /** The share of the radius that is soft edge, 0 to 1. 0 is a hard edge. Default 0.6. */
  softness?: number;
  /** Scene-local frame the light starts fading in. Default 0. */
  at?: number;
  /** Frames to fade in. Default 12. */
  fadeIn?: number;
  /** Frame the light starts fading out. Omit to leave it on. */
  out?: number;
  /** Frames to fade out. Default 12. */
  fadeOut?: number;
  /** Glow colour. Defaults to the accent token. Ignored by "dim". */
  glowColor?: string;
  /** How the light eases between path points. Default E.cinematic. */
  easing?: (t: number) => number;
}

export const DEFAULT_SPOTLIGHT_RADIUS = 280;
export const DEFAULT_SPOTLIGHT_SOFTNESS = 0.6;
export const DEFAULT_SPOTLIGHT_FADE = 12;

/** Where the light is at a frame: eased between the surrounding path points, held at the first and last. */
export function spotlightPosition(
  path: SpotlightPoint[],
  frame: number,
  easing: (t: number) => number = E.cinematic,
): { x: number; y: number } {
  const sorted = [...path].sort((a, b) => a.frame - b.frame);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (frame <= first.frame) return { x: first.x, y: first.y };
  if (frame >= last.frame) return { x: last.x, y: last.y };
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].frame >= frame) {
      const a = sorted[i - 1];
      const b = sorted[i];
      return {
        x: tween(frame, [a.frame, b.frame], [a.x, b.x], easing),
        y: tween(frame, [a.frame, b.frame], [a.y, b.y], easing),
      };
    }
  }
  return { x: last.x, y: last.y };
}

/** 0 before the light starts, rising to 1 over `fadeIn`, falling to 0 over `fadeOut` after `out`. */
export function spotlightOpacity(
  frame: number,
  opts: { at: number; fadeIn: number; out?: number; fadeOut: number },
): number {
  const rise = opts.fadeIn <= 0 ? (frame >= opts.at ? 1 : 0) : tween(frame, [opts.at, opts.at + opts.fadeIn], [0, 1], E.drift);
  if (opts.out === undefined) return rise;
  const fall = opts.fadeOut <= 0 ? (frame >= opts.out ? 0 : 1) : tween(frame, [opts.out, opts.out + opts.fadeOut], [1, 0], E.drift);
  return Math.min(rise, fall);
}

/** `#RRGGBB` or `#RGB` to `rgba(r, g, b, a)`. Anything else is returned unchanged. */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * The CSS gradient for a spotlight at (x, y). The lit part is the inner `1 - softness` of the radius, then it feathers
 * out to the edge; in "glow" the colour fades from `intensity` to nothing, in "dim" the dark fades from nothing to
 * `intensity` outside it.
 */
export function spotlightGradient(opts: {
  mode: SpotlightMode;
  x: number;
  y: number;
  radius: number;
  softness: number;
  intensity: number;
  colour: string;
}): string {
  const solid = Math.max(0, Math.min(1, 1 - opts.softness)) * opts.radius;
  const at = `at ${opts.x}px ${opts.y}px`;
  if (opts.mode === "dim") {
    return `radial-gradient(circle ${opts.radius}px ${at}, ${withAlpha(opts.colour, 0)} ${solid}px, ${withAlpha(opts.colour, opts.intensity)} ${opts.radius}px)`;
  }
  return `radial-gradient(circle ${opts.radius}px ${at}, ${withAlpha(opts.colour, opts.intensity)} ${solid}px, ${withAlpha(opts.colour, 0)} ${opts.radius}px)`;
}

export const Spotlight: React.FC<SpotlightProps> = ({
  path,
  mode = "glow",
  radius = DEFAULT_SPOTLIGHT_RADIUS,
  intensity,
  softness = DEFAULT_SPOTLIGHT_SOFTNESS,
  at = 0,
  fadeIn = DEFAULT_SPOTLIGHT_FADE,
  out,
  fadeOut = DEFAULT_SPOTLIGHT_FADE,
  glowColor,
  easing = E.cinematic,
}) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  if (path.length === 0) throw new Error("Spotlight needs at least one path point.");
  const k = spotlightOpacity(frame, { at, fadeIn, out, fadeOut });
  if (k <= 0) return null;
  const { x, y } = spotlightPosition(path, frame, easing);
  // Read now, not at module scope: extract_brand's palette is applied before a scene renders.
  const colour = mode === "dim" ? color.bg0 : (glowColor ?? color.accent);
  const peak = (intensity ?? (mode === "dim" ? 0.7 : 0.55)) * k;
  return (
    <div
      data-spotlight={mode}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width,
        height,
        pointerEvents: "none",
        background: spotlightGradient({ mode, x, y, radius, softness, intensity: peak, colour }),
        // Light adds to the picture; it does not paint over it. A dim is a plain darkening, so it needs no blend.
        mixBlendMode: mode === "glow" ? "screen" : "normal",
      }}
    />
  );
};
