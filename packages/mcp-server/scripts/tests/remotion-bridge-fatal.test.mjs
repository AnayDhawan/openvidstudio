#!/usr/bin/env node
// validate_scenes render mode (#235): a Remotion bridge protocol mismatch used to become a
// "render-skipped" warning per beat, so a Remotion bump that broke every render check read
// like a pass. It now ends the call with an error naming the installed Remotion version and
// the siteVersion the bundle reports against the one the bridge expects. Other skip reasons
// (a timeout, a recording beat) stay warnings.

import * as fs from "node:fs";
import * as path from "node:path";
import { require, distDir, check, finish } from "./_harness.mjs";

const { fatalRenderError, installedRemotionVersion } = require(path.join(distDir, "tools", "validateScenesRender.js"));
const { RemotionBridgeProtocolError } = require(path.join(distDir, "remotionBridge.js"));

console.log("\n== a protocol mismatch is fatal and names both versions ==");
{
  const mismatch = new RemotionBridgeProtocolError(
    'Bundle at http://localhost:3123 reports siteVersion "11", expected "12".',
  );
  const fatal = fatalRenderError(mismatch, "4.0.999");
  check("fatalRenderError returns an error for a protocol mismatch", fatal instanceof Error);
  check("...naming the installed Remotion version", /@remotion\/renderer 4\.0\.999/.test(fatal.message));
  check("...the siteVersion the bundle reports", /reports siteVersion "11"/.test(fatal.message));
  check("...and the one the bridge expects", /expected "12"/.test(fatal.message));
  check("...says no beat was measured", /No beat was measured/.test(fatal.message));
  check("...and drops the long protocol notes", !/Original:/.test(fatal.message));
  check("the message has no em or en dash", ![0x2013, 0x2014].some((cp) => fatal.message.includes(String.fromCodePoint(cp))));
}

console.log("\n== other failures stay skips ==");
{
  check("a render timeout is not fatal", fatalRenderError(new Error("Timed out after 12000ms waiting for window.remotion_renderReady.")) === null);
  check("a thrown string is not fatal", fatalRenderError("boom") === null);
  // waitForRenderReady throws its timeout as a RemotionBridgeProtocolError, so the class alone
  // cannot decide: a beat that never finishes rendering (a missing clip) must stay a skip.
  const readyTimeout = new RemotionBridgeProtocolError("Timed out after 12000ms waiting for window.remotion_renderReady. Original: x");
  check("a render-ready timeout raised as a protocol error is not fatal", fatalRenderError(readyTimeout, "4.0.999") === null);
  check("a missing remotion_setFrame is still fatal", fatalRenderError(new RemotionBridgeProtocolError("Bundle at x did not expose window.remotion_setFrame after remotion_setBundleMode."), "4.0.999") instanceof Error);
}

console.log("\n== the render loop throws instead of recording render-skipped ==");
{
  const src = fs.readFileSync(path.join(distDir, "tools", "validateScenesRender.js"), "utf8");
  const fatalAt = src.indexOf("fatalRenderError(err)");
  const skippedAt = src.indexOf('check: "render-skipped"');
  check("the catch checks for a fatal error before it records a skip", fatalAt !== -1 && skippedAt !== -1 && fatalAt < skippedAt);
  check("installedRemotionVersion reads the installed renderer", /^\d+\.\d+\.\d+/.test(installedRemotionVersion()));
}

finish();
