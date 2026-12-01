/**
 * Reading a unified diff for the code-diff template: the file names, and every line as added, removed, context, a
 * hunk header or a file header. It follows each hunk's own line counts (`@@ -1,4 +1,5 @@`) to know where the hunk
 * ends, which is what lets a removed line that happens to read `-- comment` (so `--- comment` in the diff) stay a
 * removed line instead of being taken for a file header. Text with no hunk header at all but with lines that start
 * with + or - is read as a bare diff, so a pasted snippet works.
 */

export type DiffLineKind = "add" | "remove" | "context" | "hunk" | "file";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
}

export interface ParsedDiff {
  /** The files the diff touches, as the new side names them (the old side for a deleted file). */
  files: string[];
  lines: DiffLine[];
  added: number;
  removed: number;
}

/** A diff longer than this is cut: more lines than a panel can show are not read, and the scene scrolls through what is kept. */
export const MAX_DIFF_LINES = 60;

const stripPrefix = (p: string): string => p.replace(/\t.*$/, "").replace(/^"(.*)"$/, "$1").replace(/^[ab]\//, "");

/** The file header lines `--- a/x` and `+++ b/x`: the path, or null for /dev/null. */
function headerPath(line: string): string | null {
  const p = stripPrefix(line.slice(4).trim());
  return p === "/dev/null" || p === "" ? null : p;
}

export function parseUnifiedDiff(text: string): ParsedDiff {
  const out: ParsedDiff = { files: [], lines: [], added: 0, removed: 0 };
  const raw = text.replace(/\r\n/g, "\n").split("\n");
  // A trailing newline leaves one empty string at the end that is not a line of the diff.
  if (raw.length > 0 && raw[raw.length - 1] === "") raw.pop();

  const hasHunk = raw.some((l) => /^@@ -\d/.test(l));
  if (!hasHunk) {
    // A bare diff: every line's first character says what it is.
    for (const l of raw) {
      if (l.startsWith("+") && !l.startsWith("+++")) { out.lines.push({ kind: "add", text: l.slice(1) }); out.added++; }
      else if (l.startsWith("-") && !l.startsWith("---")) { out.lines.push({ kind: "remove", text: l.slice(1) }); out.removed++; }
      else if (l.startsWith("\\")) continue;
      else out.lines.push({ kind: "context", text: l.startsWith(" ") ? l.slice(1) : l });
    }
    if (out.added + out.removed === 0) out.lines = [];
    return out;
  }

  let oldLeft = 0;
  let newLeft = 0;
  let pendingOld: string | null = null;
  let pendingNew: string | null = null;
  let currentFile: string | null = null;
  const startFile = (p: string | null): void => {
    if (!p || p === currentFile) return;
    currentFile = p;
    if (!out.files.includes(p)) out.files.push(p);
    out.lines.push({ kind: "file", text: p });
  };

  for (const l of raw) {
    const inHunk = oldLeft > 0 || newLeft > 0;
    if (inHunk && !l.startsWith("\\")) {
      if (l.startsWith("+")) { out.lines.push({ kind: "add", text: l.slice(1) }); out.added++; newLeft--; continue; }
      if (l.startsWith("-")) { out.lines.push({ kind: "remove", text: l.slice(1) }); out.removed++; oldLeft--; continue; }
      if (l.startsWith(" ") || l === "") { out.lines.push({ kind: "context", text: l.slice(1) }); oldLeft--; newLeft--; continue; }
    }
    if (l.startsWith("\\")) continue; // "\ No newline at end of file"
    const hunk = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(l);
    if (hunk) {
      startFile(pendingNew ?? pendingOld ?? currentFile);
      pendingOld = pendingNew = null;
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
      newLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
      out.lines.push({ kind: "hunk", text: l.trim() });
      continue;
    }
    if (l.startsWith("--- ")) { pendingOld = headerPath(l); continue; }
    if (l.startsWith("+++ ")) { pendingNew = headerPath(l); continue; }
    if (l.startsWith("diff --git ")) { oldLeft = newLeft = 0; pendingOld = pendingNew = null; currentFile = null; const m = /^diff --git a\/(.+) b\/(.+)$/.exec(l); if (m) pendingNew = m[2]; continue; }
    // index, mode, similarity and the commit text before the first file: not part of what is shown.
  }
  return out;
}

export interface DiffForScene {
  title: string;
  added: number;
  removed: number;
  lines: DiffLine[];
  /** Lines that were cut because the diff is longer than MAX_DIFF_LINES. */
  hidden: number;
}

/** The diff as the scene shows it: capped, tabs folded to two spaces, long lines cut with an ellipsis. */
export function diffForScene(parsed: ParsedDiff, maxChars: number): DiffForScene {
  const fit = (s: string): string => {
    const t = s.replace(/\t/g, "  ");
    return t.length > maxChars ? `${t.slice(0, Math.max(1, maxChars - 1))}…` : t;
  };
  const kept = parsed.lines.slice(0, MAX_DIFF_LINES).map((l) => ({ kind: l.kind, text: fit(l.text) }));
  const [first, ...rest] = parsed.files;
  const title = first === undefined ? "diff" : rest.length > 0 ? `${first} (+${rest.length} more file${rest.length > 1 ? "s" : ""})` : first;
  return { title, added: parsed.added, removed: parsed.removed, lines: kept, hidden: Math.max(0, parsed.lines.length - MAX_DIFF_LINES) };
}

export const PLACEHOLDER_DIFF = [
  "diff --git a/src/greeting.ts b/src/greeting.ts",
  "--- a/src/greeting.ts",
  "+++ b/src/greeting.ts",
  "@@ -1,4 +1,5 @@",
  " export function greet(name: string) {",
  '-  return "Hello " + name;',
  "+  const clean = name.trim();",
  "+  return `Hello ${clean}`;",
  " }",
  "",
].join("\n");
