import * as fs from "node:fs";
import * as path from "node:path";

/**
 * The release a "what's new" beat is about: a version, its date if known, and what changed.
 *
 * It reaches scaffold_scene three ways, in this order, the same way the cta template finds its repo: the
 * `changelog` input (a JSON object), a `changelog.json` in the video's own folder, and the newest release in the
 * project's CHANGELOG.md. With none of them the template ships three placeholder lines and says so.
 */

export type ChangeKind = "added" | "changed" | "fixed" | "removed" | "deprecated" | "security";

export interface ChangeItem {
  text: string;
  kind?: ChangeKind;
}

export interface ChangelogData {
  version: string;
  date?: string;
  items: ChangeItem[];
}

export type ChangelogSource = "input" | "changelog.json" | "CHANGELOG.md" | "placeholder";

export const CHANGE_KINDS: readonly ChangeKind[] = ["added", "changed", "fixed", "removed", "deprecated", "security"];

/** The most a beat shows before it says "and N more": a list longer than this cannot be read in a beat. */
export const MAX_CHANGELOG_ITEMS = 6;
/** One line of copy. A longer item is cut at a word. */
export const MAX_CHANGELOG_TEXT = 90;

/** Markdown out, plain text in: bold, code ticks, links and html comments are what a changelog line carries. */
export function stripMarkdown(s: string): string {
  return s
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The headline of one changelog bullet. A bullet that opens with a bold phrase (the convention this repo and most
 * Keep a Changelog files use) gives that phrase; otherwise the first sentence. A trailing issue reference and full
 * stop are dropped, and the result is cut to one line of copy.
 */
export function itemHeadline(raw: string, max = MAX_CHANGELOG_TEXT): string {
  const bold = /^\*\*([\s\S]+?)\*\*/.exec(raw.trim());
  let text = stripMarkdown(bold ? bold[1] : raw);
  if (!bold) {
    const stop = text.search(/[.!?](\s|$)/);
    if (stop > 0) text = text.slice(0, stop);
  }
  text = text.replace(/\s*\(#\d+(?:[,\s#\d]*)\)\.?$/, "").replace(/[.:;,]+$/, "").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 3);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[.:;,]+$/, "")}...`;
}

function kindOf(heading: string): ChangeKind | undefined {
  const h = heading.trim().toLowerCase();
  return (CHANGE_KINDS as readonly string[]).includes(h) ? (h as ChangeKind) : undefined;
}

/**
 * The newest release in a Keep a Changelog file: the first `## [x.y.z]` section that has any bullets, or
 * `[Unreleased]` when no numbered release does. Top level bullets only; a continuation line or a nested bullet is
 * part of its parent. Returns null when the file has no release with items.
 */
export function parseChangelogMarkdown(text: string): ChangelogData | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const sections: { version: string; date?: string; items: ChangeItem[] }[] = [];
  let current: (typeof sections)[number] | null = null;
  let kind: ChangeKind | undefined;
  for (const line of lines) {
    const h2 = /^## \[?([^\]\s]+)\]?(?:\s*[-–—]\s*(\S.*))?$/.exec(line);
    if (h2) {
      current = { version: h2[1], date: h2[2]?.trim(), items: [] };
      sections.push(current);
      kind = undefined;
      continue;
    }
    const h3 = /^### (.+)$/.exec(line);
    if (h3) {
      kind = kindOf(h3[1]);
      continue;
    }
    const bullet = /^[-*] (.+)$/.exec(line);
    if (bullet && current) {
      const headline = itemHeadline(bullet[1]);
      if (headline) current.items.push({ text: headline, ...(kind ? { kind } : {}) });
    }
  }
  const numbered = sections.find((s) => !/^unreleased$/i.test(s.version) && s.items.length > 0);
  const chosen = numbered ?? sections.find((s) => s.items.length > 0);
  if (!chosen) return null;
  return { version: chosen.version, ...(chosen.date ? { date: chosen.date } : {}), items: chosen.items };
}

/** A JSON object from the input or a file, checked and trimmed to what the scene can show. Throws on a bad shape. */
export function normalizeChangelog(raw: unknown, where: string): ChangelogData {
  if (typeof raw !== "object" || raw === null) throw new Error(`${where}: expected an object like { "version": "1.4.0", "items": ["..."] }.`);
  const o = raw as { version?: unknown; date?: unknown; items?: unknown };
  if (typeof o.version !== "string" || o.version.trim() === "") throw new Error(`${where}: "version" must be a non-empty string.`);
  if (!Array.isArray(o.items) || o.items.length === 0) throw new Error(`${where}: "items" must be a non-empty array of strings or { text, kind } objects.`);
  const items = o.items.map((it, i): ChangeItem => {
    if (typeof it === "string") return { text: itemHeadline(it) };
    if (typeof it === "object" && it !== null && typeof (it as { text?: unknown }).text === "string") {
      const k = (it as { kind?: unknown }).kind;
      if (k !== undefined && !(CHANGE_KINDS as readonly unknown[]).includes(k)) {
        throw new Error(`${where}: items[${i}].kind "${String(k)}" is not one of ${CHANGE_KINDS.join(", ")}.`);
      }
      return { text: itemHeadline((it as { text: string }).text), ...(k ? { kind: k as ChangeKind } : {}) };
    }
    throw new Error(`${where}: items[${i}] must be a string or { text, kind }.`);
  });
  return { version: o.version.trim(), ...(typeof o.date === "string" && o.date.trim() ? { date: o.date.trim() } : {}), items: items.filter((i) => i.text) };
}

export interface FoundChangelog {
  data: ChangelogData;
  source: ChangelogSource;
}

/** The three sources in order, then the placeholder. `input` is already-parsed JSON from the tool call. */
export function findChangelog(projectRoot: string, videoName: string, input?: unknown): FoundChangelog {
  if (input !== undefined) return { data: normalizeChangelog(input, "changelog"), source: "input" };
  const jsonPath = path.join(projectRoot, "src", "videos", videoName, "changelog.json");
  if (fs.existsSync(jsonPath)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    } catch (err) {
      throw new Error(`${jsonPath} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
    return { data: normalizeChangelog(parsed, jsonPath), source: "changelog.json" };
  }
  const mdPath = path.join(projectRoot, "CHANGELOG.md");
  if (fs.existsSync(mdPath)) {
    const parsed = parseChangelogMarkdown(fs.readFileSync(mdPath, "utf8"));
    if (parsed) return { data: parsed, source: "CHANGELOG.md" };
  }
  return {
    data: {
      version: "1.0.0",
      items: [{ text: "Replace with the first change", kind: "added" }, { text: "Replace with the second change", kind: "changed" }, { text: "Replace with the third change", kind: "fixed" }],
    },
    source: "placeholder",
  };
}
