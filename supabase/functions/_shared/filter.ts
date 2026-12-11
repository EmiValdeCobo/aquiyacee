// Synchronous prefilter (moderation layer 1). Pure module (no Deno APIs).
// Normalizes text to defeat trivial evasion (case, accents, leetspeak,
// zero-width characters, spaced or dotted letters) and matches the en/es
// blocklists on word boundaries, so "class" never matches "ass"-style terms.
import en from "./blocklist/en.json" with { type: "json" };
import es from "./blocklist/es.json" with { type: "json" };

// Zero-width and invisible formatting characters.
const INVISIBLE_RE = /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]/g;
const COMBINING_RE = /[̀-ͯ]/g;

const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "!": "i",
  "|": "i",
  "3": "e",
  "4": "a",
  "@": "a",
  "5": "s",
  "$": "s",
  "7": "t",
  "+": "t",
  "8": "b",
  "9": "g",
};

/** Lowercase, strip accents and invisible chars, map leetspeak, keep [a-z0-9 ] only. */
export function normalize(text: string): string {
  let s = text.normalize("NFKD").replace(INVISIBLE_RE, "").replace(COMBINING_RE, "").toLowerCase();
  s = s.replace(/ñ/g, "n").replace(/ß/g, "ss");
  s = s.replace(/['’`´]/g, ""); // "I'll" -> "ill"
  s = Array.from(s, (ch) => LEET[ch] ?? ch).join("");
  s = s.replace(/[^a-z0-9]+/g, " ");
  // Collapse 3+ repeated letters ("fuuuck" -> "fuck"; keeps legit doubles).
  s = s.replace(/([a-z])\1{2,}/g, "$1");
  // Join runs of single letters: "k y s" / "k.y.s" -> "kys".
  s = s.replace(/\b(?:[a-z] ){2,}[a-z]\b/g, (m) => m.replace(/ /g, ""));
  return s.trim().replace(/ +/g, " ");
}

function buildTerms(): string[] {
  const all = new Set<string>();
  for (const list of [en.terms, es.terms]) {
    for (const t of list) {
      const n = normalize(t);
      if (n) all.add(n);
    }
  }
  return [...all];
}

const TERMS = buildTerms();

/** Returns true when the text contains a blocklisted term. */
export function isBlocked(...texts: (string | null | undefined)[]): boolean {
  for (const text of texts) {
    if (!text) continue;
    const padded = ` ${normalize(text)} `;
    for (const term of TERMS) {
      if (padded.includes(` ${term} `)) return true;
    }
  }
  return false;
}
