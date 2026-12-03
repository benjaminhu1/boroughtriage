/**
 * Small text helpers shared by the rule-based classifier and the safety module.
 * Matching always runs on the ORIGINAL text so evidence quotes are exact
 * substrings of what the resident wrote.
 */

export interface TextMatch {
  /** The matched words. */
  match: string;
  /** Start index of the match in the original text. */
  index: number;
  /** The clause (sentence fragment) that contains the match, trimmed. */
  clause: string;
  /** True when a negation cue ("no", "not", "isn't" ...) governs the match. */
  negated: boolean;
  /** True when the hazard is described as having stopped ("no longer sparking"). Implies negated. */
  ceased: boolean;
  /** True when the match is hypothetical ("could", "might", "worried that"...). */
  speculative: boolean;
}

// Words that, shortly before a hazard term, usually mean the hazard is absent.
const NEGATION_CUES = [
  "no",
  "not",
  "never",
  "without",
  "isn't",
  "isnt",
  "aren't",
  "wasn't",
  "weren't",
  "don't",
  "dont",
  "doesn't",
  "doesnt",
  "didn't",
  "didnt",
  "nothing",
  "none",
  "neither",
  "nor",
  "zero",
];

// Words that make a statement hypothetical rather than a report of something happening.
const SPECULATIVE_CUES = [
  "could",
  "might",
  "may",
  "worried",
  "worry",
  "afraid",
  "concerned",
  "eventually",
  "if",
  "risk",
  "possibly",
  "potential",
];

/**
 * Clause boundaries: sentence punctuation, semicolons, colons, dashes, and
 * contrastive conjunctions. Colons and dashes matter for safety: in "this is
 * not an emergency: the CO alarm is going off" the "not" must not negate the alarm.
 */
const CLAUSE_BOUNDARY = /[.!?;:\n]|\s[-–—]+\s|—|,\s*(?:but|and|although|though)\b|\s(?:but|although|however)\s/gi;

function clauseBounds(text: string, index: number): [number, number] {
  let start = 0;
  let end = text.length;
  CLAUSE_BOUNDARY.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CLAUSE_BOUNDARY.exec(text)) !== null) {
    const boundaryEnd = m.index + m[0].length;
    if (boundaryEnd <= index) start = boundaryEnd;
    else if (m.index >= index) {
      end = m.index;
      break;
    }
  }
  return [start, end];
}

function wordsBefore(text: string, clauseStart: number, index: number, count: number): string[] {
  return text
    .slice(clauseStart, index)
    .toLowerCase()
    .replace(/[^a-z'\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(-count);
}

/**
 * Find every match of `pattern` in `text` with clause, negation and speculation info.
 * `pattern` must be a case-insensitive RegExp; a global copy is made internally.
 */
export function findMatches(text: string, pattern: RegExp): TextMatch[] {
  const flags = pattern.flags.includes("g") ? pattern.flags : pattern.flags + "g";
  const re = new RegExp(pattern.source, flags);
  const results: TextMatch[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const [start, end] = clauseBounds(text, m.index);
    // A match that runs across a clause boundary ("sink drains slowly BUT isn't
    // overflowing") links two separate statements, so it is not trusted.
    if (m.index + m[0].length > end) continue;
    // Five words is a pragmatic window: "there is no smoke or fire" still
    // negates "fire", but "no hot water and the outlet is sparking" splits on "and"
    // only when a comma is present, so we keep the window short.
    const before = wordsBefore(text, start, m.index, 5);
    const afterText = text.slice(m.index + m[0].length, end).toLowerCase();
    const negatedBefore = before.some((w) => NEGATION_CUES.includes(w));
    // "no longer sparking", "stopped sparking", "isn't sparking anymore". Only the
    // few words right before the match count, so "radiator stopped working and the
    // apartment is freezing" does not mark "freezing" as stopped.
    const ceased =
      /\bno longer\b|\bstopped\b|\bnot anymore\b/.test(before.slice(-3).join(" ")) ||
      (negatedBefore && /^\s*any ?more\b/.test(afterText));
    const negated = ceased || negatedBefore;
    // Only cues BEFORE the match count, so "water is pouring, I'm worried it
    // could reach the outlet" keeps "pouring" as a real, present observation.
    const speculative = wordsBefore(text, start, m.index, 8).some((w) => SPECULATIVE_CUES.includes(w));
    results.push({
      match: m[0],
      index: m.index,
      clause: text.slice(start, end).trim(),
      negated,
      ceased,
      speculative,
    });
  }
  return results;
}

/** Trim an evidence clause to a readable length while keeping it an exact substring. */
export function toEvidence(clause: string, maxLength = 200): string {
  const trimmed = clause.trim().replace(/^[,\s]+|[,\s]+$/g, "");
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength).replace(/\s+\S*$/, "");
}

/** Lowercase, strip punctuation, collapse whitespace. Used for evidence checks and duplicates. */
export function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}
