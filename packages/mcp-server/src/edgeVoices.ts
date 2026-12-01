/**
 * Which languages have an edge-tts voice, read from `edge-tts --list-voices`.
 *
 * The listing is a text table, one voice a line, the name first: `hi-IN-MadhurNeural   Male   General ...`.
 * It needs the network to fetch, so the parsing is kept apart from the fetching (generateNarration.ts runs
 * the command) and a saved listing is the test fixture. Parsing and checking never touch the network.
 *
 * A language is validated, not a voice. The service accepts voices the listing does not carry
 * (de-DE-ConradNeural answers but is absent), so a full voice name in `voices` is never rejected for
 * being missing from the list. Only the language a caller asks for is checked against it.
 */

export interface EdgeVoice {
  /** The full voice name, e.g. `hi-IN-MadhurNeural`. */
  name: string;
  /** The primary language subtag, lower case: `hi`. */
  language: string;
  /** The language and region: `hi-IN`, or `iu-Cans-CA` for a script variant. */
  locale: string;
  gender: string;
}

export interface EdgeLanguage {
  language: string;
  locales: string[];
  voices: number;
}

export interface EdgeVoiceListing {
  voices: EdgeVoice[];
  /** One entry per primary language, sorted by code. */
  languages: EdgeLanguage[];
}

const REGION = /^(?:[A-Z]{2}|\d{3})$/;

/** `pt-BR` and `PT_br` both give `pt`. A tag with no letters up front gives an empty string. */
export function primaryLanguage(tag: string): string {
  return tag.trim().split(/[-_]/)[0].toLowerCase();
}

/**
 * Parses the output of `edge-tts --list-voices`. Header and rule lines, blank lines and anything that does
 * not start with a voice name are skipped. A name is `language[-Script]-REGION[-dialect]-VoiceName`, so the
 * locale is everything up to the first region part.
 */
export function parseEdgeVoiceListing(text: string): EdgeVoiceListing {
  const voices: EdgeVoice[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cols = line.trim().split(/\s{2,}/);
    const name = cols[0] ?? "";
    const parts = name.split("-");
    if (parts.length < 3 || !/^[a-z]{2,3}$/.test(parts[0])) continue;
    const regionAt = parts.findIndex((p, i) => i > 0 && REGION.test(p));
    if (regionAt === -1) continue;
    voices.push({ name, language: parts[0], locale: parts.slice(0, regionAt + 1).join("-"), gender: cols[1] ?? "" });
  }
  const byLanguage = new Map<string, { locales: Set<string>; voices: number }>();
  for (const v of voices) {
    const entry = byLanguage.get(v.language) ?? { locales: new Set<string>(), voices: 0 };
    entry.locales.add(v.locale);
    entry.voices++;
    byLanguage.set(v.language, entry);
  }
  const languages = [...byLanguage.entries()]
    .map(([language, e]) => ({ language, locales: [...e.locales].sort(), voices: e.voices }))
    .sort((a, b) => a.language.localeCompare(b.language));
  return { voices, languages };
}

/** The language codes, for a message: `af, am, ar, ...`. */
export function languageCodes(listing: EdgeVoiceListing): string[] {
  return listing.languages.map((l) => l.language);
}

export type LanguageCheck = { ok: true; language: string } | { ok: false; language: string; message: string };

/**
 * Checks a language tag against a listing. `pt-BR` is checked as `pt`: the region is not held against it,
 * and the voice is not checked at all. A bad code fails with the whole list, since a list is what the
 * caller needs to pick from.
 */
export function checkEdgeLanguage(tag: string, listing: EdgeVoiceListing): LanguageCheck {
  const language = primaryLanguage(tag);
  if (listing.languages.some((l) => l.language === language)) return { ok: true, language };
  const codes = languageCodes(listing);
  return {
    ok: false,
    language,
    message:
      `"${tag}" is not a language edge-tts has a voice for. The ${codes.length} that do: ${codes.join(", ")}. ` +
      `Use a language tag from that list (hi, de, pt-BR). Only the language is checked, not the voice: a full ` +
      `voice name in \`voices\` that is missing from the list can still work (de-DE-ConradNeural is accepted ` +
      `by the service and is not in it).`,
  };
}
