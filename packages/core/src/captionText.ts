// Text handling for Caption that has nothing to do with React, so it can be tested without a render.
//
// Caption reveals a line a word at a time and used to find words by splitting on a space. Chinese, Japanese,
// Thai, Lao, Khmer and Burmese are written without spaces, so a whole sentence was one "word" and arrived as a
// single block. This finds reveal units for those scripts with the browser's own word segmenter, keeps
// punctuation that must not start or end a line attached to its neighbour, and picks a font stack that names a
// real CJK or Devanagari font for each platform, in an order that matches the language, instead of leaving the
// choice to whatever the operating system falls back to (a Linux render with no such font shows empty boxes,
// and nothing here can fix that, but the stack can at least name the fonts that would).
//
// No network font: renders have to work offline (see localFonts.ts), so these are system fonts by name.

/** Scripts written without spaces between words. Korean and Devanagari use spaces and are not here. */
const NO_SPACE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HANGUL = /\p{Script=Hangul}/u;

export function hasNoSpaceScript(text: string): boolean {
  return NO_SPACE_SCRIPT.test(text);
}

/**
 * The language a caption is in: the one given, else `ja` for text with kana and `ko` for text with Hangul, else
 * undefined. Han characters alone say nothing about the language (Chinese and Japanese share them, and the glyph
 * shapes differ), so Chinese captions should pass `lang`.
 */
export function captionLanguage(text: string, lang?: string): string | undefined {
  if (lang) return lang;
  if (KANA.test(text)) return "ja";
  if (HANGUL.test(text)) return "ko";
  return undefined;
}

/** Characters that may not start a line (closing brackets, stops, small kana, the prolonged sound mark). */
const NO_LINE_START = new Set(
  Array.from("，。、．,.！？!?；;：:）)］]｝}〉》」』】〕〗〙〛”’…‥ー々ゝゞ〜～·・ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ"),
);
/** Characters that may not end a line (opening brackets and quotes). */
const NO_LINE_END = new Set(Array.from("（([［｛{〈《「『【〔〖〘〚“‘"));

type Segmenter = { segment(input: string): Iterable<{ segment: string }> };

function segmenterFor(lang: string | undefined): Segmenter | null {
  const I = Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: "word" }) => Segmenter };
  if (!I.Segmenter) return null;
  try {
    return new I.Segmenter(lang, { granularity: "word" });
  } catch {
    return new I.Segmenter(undefined, { granularity: "word" });
  }
}

/**
 * Splits one space-free token into reveal units. Each unit is a word by the browser's dictionary segmenter
 * (a character at a time when there is none), with punctuation that cannot start a line glued to the unit before
 * it and opening punctuation glued to the unit after it, so no unit break can put a full stop at the start of a
 * line. The units always join back to exactly the token.
 */
export function segmentRun(token: string, lang?: string): string[] {
  const segmenter = segmenterFor(lang);
  const parts = segmenter ? Array.from(segmenter.segment(token), (s) => s.segment) : Array.from(token);
  const units: string[] = [];
  for (const part of parts) {
    const first = Array.from(part)[0];
    const last = units[units.length - 1];
    const lastChar = last ? Array.from(last).pop() : undefined;
    if (last !== undefined && (NO_LINE_START.has(first) || (lastChar !== undefined && NO_LINE_END.has(lastChar)))) {
      units[units.length - 1] = last + part;
    } else {
      units.push(part);
    }
  }
  return units;
}

export interface CaptionToken {
  /** The token as written between spaces. */
  text: string;
  /** More than one unit means a run of a spaceless script, revealed unit by unit. */
  units: string[];
}

/**
 * The tokens of a caption, split on spaces exactly as before, with each token that holds a spaceless script cut
 * into reveal units. Text in a spaced script gives one unit per token, so its reveal is unchanged.
 */
export function captionTokens(text: string, lang?: string): CaptionToken[] {
  const resolved = captionLanguage(text, lang);
  return text
    .split(" ")
    .map((token) => ({ text: token, units: hasNoSpaceScript(token) ? segmentRun(token, resolved) : [token] }));
}

const CJK_FONTS: Record<string, string[]> = {
  ja: ["Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Noto Sans CJK JP", "Noto Sans JP", "IPAexGothic"],
  "zh-Hans": ["PingFang SC", "Heiti SC", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", "WenQuanYi Micro Hei"],
  "zh-Hant": ["PingFang TC", "Heiti TC", "Microsoft JhengHei", "Noto Sans CJK TC", "Noto Sans TC"],
  ko: ["Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", "Noto Sans KR"],
};
const DEVANAGARI_FONTS = ["Kohinoor Devanagari", "Devanagari Sangam MN", "Nirmala UI", "Noto Sans Devanagari", "Mangal"];
const SOUTHEAST_ASIAN_FONTS = ["Thonburi", "Leelawadee UI", "Noto Sans Thai", "Noto Sans Lao", "Noto Sans Khmer", "Noto Sans Myanmar"];

/** The language whose CJK fonts come first: the ja, ko and zh-Hant tags by prefix, anything else Simplified Chinese. */
function cjkOrder(lang: string | undefined): string[] {
  const l = (lang ?? "").toLowerCase();
  const first = l.startsWith("ja") ? "ja" : l.startsWith("ko") ? "ko" : /^zh-(hant|tw|hk|mo)/.test(l) ? "zh-Hant" : "zh-Hans";
  return [first, ...Object.keys(CJK_FONTS).filter((k) => k !== first)];
}

const LATIN_STACK = "Inter, -apple-system, Segoe UI, Roboto";

/**
 * The caption font stack: the Latin stack Caption always used, then a real font by name for each script a caption
 * can need, with the fonts for `lang` first, then the generic sans-serif. Characters Inter does not have fall
 * through the list one at a time, so a line that mixes Latin, CJK and Devanagari uses each script's own font.
 */
export function captionFontStack(lang?: string): string {
  const cjk = cjkOrder(lang).flatMap((k) => CJK_FONTS[k]);
  return [LATIN_STACK, ...DEVANAGARI_FONTS, ...cjk, ...SOUTHEAST_ASIAN_FONTS]
    .map((f) => f.split(", ").map((n) => (/\s/.test(n) ? `"${n}"` : n)).join(", "))
    .concat("sans-serif")
    .join(", ");
}
