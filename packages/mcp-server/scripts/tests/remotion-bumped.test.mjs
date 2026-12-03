#!/usr/bin/env node
// scripts/remotion-bumped.mjs (#236): CI runs the render tests on a pull request that changes the
// version of remotion or any @remotion/* package, and only then.

import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { monorepoRoot, check, finish } from "./_harness.mjs";

const { remotionBumpedInDiff } = await import(pathToFileURL(path.join(monorepoRoot, "scripts", "remotion-bumped.mjs")).href);

const manifestBump = `--- a/packages/mcp-server/package.json
+++ b/packages/mcp-server/package.json
@@ -20,2 +20,2 @@
-    "@remotion/bundler": "4.0.545",
+    "@remotion/bundler": "4.0.546",`;
const lockBump = `--- a/pnpm-lock.yaml
+++ b/pnpm-lock.yaml
@@ -100 +100 @@
-  remotion@4.0.545:
+  remotion@4.0.546:`;
const scopedLock = `@@ -200 +200 @@
-  '@remotion/renderer@4.0.545':
+  '@remotion/renderer@4.0.546':`;
const otherBump = `--- a/packages/mcp-server/package.json
+++ b/packages/mcp-server/package.json
@@ -30 +30 @@
-    "zod": "^4.6.6",
+    "zod": "^4.6.7",`;
const contextOnly = `@@ -20,3 +20,3 @@
     "@remotion/bundler": "4.0.545",
-    "sharp": "^0.35.5",
+    "sharp": "^0.35.6",`;
const nameOnly = `+    "description": "Uses remotion to render",`;

check("a @remotion/* version change in a package.json counts", remotionBumpedInDiff(manifestBump));
check("a remotion version change in pnpm-lock.yaml counts", remotionBumpedInDiff(lockBump));
check("a scoped @remotion/* lock entry counts", remotionBumpedInDiff(scopedLock));
check("another dependency's bump does not", !remotionBumpedInDiff(otherBump));
check("a remotion line that only appears as unchanged context does not", !remotionBumpedInDiff(contextOnly));
check("the word remotion with no version does not", !remotionBumpedInDiff(nameOnly));
check("an empty diff does not", !remotionBumpedInDiff(""));

finish();
