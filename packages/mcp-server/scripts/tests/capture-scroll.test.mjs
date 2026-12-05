#!/usr/bin/env node
// capture-scroll: measuring a click target does not move the page when the target is already on screen (#262).
// replayInteractions records each target's centre for the cursor sidecar, and that measurement used to scroll every
// target to the middle of the viewport first, so a recording jumped right before each click. Now it scrolls only for a
// target outside the viewport, by the least distance, and the recorded point is still the target's real centre.

import * as path from "node:path";
import { require, monorepoRoot, check, skip, finish } from "./_harness.mjs";

const capture = require(path.join(monorepoRoot, "packages", "capture", "dist", "index.js"));
const { launchChromium, replayInteractions } = capture;

let browser;
try {
  browser = await launchChromium();
} catch {
  browser = null;
}

if (!browser) {
  skip("capture-scroll", "no Chromium in this environment");
} else {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const page = await context.newPage();
  // Two buttons near the top, a tall gap, and one far below the fold.
  await page.setContent(`<!doctype html><html><body style="margin:0;font:16px sans-serif">
    <button id="a" style="position:absolute;left:40px;top:120px;width:120px;height:40px">A</button>
    <button id="b" style="position:absolute;left:400px;top:480px;width:120px;height:40px">B</button>
    <div style="height:3000px"></div>
    <button id="far" style="position:absolute;left:300px;top:2400px;width:120px;height:40px">Far</button>
  </body></html>`);
  const scrollY = () => page.evaluate(() => window.scrollY);

  console.log("\n== a target already on screen ==");
  {
    const points = await replayInteractions(page, [{ type: "click", selector: "#a" }, { type: "click", selector: "#b" }]);
    check("clicking two visible targets leaves the page where it was", (await scrollY()) === 0);
    check("the recorded points are the targets' real centres", points.length === 2 && points[0].x === 100 && points[0].y === 140 && points[1].x === 460 && points[1].y === 500);
  }

  console.log("\n== a target below the fold ==");
  {
    const points = await replayInteractions(page, [{ type: "click", selector: "#far" }]);
    const y = await scrollY();
    check("the page scrolls to bring it into view", y > 0);
    check("by the least distance: the target ends at the bottom edge, not the middle", Math.abs(points[0].y - (600 - 20)) <= 2);
    check("the recorded point is inside the viewport", points[0].y > 0 && points[0].y < 600);
  }

  await context.close();
  await browser.close();
}

finish();
