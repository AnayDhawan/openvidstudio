#!/usr/bin/env node
// Says whether a pull request changes the version of remotion or any @remotion/* package (#236).
// CI's remotion-render job runs the render tests only then: they need Chromium and ffmpeg, so the
// main test job skips them, and a Remotion bump once merged green while every render was broken
// (4.0.543, #175).
//
// usage: node scripts/remotion-bumped.mjs <base ref>   prints bumped=true or bumped=false
// (the line GitHub Actions reads from $GITHUB_OUTPUT).

import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** A remotion or @remotion/* name on a changed line of a package.json or pnpm-lock.yaml diff. */
const REMOTION_LINE = /^[+-](?![+-]).*(?:["'\s/]|^[+-])(?:remotion|@remotion\/[a-z0-9-]+)["']?(?:@|\s*:|\s*\(|\s*$)/;

/** True when a unified diff of package manifests changes a Remotion package's version line. */
export function remotionBumpedInDiff(diff) {
  return diff.split(/\r?\n/).some((line) => REMOTION_LINE.test(line) && /\d+\.\d+\.\d+/.test(line));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const base = process.argv[2];
  if (!base) {
    console.error("usage: node scripts/remotion-bumped.mjs <base ref>");
    process.exit(2);
  }
  const diff = execFileSync(
    "git",
    ["diff", "--unified=0", `${base}...HEAD`, "--", "pnpm-lock.yaml", "package.json", "packages/*/package.json", "templates/*/package.json"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  console.log(`bumped=${remotionBumpedInDiff(diff)}`);
}
