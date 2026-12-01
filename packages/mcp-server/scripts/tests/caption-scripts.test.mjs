#!/usr/bin/env node
// caption-scripts: Caption in Chinese, Japanese and Hindi (#194). Chinese and Japanese have no spaces, so the line
// has to be cut into reveal units without breaking the line-breaking rules, the font stack has to name real CJK and
// Devanagari fonts, and no glyph may be an empty box or clipped. The render half needs a real browser and a machine
// with CJK and Devanagari fonts; a machine without them fails the tofu check on purpose, because that is the bug.

import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";
import { require, monorepoRoot, check, skip, finish } from "./_harness.mjs";
import { sceneProject, inBrowser, haveNodeModules } from "./_browser.mjs";

const capture = require(path.join(monorepoRoot, "packages", "capture", "dist", "index.js"));

// captionText.ts has no React in it, so it is loaded straight from source through a transpile.
const ts = createRequire(import.meta.url)(path.join(monorepoRoot, "packages", "core", "node_modules", "typescript"));
const mod = { exports: {} };
new Function("module", "exports", ts.transpileModule(fs.readFileSync(path.join(monorepoRoot, "packages", "core", "src", "captionText.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(mod, mod.exports);
const { captionTokens, segmentRun, captionLanguage, captionFontStack, hasNoSpaceScript } = mod.exports;

const ZH = "我们把每一个演示都变成一段清晰、有节奏的视频，让团队不用再花几个小时去剪辑和配音。";
const JA = "それぞれのデモを、リズムのある分かりやすい動画に変えます。編集やナレーションに何時間もかける必要はありません。";
const HI = "हम हर डेमो को एक साफ़ और लयबद्ध वीडियो में बदलते हैं, ज़्यादा ऊर्जा और क्षमता के साथ।";
const PUNCT = "你好，世界！这是一个测试。我们看看，换行是否正确？「引号」也要好，还有（括号）里的字。";
const NO_START = new Set(Array.from("，。、．,.！？!?；;：:）)］]｝}〉》」』】〕”’…ー"));
const NO_END = new Set(Array.from("（([［｛{〈《「『【〔“‘"));

console.log("\n== segmenting a line that has no spaces ==");
{
  const zh = segmentRun(ZH, "zh-Hans");
  check("Chinese is cut into several reveal units, not left as one block", zh.length > 8);
  check("the units join back to exactly the original text (nothing lost, nothing added)", zh.join("") === ZH);
  check("Japanese is cut into units that join back to the text", segmentRun(JA, "ja").length > 8 && segmentRun(JA, "ja").join("") === JA);
  const p = segmentRun(PUNCT, "zh-Hans");
  check("no unit starts with a closing mark, so a break can never put a full stop at the start of a line", p.every((u) => !NO_START.has(Array.from(u)[0])));
  check("no unit ends with an opening bracket or quote, so a break never strands one at the end of a line", p.every((u) => !NO_END.has(Array.from(u).pop()) || u === p[p.length - 1]));
  check("a unit holding a mark is still the same text (，/。/「 are attached, not dropped)", p.join("") === PUNCT && p.some((u) => u.includes("，")) && p.some((u) => u.includes("「")));
  check("the Japanese prolonged-sound mark and small kana do not start a unit", segmentRun("スーパーきゃっと", "ja").every((u) => !/^[ーっゃゅょ]/.test(u)) && segmentRun("スーパーきゃっと", "ja").join("") === "スーパーきゃっと");
  check("with no segmenter language given it still works (the default dictionary)", segmentRun(ZH).length > 8 && segmentRun(ZH).join("") === ZH);

  const latin = captionTokens("Ship the demo today", undefined);
  check("text with spaces is split on spaces exactly as before, one unit per word", latin.map((t) => t.text).join("|") === "Ship|the|demo|today" && latin.every((t) => t.units.length === 1));
  const hindi = captionTokens(HI);
  check("Hindi has spaces, so it stays one unit per word (its reveal is unchanged)", hindi.length === HI.split(" ").length && hindi.every((t) => t.units.length === 1));
  const mixed = captionTokens("使用 openvidstudio 制作演示视频，只需几分钟。", "zh-Hans");
  check("a line that mixes Latin and Chinese keeps the Latin word whole and cuts the Chinese runs", mixed[1].text === "openvidstudio" && mixed[1].units.length === 1 && mixed[0].units.length >= 1 && mixed[2].units.length > 2 && mixed.map((t) => t.units.join("")).join(" ") === "使用 openvidstudio 制作演示视频，只需几分钟。");
  check("hasNoSpaceScript is true for Han, kana and Thai, false for Latin, Hangul and Devanagari", hasNoSpaceScript("我") && hasNoSpaceScript("あ") && hasNoSpaceScript("ก") && !hasNoSpaceScript("abc") && !hasNoSpaceScript("한국어") && !hasNoSpaceScript("हिंदी"));
}

console.log("\n== the font stack names the fonts ==");
{
  check("kana gives ja and Hangul gives ko; Han alone is left for the caller to say", captionLanguage("こんにちは") === "ja" && captionLanguage("한국어") === "ko" && captionLanguage("我们") === undefined && captionLanguage("我们", "zh-Hant") === "zh-Hant");
  const stack = (l) => captionFontStack(l).replace(/"/g, "").split(", ");
  check("Latin comes first, exactly as before, and the stack ends on the generic sans-serif", stack()[0] === "Inter" && stack().slice(0, 4).join() === "Inter,-apple-system,Segoe UI,Roboto" && stack().at(-1) === "sans-serif");
  check("Devanagari fonts for macOS, Windows and Linux are named", ["Kohinoor Devanagari", "Nirmala UI", "Noto Sans Devanagari"].every((f) => stack().includes(f)));
  const idx = (l, f) => stack(l).indexOf(f);
  check("for ja the Japanese fonts come before the Chinese ones (the same Han characters are drawn differently)", idx("ja", "Hiragino Sans") < idx("ja", "PingFang SC") && idx("ja", "Yu Gothic") < idx("ja", "Microsoft YaHei"));
  check("for zh-Hans the Simplified Chinese fonts come first", idx("zh-Hans", "PingFang SC") < idx("zh-Hans", "Hiragino Sans"));
  check("for zh-Hant the Traditional Chinese fonts come first", idx("zh-Hant", "PingFang TC") < idx("zh-Hant", "PingFang SC") && idx("zh-TW", "Microsoft JhengHei") < idx("zh-TW", "Microsoft YaHei"));
  check("for ko the Korean fonts come first", idx("ko", "Apple SD Gothic Neo") < idx("ko", "PingFang SC"));
  check("every name with a space is quoted so the CSS is valid", /"Noto Sans CJK SC"/.test(captionFontStack("zh-Hans")) && !/"Inter"/.test(captionFontStack()));
}

console.log("\n== rendered: no empty boxes, no clipped glyphs, correct breaks ==");
let browserAvailable = true;
try {
  await (await capture.launchChromium()).close();
} catch {
  browserAvailable = false;
}
if (!haveNodeModules) {
  skip("rendered caption checks", "no resolvable node_modules to scaffold a renderable project from");
} else if (!browserAvailable) {
  skip("rendered caption checks", "Chromium is not available in this environment");
} else {
  const scene = (name, text, lang, size) => `import React from "react";
import { AbsoluteFill } from "remotion";
import { Caption, captionFontStack } from "@openvidstudio/core";
export const ${name}: React.FC = () => (
  <AbsoluteFill style={{ background: "#0B0E14" }}>
    <Caption text={${JSON.stringify(text)}} at={0} fontSize={${size}} ${lang ? `lang="${lang}"` : ""} />
    <div data-plain="" lang=${JSON.stringify(lang ?? "")} style={{ position: "absolute", top: 120, left: 60, width: 1000, boxSizing: "border-box", fontFamily: captionFontStack(${lang ? JSON.stringify(lang) : "undefined"}), fontWeight: 500, fontSize: ${size}, lineBreak: "strict", color: "#E6EAF2", whiteSpace: "normal" }}>
      {${JSON.stringify(text)}}
    </div>
  </AbsoluteFill>
);
`;
  const sizes = [30, 31, 32, 33, 34, 35, 36, 37];
  const scenes = {
    zh: { duration: 40, source: scene("Zh", ZH, "zh-Hans", 34) },
    ja: { duration: 40, source: scene("Ja", JA, "ja", 34) },
    hi: { duration: 40, source: scene("Hi", HI, "hi", 34) },
    mixed: { duration: 40, source: scene("Mixed", "使用 openvidstudio 制作演示视频，只需几分钟。", "zh-Hans", 34) },
    latin: { duration: 40, source: scene("Latin", "Every caption still reveals a word at a time", undefined, 34) },
  };
  for (const s of sizes) scenes[`punct-${s}`] = { duration: 40, source: scene(`Punct${s}`, PUNCT, "zh-Hans", s) };
  const project = sceneProject({ prefix: "ovs-caption-scripts-", width: 1080, height: 1920, scenes });

  await inBrowser(project, async ({ seek, frame, page }) => {
    /** Per-unit rects, the card, and a tofu verdict per distinct character, measured in the page. */
    const measure = () =>
      page.evaluate(() => {
        const card = document.querySelector("[data-ovs-caption-card]");
        const cr = card.getBoundingClientRect();
        const family = getComputedStyle(card).fontFamily;
        const units = [...document.querySelectorAll("[data-ovs-caption-word]")].map((u) => {
          const r = u.getBoundingClientRect();
          return { text: u.textContent, left: r.left, right: r.right, top: r.top, bottom: r.bottom, clip: u.style.clipPath };
        });
        const text = units.map((u) => u.text).join("");
        const c = document.createElement("canvas");
        c.width = 96;
        c.height = 96;
        const ctx = c.getContext("2d");
        const sig = (ch) => {
          ctx.clearRect(0, 0, 96, 96);
          ctx.font = `48px ${family}`;
          ctx.fillStyle = "#000";
          ctx.fillText(ch, 8, 64);
          const d = ctx.getImageData(0, 0, 96, 96).data;
          let h = 0, ink = 0;
          for (let i = 3; i < d.length; i += 4) { h = (h * 31 + d[i]) >>> 0; ink += d[i]; }
          return { h, ink };
        };
        // What this font stack draws for a character no font has: the box. A real glyph differs from it.
        const boxes = new Set(["\u{10FFFF}", "\u{E000}"].map((ch) => sig(ch).h));
        const tofu = [...new Set(Array.from(text).filter((ch) => /\S/.test(ch)))].filter((ch) => { const s = sig(ch); return boxes.has(s.h) || s.ink === 0; });
        const plain = document.querySelector("[data-plain]").getBoundingClientRect();
        return { card: { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom }, family, units, tofu, plain: { left: plain.left, top: plain.top, width: plain.width, height: plain.height }, probeTofu: sig("\u{2FA1E}").h && boxes.has(sig("\u{2FA1E}").h) };
      });
    const lines = (units) => {
      const out = [];
      for (const u of units) {
        const last = out[out.length - 1];
        if (last && Math.abs(last.top - u.top) < 6) last.units.push(u);
        else out.push({ top: u.top, units: [u] });
      }
      return out;
    };
    const bright = (img, rect) => {
      let n = 0;
      for (let y = Math.max(0, Math.floor(rect.top)); y < Math.min(img.height, Math.ceil(rect.bottom)); y++) {
        for (let x = Math.max(0, Math.floor(rect.left)); x < Math.min(img.width, Math.ceil(rect.right)); x++) {
          const i = (y * img.width + x) * img.channels;
          if (0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2] > 140) n++;
        }
      }
      return n;
    };

    for (const [id, label, text] of [["zh", "Chinese", ZH], ["ja", "Japanese", JA], ["hi", "Hindi (Devanagari)", HI], ["mixed", "Latin and Chinese", "使用 openvidstudio 制作演示视频，只需几分钟。"]]) {
      await seek(id, 30);
      const m = await measure();
      const img = await frame(id, 30);
      console.log(`  ${label}: ${m.units.length} units on ${lines(m.units).length} line(s)`);
      check(`${label}: no character is an empty box (every glyph is drawn by a real font)`, m.tofu.length === 0);
      if (m.tofu.length) console.log(`    empty boxes for: ${m.tofu.join(" ")} (this machine has no font for them: install Noto Sans CJK or Noto Sans Devanagari)`);
      check(`${label}: the caption text is all there`, m.units.map((u) => u.text).join("") === text.replace(/ /g, ""));
      check(`${label}: it fits the frame and the card, nothing overflows`, m.card.left >= 0 && m.card.right <= 1080 && m.units.every((u) => u.left >= m.card.left - 1 && u.right <= m.card.right + 1));
      const inkCaption = bright(img, { left: m.card.left, right: m.card.right, top: m.card.top, bottom: m.card.bottom });
      const inkPlain = bright(img, { left: m.plain.left, right: m.plain.left + m.plain.width, top: m.plain.top, bottom: m.plain.top + m.plain.height });
      // The same text in a plain div, no clip-path, is the unclipped reference. Wrapping can differ by a line, so the
      // comparison is of ink per character, not of the whole box.
      const perChar = (ink, n) => ink / Math.max(1, n);
      const nChars = Array.from(text.replace(/ /g, "")).length;
      const ratio = perChar(inkCaption, nChars) / perChar(inkPlain, nChars);
      console.log(`    ink per caption vs unclipped plain text: ${inkCaption} / ${inkPlain} (ratio ${ratio.toFixed(3)})`);
      check(`${label}: no glyph is clipped (as much ink as the same text unclipped, ratio ${ratio.toFixed(2)})`, ratio > 0.97 && ratio < 1.03);
    }

    const zh = await measure();
    check("the empty-box check can fail: a code point no font has is detected as a box (control)", zh.probeTofu === true);
    await seek("zh", 2);
    const early = await measure();
    const insets = early.units.map((u) => Number.parseFloat(/inset\(0px ([\d.]+)%/.exec(u.clip)?.[1] ?? "0"));
    check("Chinese reveals unit by unit: part-way through, the first units are further revealed than the last", insets[0] < insets[insets.length - 1] && new Set(insets.map((x) => Math.round(x))).size > 2);
    await seek("zh", 30);
    check("...and by frame 30 every unit is fully revealed", (await measure()).units.every((u) => /inset\(0px 0%/.test(u.clip) || /inset\(0px 0px/.test(u.clip) || Number.parseFloat(/inset\(0px ([\d.]+)%/.exec(u.clip)?.[1] ?? "0") === 0));
    await seek("latin", 2);
    const latin = await measure();
    check("a spaced Latin caption still reveals word by word, one unit per word", latin.units.length === 9);

    // Line breaking, across eight font sizes so the breaks fall in different places.
    let starts = 0, ends = 0, rows = 0, overflow = 0;
    for (const s of sizes) {
      await seek(`punct-${s}`, 30);
      const m = await measure();
      const rs = lines(m.units);
      rows += rs.length;
      for (const row of rs) {
        const first = Array.from(row.units[0].text)[0];
        const last = Array.from(row.units.at(-1).text).pop();
        if (NO_START.has(first)) starts++;
        if (NO_END.has(last)) ends++;
        if (row.units.at(-1).right > m.card.right + 1) overflow++;
      }
    }
    console.log(`  line breaking: ${rows} lines over ${sizes.length} font sizes`);
    check("breaking in a 1080 wide portrait frame gives several lines per caption", rows >= sizes.length * 2);
    check("no line starts with a closing mark or full stop (kinsoku), at any of the eight sizes", starts === 0);
    check("no line ends with an opening bracket or quote, at any of the eight sizes", ends === 0);
    check("no line runs past the card", overflow === 0);
  });
}

finish();
