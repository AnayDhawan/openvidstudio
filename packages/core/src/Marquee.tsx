// Marquee: a row (or column) of items that scrolls and loops, for logos, stats or a list of features. Ported from the
// marquee/ticker effect in the component registries, where it is a CSS keyframe animation (`translateX(-100%)`,
// infinite, pausing on hover). A render has no CSS clock and no hover, so the offset here is a function of the frame.
//
// The loop is seamless because the content is laid out as repeats of one fixed-length set: the set is `distance` px
// long, the scroll offset is `distance * phase` where `phase` goes 0 to 1 every `period` frames, and the set shifted
// by exactly one `distance` looks the same as the set unshifted. So frame f and frame f + period are identical, at any
// duration. Use `fitMarqueePeriod` (or `fitToBeat`) to make the beat's length a whole number of loops, so the last frame
// of the beat is the first frame of a loop and the clip joins up if it is itself looped.
//
// Frame-driven only: no CSS animation, transition, hover, requestAnimationFrame or randomness. Colours and fonts of the
// default text chips come from the design tokens, read at render time (see tokens.ts).

import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { color, uiStack } from "./tokens";

export type MarqueeDirection = "left" | "right" | "up" | "down";

export interface MarqueeProps {
  /**
   * What scrolls. A string is drawn as a text chip in the token colours; anything else is drawn as given, in a cell
   * `itemSize` long. Logos, stats and feature names all work.
   */
  items: (string | React.ReactNode)[];
  /** Length of each item's cell along the scroll direction, in px. Fixed on purpose: the loop length has to be known. */
  itemSize: number;
  /** Space between cells in px. Default 40. */
  gap?: number;
  /** Frames for the content to scroll once around: the loop length. Default 120. */
  period?: number;
  /** Scene-local frame the scroll starts. Before it the content sits still at its starting position. Default 0. */
  at?: number;
  /** Which way the content moves. Default "left". */
  direction?: MarqueeDirection;
  /**
   * Round `period` so the beat (the Sequence's length) is a whole number of loops: the last frame lands on the start of
   * a loop. Needs the marquee to be mounted in a Sequence of the beat's length. Default false.
   */
  fitToBeat?: boolean;
  /** Size of the window the content scrolls through, along the scroll direction, in px. Default the composition's. */
  length?: number;
  /** Size across the scroll direction, in px. Default `itemSize` for a vertical marquee, 120 for a horizontal one. */
  thickness?: number;
  /** Fade the content out over this many px at both ends of the window. Default 0 (hard edges). */
  edgeFade?: number;
  style?: React.CSSProperties;
}

export const DEFAULT_MARQUEE_PERIOD = 120;
export const DEFAULT_MARQUEE_GAP = 40;

/** Length of one set of items in px: every cell and every gap after it, so a repeat starts exactly one set later. */
export function marqueeDistance(count: number, itemSize: number, gap: number): number {
  return count * (itemSize + gap);
}

/**
 * How far the content has scrolled at a frame, in px, 0 up to (but not including) `distance`. Computed from the whole
 * number of frames since `at` modulo the period, so frame f and frame f + period give the exact same number, not one
 * that differs in the last digit.
 */
export function marqueeOffset(frame: number, opts: { at: number; period: number; distance: number }): number {
  const elapsed = frame - opts.at;
  if (elapsed <= 0) return 0;
  const inLoop = ((elapsed % opts.period) + opts.period) % opts.period;
  return (opts.distance * inLoop) / opts.period;
}

/**
 * The period closest to `approx` that divides `durationInFrames` evenly: the beat is then a whole number of loops.
 * Always at least one loop, and never longer than the beat.
 */
export function fitMarqueePeriod(durationInFrames: number, approx: number): number {
  const loops = Math.max(1, Math.round(durationInFrames / Math.max(1, approx)));
  return durationInFrames / loops;
}

/** How many copies of the set cover a window `length` px long while the content slides by up to one set. */
export function marqueeCopies(length: number, distance: number): number {
  return Math.max(2, Math.ceil(length / Math.max(1, distance)) + 1);
}

export const Marquee: React.FC<MarqueeProps> = ({
  items,
  itemSize,
  gap = DEFAULT_MARQUEE_GAP,
  period = DEFAULT_MARQUEE_PERIOD,
  at = 0,
  direction = "left",
  fitToBeat = false,
  length,
  thickness,
  edgeFade = 0,
  style,
}) => {
  const frame = useCurrentFrame();
  const video = useVideoConfig();
  if (items.length === 0) throw new Error("Marquee needs at least one item.");
  if (!(itemSize > 0)) throw new Error("Marquee needs an itemSize in px, so the loop length is known.");
  const vertical = direction === "up" || direction === "down";
  const span = length ?? (vertical ? video.height : video.width);
  const across = thickness ?? (vertical ? itemSize : 120);
  const effectivePeriod = fitToBeat ? fitMarqueePeriod(video.durationInFrames, period) : period;
  const distance = marqueeDistance(items.length, itemSize, gap);
  const offset = marqueeOffset(frame, { at, period: effectivePeriod, distance });
  const copies = marqueeCopies(span, distance);
  // left/up: the content slides toward the start. right/down: it slides the other way, from one set back, so the
  // row is always covered.
  const shift = direction === "left" || direction === "up" ? -offset : offset - distance;

  // Read now, not at module scope: extract_brand's palette is applied before a scene renders.
  const chip = (text: string): React.ReactNode => (
    <div
      data-marquee-chip=""
      style={{
        width: "100%",
        height: "100%",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 14,
        background: color.panel,
        border: `1px solid ${color.panelBorder}`,
        color: color.textPrimary,
        fontFamily: uiStack(),
        fontWeight: 600,
        fontSize: Math.round(Math.min(across, itemSize) * 0.3),
        whiteSpace: "nowrap",
      }}
    >
      {text}
    </div>
  );

  const set = (copy: number) =>
    items.map((item, i) => (
      <div
        key={`${copy}-${i}`}
        data-marquee-cell=""
        style={{
          flex: "none",
          width: vertical ? across : itemSize,
          height: vertical ? itemSize : across,
          marginRight: vertical ? 0 : gap,
          marginBottom: vertical ? gap : 0,
        }}
      >
        {typeof item === "string" ? chip(item) : item}
      </div>
    ));

  const fade = edgeFade > 0 ? `linear-gradient(${vertical ? "to bottom" : "to right"}, transparent 0, #000 ${edgeFade}px, #000 calc(100% - ${edgeFade}px), transparent 100%)` : undefined;

  return (
    <div
      data-marquee=""
      style={{
        position: "relative",
        overflow: "hidden",
        width: vertical ? across : span,
        height: vertical ? span : across,
        WebkitMaskImage: fade,
        maskImage: fade,
        ...style,
      }}
    >
      <div
        data-marquee-track=""
        style={{
          display: "flex",
          flexDirection: vertical ? "column" : "row",
          width: vertical ? across : copies * distance,
          height: vertical ? copies * distance : across,
          transform: vertical ? `translateY(${shift}px)` : `translateX(${shift}px)`,
        }}
      >
        {Array.from({ length: copies }, (_, c) => set(c))}
      </div>
    </div>
  );
};
