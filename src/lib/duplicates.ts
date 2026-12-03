/**
 * Lightweight potential-duplicate detection.
 *
 * Two requests are compared only when they come from the SAME property and unit
 * within a recent window: similar descriptions from different units are normal
 * (a building-wide heat outage produces many) and are not duplicates.
 *
 * The score is Jaccard similarity over normalized tokens: |A ∩ B| / |A ∪ B|.
 * It measures text overlap, not classification certainty. Matches are only
 * suggestions; nothing is merged, suppressed or resolved automatically.
 */

export const DUPLICATE_SETTINGS = {
  /**
   * Started at 0.75 as specified, then lowered after testing on the demo data:
   * residents rarely reuse 75% of the same words when re-reporting. At 0.75 only
   * 1 of the 3 same-unit re-reports matched (scores 0.80, 0.67, 0.40); at 0.50,
   * 2 of 3 match and the highest unrelated same-unit pair scores 0.13. The 0.40
   * re-report is still missed, a known limitation of plain text overlap.
   */
  threshold: 0.5,
  windowDays: 14,
};

const STOP_WORDS = new Set(
  "a an the and or but if of to in on at for from with by is are was were be been being it its this that these those i im i'm my me we our you your he she they them there here again still also just very really so too as not no please hi hello thanks thank can could would should will has have had do does did am get got".split(
    " ",
  ),
);

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Very small suffix stripper so "leaking"/"leaks"/"leak" compare equal. */
function stem(token: string): string {
  return token.replace(/'s$/, "").replace(/(?:ing|ed|es|s)$/, "") || token;
}

export function tokenize(text: string): Set<string> {
  return new Set(
    normalizeText(text)
      .split(" ")
      .filter((t) => t.length > 1 && !STOP_WORDS.has(t))
      .map(stem),
  );
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface DuplicateCandidate {
  id: string;
  propertyId: string;
  unit: string;
  title: string;
  description: string;
  submittedAt: string;
  status: string;
}

export interface DuplicateMatch {
  requestId: string;
  score: number;
  status: string;
  submittedAt: string;
  title: string;
}

function sameUnit(a: string, b: string): boolean {
  return a.trim().toUpperCase().replace(/^(?:APT|UNIT)\s*/, "") === b.trim().toUpperCase().replace(/^(?:APT|UNIT)\s*/, "");
}

export function findPotentialDuplicates(
  request: Omit<DuplicateCandidate, "status">,
  existing: DuplicateCandidate[],
  settings: { threshold?: number; windowDays?: number } = {},
): DuplicateMatch[] {
  const threshold = settings.threshold ?? DUPLICATE_SETTINGS.threshold;
  const windowMs = (settings.windowDays ?? DUPLICATE_SETTINGS.windowDays) * 24 * 60 * 60 * 1000;
  const submitted = Date.parse(request.submittedAt);
  const tokens = tokenize(`${request.title} ${request.description}`);

  return existing
    .filter((other) => other.id !== request.id)
    .filter((other) => other.propertyId === request.propertyId && sameUnit(other.unit, request.unit))
    .filter((other) => {
      const t = Date.parse(other.submittedAt);
      return !Number.isNaN(t) && !Number.isNaN(submitted) && Math.abs(submitted - t) <= windowMs;
    })
    .map((other) => ({
      requestId: other.id,
      score: jaccardSimilarity(tokens, tokenize(`${other.title} ${other.description}`)),
      status: other.status,
      submittedAt: other.submittedAt,
      title: other.title,
    }))
    .filter((m) => m.score >= threshold)
    .sort((a, b) => b.score - a.score);
}
