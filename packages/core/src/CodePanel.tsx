// Code panel: manually-tokenized lines (no highlighter dep), optional scroll + row highlight.

import React from "react";
import { color, glow, panelShadow, radius } from "./tokens";

// System-safe fallbacks, avoid @remotion/google-fonts' network fetch (hangs render offline).
const monoFamily = "JetBrains Mono, Consolas, Menlo, monospace";
const uiFamily = "Inter, -apple-system, Segoe UI, Roboto, sans-serif";

export type Token = { t: string; c?: "kw" | "str" | "fn" | "cm" | "num" | "plain" };
export type CodeLine = Token[];
/** A line of a diff: added or removed. A line that is neither is unmarked. */
export type DiffMark = "add" | "remove";

const TOKEN_COLORS: Record<NonNullable<Token["c"]>, string> = {
  kw: "#C792EA",
  str: "#8BD49C",
  fn: "#82AAFF",
  cm: "#5B6572",
  num: "#F78C6C",
  plain: "#D6DEEB",
};

export const CodePanel: React.FC<{
  title: string;
  lines: CodeLine[];
  width?: number;
  height?: number;
  fontSize?: number;
  /** px translateY applied to code body (drive with a tween for scrolling) */
  scroll?: number;
  /** 0-based line indexes to highlight with an accent row + glow */
  highlight?: number[];
  /**
   * Per line: "add" or "remove" tints the line in the success or danger token and shows a + or - in front of the text,
   * for a diff. A line with no mark, and a panel with no `marks` at all, draw exactly as they always did. The tint is a
   * share of the token colour, read at render time, so a brand's palette recolours a diff.
   */
  marks?: (DiffMark | null | undefined)[];
}> = ({
  title,
  lines,
  width = 860,
  height = 640,
  fontSize = 22,
  scroll = 0,
  highlight = [],
  marks,
}) => {
  return (
    <div
      style={{
        width,
        height,
        borderRadius: radius.window,
        background: "#10141D",
        border: `1px solid ${color.panelBorder}`,
        boxShadow: panelShadow(true),
        overflow: "hidden",
      }}
    >
      <div
        data-ovs-chrome=""
        style={{
          height: 48,
          display: "flex",
          alignItems: "center",
          padding: "0 18px",
          gap: 10,
          background: "#151A24",
          borderBottom: `1px solid ${color.panelBorder}`,
          fontFamily: uiFamily,
          fontSize: 16,
          color: color.textSecondary,
        }}
      >
        <div style={{ display: "flex", gap: 8 }}>
          {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => (
            <div key={c} style={{ width: 12, height: 12, borderRadius: 6, background: c }} />
          ))}
        </div>
        <span style={{ marginLeft: 8 }}>{title}</span>
      </div>
      <div style={{ height: height - 48, overflow: "hidden" }}>
      <div style={{ padding: `${fontSize * 0.7}px 0`, transform: `translateY(${-scroll}px)` }}>
        {lines.map((line, i) => {
          const hl = highlight.includes(i);
          const mark = marks?.[i] ?? null;
          const tone = mark === "add" ? color.success : mark === "remove" ? color.danger : null;
          return (
            <div
              key={i}
              data-ovs-mark={mark ?? undefined}
              style={{
                display: "flex",
                fontFamily: monoFamily,
                fontSize,
                lineHeight: 1.65,
                background: tone ? `${tone}26` : hl ? `${color.accent}1A` : undefined,
                borderLeft: tone ? `3px solid ${tone}` : hl ? `3px solid ${color.accent}` : "3px solid transparent",
              }}
            >
              <span
                data-ovs-chrome=""
                style={{
                  width: fontSize * 2.4,
                  textAlign: "right",
                  paddingRight: fontSize * 0.8,
                  // A diff is read by its line numbers and its file and hunk lines, so in diff mode those take the
                  // secondary text token (readable on the panel) instead of the code panel's dim fixed grey.
                  color: marks ? color.textSecondary : "#3A4252",
                  userSelect: "none",
                  flexShrink: 0,
                }}
              >
                {i + 1}
              </span>
              {marks ? (
                <span style={{ width: fontSize * 1.1, flexShrink: 0, color: tone ?? "transparent", userSelect: "none" }}>
                  {mark === "add" ? "+" : mark === "remove" ? "-" : " "}
                </span>
              ) : null}
              <span style={{ whiteSpace: "pre" }}>
                {line.map((tok, j) => (
                  <span
                    key={j}
                    style={{
                      color: marks && tok.c === "cm" ? color.textSecondary : TOKEN_COLORS[tok.c ?? "plain"],
                      ...(hl && tok.c === "str" ? glow(color.accent, 0.6) : {}),
                    }}
                  >
                    {tok.t}
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
};
