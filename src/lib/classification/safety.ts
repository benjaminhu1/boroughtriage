/**
 * Independent safety evaluation.
 *
 * This module runs on every request regardless of which classifier produced the
 * suggestion (rule-based or Claude). It can ESCALATE a suggestion but never
 * downgrade one. It never declares a situation safe: "no rule fired" only means
 * these patterns did not match.
 *
 * The thresholds here are illustrative demo policy, not official emergency
 * response standards or legal deadlines.
 */
import {
  type Classification,
  type ParsedClassificationInput,
  type RequestContext,
  type Trade,
  type Urgency,
  compareUrgency,
  mostSevere,
} from "./schema.js";
import { findMatches, toEvidence, unique, type TextMatch } from "./text.js";

export const EMERGENCY_NOTICE =
  "Potential emergency detected. Immediate human review is required. If there is an immediate danger, contact the appropriate emergency service. Do not rely on this demo for emergency assistance.";

export interface SafetyRule {
  id: string;
  label: string;
  hazardType: string;
  level: Extract<Urgency, "Emergency" | "Urgent">;
  /** Trade this hazard implies, if any. Fire, for example, has no single trade. */
  trade?: Trade;
  secondaryTrades?: Trade[];
  patterns: RegExp[];
  /** Skip a match when the text right after it matches (e.g. "smoke" + " detector"). */
  excludeFollowing?: RegExp;
  /** Skip a match when its clause matches (e.g. cigarette smoke complaints). */
  excludeClause?: RegExp;
  /** Structured form context that triggers this rule directly. */
  contextFlag?: keyof RequestContext;
  /** Hazards serious enough that even hypothetical mentions escalate (gas, CO). */
  escalateWhenSpeculative?: boolean;
  question?: string;
}

// Fire-safety equipment words that should NOT be read as an active fire.
const EQUIPMENT_FOLLOWING = /^\s*(?:detectors?|alarms?|extinguishers?|escapes?|doors?|exits?|stairs?|hydrants?|codes?|inspections?|drills?)\b/i;

export const SAFETY_RULES: SafetyRule[] = [
  {
    id: "GAS_ODOR",
    label: "Possible gas odor or leak",
    hazardType: "Possible gas leak",
    level: "Emergency",
    trade: "HVAC",
    escalateWhenSpeculative: true,
    // Tolerates the common misspellings seen in resident messages ("smel gas",
    // "gass smell", "gas odour") and other smell verbs ("reeks of gas").
    patterns: [
      /\bsmel{1,2}(?:s|ing|ed|t|y)?\s+(?:like\s+|of\s+)?(?:natural\s+)?gas{1,2}(?:y)?\b/i,
      /\b(?:reeks?|reeking|stinks?|stinking|odou?rs?|fumes?|whiff)\s+(?:like\s+|of\s+)?(?:natural\s+)?gas{1,2}\b/i,
      /\bgas{1,2}\s+(?:smel{1,2}\w*|odou?r|leak\w*|fumes?)\b/i,
      /\bgas{1,2}\b[^.!?;:]{0,30}\b(?:smel{1,2}|odou?r|stinks?|reeks?)/i,
      /\bsmells?\s+gassy\b/i,
      /\brotten[- ]eggs?\b/i,
      /\bhissing\b[^.!?;]{0,30}\b(?:gas|stove|pipe)\b/i,
    ],
    question: "Has anyone left the area and contacted the gas utility or emergency services?",
  },
  {
    id: "CO_ALARM",
    label: "Carbon monoxide alarm sounding",
    hazardType: "Possible carbon monoxide exposure",
    level: "Emergency",
    trade: "HVAC",
    escalateWhenSpeculative: true,
    // Beeping counts as sounding (a person cannot reliably tell an alarm from a
    // fault beep); a low-battery "chirp" alone does not match and stays Urgent
    // through FIRE_SAFETY_EQUIPMENT.
    patterns: [
      /\b(?:carbon\s+mono\w*|co(?!-))\s+(?:alarms?|detec\w*|monitors?)\b[^.!?;:]{0,30}\b(?:going off|goes off|went off|sounding|sounded|alarming|beep\w*|ringing|screaming|blaring)/i,
      // CO mentioned together with poisoning symptoms.
      /\b(?:carbon\s+mono\w*|co(?!-)\s+(?:alarms?|detec\w*))\b[^.!?]{0,60}\b(?:dizz\w*|headaches?|nause\w*|vomit\w*|light-?headed|passed out|faint\w*|feel(?:s|ing)? sick)/i,
      // Any other mention of carbon monoxide itself (not just the detector).
      /\bcarbon\s+mono\w*\b(?!\s+(?:detectors?|alarms?|monitors?))/i,
    ],
    question: "Has everyone left the unit, and are any residents feeling dizzy, nauseous or unwell?",
  },
  {
    id: "FIRE_SMOKE",
    label: "Fire, smoke or burning smell",
    hazardType: "Fire or smoke",
    level: "Emergency",
    contextFlag: "visibleSmoke",
    excludeFollowing: EQUIPMENT_FOLLOWING,
    // Second-hand tobacco or cannabis smoke is a nuisance complaint, not a fire.
    excludeClause: /\b(?:cigarettes?|cigars?|weed|marijuana|cannabis|vap(?:e|ing)|tobacco)\b/i,
    patterns: [
      /\b(?:fire|flames?|smoke|smoky|scorch(?:ed|ing)?)\b/i,
      /\bburning\s+(?:smell|odou?r|plastic)\b/i,
      /\bsmells?\s+(?:like\s+)?(?:something\s+)?burning\b/i,
      /\bsmell\s+of\s+burning\b/i,
    ],
    question: "Is there visible smoke or flame right now?",
  },
  {
    id: "ELECTRICAL_SPARKING",
    label: "Sparking, arcing or exposed wiring",
    hazardType: "Potential electrical hazard",
    level: "Emergency",
    trade: "Electrical",
    contextFlag: "electricalSparking",
    patterns: [
      /\bspark(?:s|ing|in|ed|y)?\b/i,
      /\barcing\b/i,
      /\bexposed\s+(?:live\s+)?(?:electrical\s+)?wir(?:e|es|ing)\b/i,
      /\blive\s+wires?\b/i,
      /\b(?:got|getting|get|gave me)\s+(?:a\s+)?(?:\w+\s+)?shock(?:ed)?\b/i,
      /\belectric(?:al)?\s+shock\b/i,
      /\b(?:outlet|switch|panel|socket|plug|breaker)\b[^.!?;,]{0,30}\b(?:melt(?:ed|ing)|charred|hot to the touch|buzzing loudly)/i,
    ],
    question: "Is anything sparking, smoking, or hot to the touch right now?",
  },
  {
    id: "WATER_NEAR_ELECTRICAL",
    label: "Water near electrical fixtures",
    hazardType: "Water near electrical fixtures",
    level: "Emergency",
    trade: "Plumbing",
    secondaryTrades: ["Electrical"],
    patterns: [
      // Same clause only (no commas/periods between) and linked by a spatial word
      // ("near", "through", "from"...), so "no hot water and the hall light is out" does not fire.
      /\b(?:water(?!\s+(?:heater|pressure|bill|bottle|filter))|leak(?:s|ing)?|dripping|pouring|wet)\b[^.!?;,]{0,40}\b(?:near|next to|around|into|onto|through|from|behind|over|on|by|in|inside|under|out of|above)\b[^.!?;,]{0,25}\b(?:light fixtures?|lights?|outlets?|sockets?|electrical|wiring|panel|breaker box|ceiling fan)\b/i,
      /\b(?:light fixtures?|outlets?|sockets?|electrical panel|wiring|breaker box)\b[^.!?;,]{0,30}\b(?:water|wet|dripping|leaking)\b/i,
    ],
    question: "Is water in contact with any lights, outlets, or electrical panels right now?",
  },
  {
    id: "MAJOR_WATER_INTRUSION",
    label: "Major active water intrusion",
    hazardType: "Active water intrusion",
    level: "Emergency",
    trade: "Plumbing",
    patterns: [
      /\bflood(?:ing|ed|s)?\b/i,
      /\b(?:pouring|gushing|spraying|streaming)\b/i,
      /\bburst(?:ing)?\s+pipes?\b|\bpipes?\s+(?:burst|exploded|broke)\b/i,
      /\bwater\s+everywhere\b/i,
      /\binch(?:es)?\s+of\s+water\b/i,
    ],
    question: "Can the water be shut off, and how many rooms or units are affected?",
  },
  {
    id: "STRUCTURAL_COLLAPSE",
    label: "Possible structural collapse",
    hazardType: "Possible structural failure",
    level: "Emergency",
    trade: "Structural",
    patterns: [
      /\b(?:ceiling|wall|floor|balcony|stairs?|staircase|beam|roof|railing|plaster|pieces|chunks)\b[^.!?;,]{0,40}\b(?:collaps\w*|caving in|caved in|cave in|falling (?:down|in|apart)|fell (?:down|in)|giving way|gave way|about to fall|coming down)\b/i,
      /\b(?:collaps\w*|caved in)\b/i,
    ],
    question: "Has anyone been injured, and is the area cordoned off?",
  },
  {
    id: "ELEVATOR_ENTRAPMENT",
    label: "Person trapped in elevator",
    hazardType: "Elevator entrapment",
    level: "Emergency",
    trade: "Elevator",
    escalateWhenSpeculative: true,
    patterns: [
      // "el[ae]v\w{0,3}t[oe]r" also matches common misspellings: elevater, elavator, elevtor.
      /\b(?:someone|somebody|person|people|i am|i'm|im|we are|we're|my \w+|resident|residents|child|kid|neighbou?r)\b[^.!?;]{0,30}\b(?:stuck|trapped|trappd)\b[^.!?;]{0,30}\b(?:el[ae]v\w{0,3}t[oe]rs?|lifts?)\b/i,
      /\b(?:el[ae]v\w{0,3}t[oe]rs?|lifts?)\b[^.!?;]{0,40}\b(?:with|has)\s+(?:someone|somebody|people|a person|residents?|my \w+)\s+(?:inside|in it|trapped|stuck)/i,
    ],
  },
  {
    id: "STRUCTURAL_CONCERN",
    label: "Visible structural deformation",
    hazardType: "Possible structural damage",
    level: "Urgent",
    trade: "Structural",
    patterns: [
      /\b(?:ceiling|wall|floor|beam|balcony|stairs?)\b[^.!?;,]{0,40}\b(?:sagging|sags|bulging|buckling|bowing)\b/i,
      /\b(?:large|big|wide|growing|long)\s+cracks?\b/i,
    ],
    question: "Is the damage getting worse, and is anything falling from it?",
  },
  {
    // An unexplained smell could be gas or burning; a person should ask quickly.
    id: "UNIDENTIFIED_ODOR",
    label: "Unidentified odor",
    hazardType: "Unidentified odor",
    level: "Urgent",
    patterns: [/\b(?:strange|weird|odd|funny|chemical|unusual|bad)\s+(?:smell|odou?r)s?\b/i],
    question: "Does the smell resemble gas, smoke, or something burning?",
  },
  {
    id: "FIRE_SAFETY_EQUIPMENT",
    label: "Fire-safety equipment problem",
    hazardType: "Fire-safety equipment not confirmed working",
    level: "Urgent",
    trade: "General Maintenance",
    patterns: [
      /\b(?:smoke|carbon\s+mono\w*|co(?!-)|fire)\s+(?:detec\w*|alarms?)\b/i,
      // A blocked or stuck fire exit is an egress hazard.
      /\bfire\s+(?:escapes?|exits?|doors?|stairs?)\b[^.!?;:]{0,40}\b(?:stuck|blocked|jammed|locked|chained|won'?t open|will not open|can'?t open|broken)/i,
    ],
    question: "Is the detector currently working when tested, or is it chirping or silent?",
  },
];

/** Separate because it combines two signals (heat loss + severe cold). */
const NO_HEAT_PATTERNS = [
  /\bno\s+(?:heat|heating)\b/i,
  /\b(?:heat|heating)\b[^.!?;,]{0,25}\b(?:not working|isn't working|is not working|is out|went out|stopped|broken|off|doesn't work|does not work)\b/i,
  /\b(?:radiators?|boiler|furnace|heater|heat pump)\b[^.!?;,]{0,25}\b(?:stopped working|not working|isn't working|is not working|broken|stone cold|went out|won't turn on|doesn't work|does not work|not heating|isn't heating)\b/i,
];
const SEVERE_COLD_WORDS = /\b(?:freezing|frigid|below freezing|below zero|extremely cold|dangerously cold|can see (?:my|our) breath|pipes? (?:are |is )?freez\w*)\b/i;
const TEMPERATURE = /(-?\d{1,3})\s?(?:°|degrees?|deg)\s?(?:f\b|fahrenheit\b)?/gi;
/** Demo policy: any mentioned temperature at or below 55°F counts as severe cold. */
export const SEVERE_COLD_MAX_F = 55;

export interface TriggeredSafetyRule {
  ruleId: string;
  label: string;
  level: Urgency;
  hazardType: string;
  evidence: string;
  speculative: boolean;
  ceased: boolean;
  trade?: Trade;
  secondaryTrades?: Trade[];
  question?: string;
}

export interface NegatedMention {
  ruleId: string;
  label: string;
  evidence: string;
}

/** A hazard word that no rule could interpret (e.g. "gas" with an unusual verb). */
export interface UnmatchedHazardTerm {
  term: string;
  evidence: string;
}

/**
 * Safety net for phrasing the patterns do not cover. When no rule fired or was
 * negated but the text still contains one of these words, the request is sent to
 * human review with a question. It never raises urgency on its own.
 */
const HAZARD_TERMS =
  /\b(?:gas{1,2}(?!\s+(?:bill|company|station|prices?))|carbon|monox\w*|smok\w*|fire|flames?|spark(?!l)\w*|shock\w*|electrocut\w*|trapp?e?d|collaps\w*|flood\w*)\b/i;

export interface SafetyReport {
  triggered: TriggeredSafetyRule[];
  negated: NegatedMention[];
  /** Hazard words found when no rule fired; they only force human review. */
  unmatchedHazardTerms: UnmatchedHazardTerm[];
  /** The lowest urgency any classifier may assign. Routine means "no floor". */
  minimumUrgency: Urgency;
  safetyHazard: boolean;
  hazardTypes: string[];
  requiresHumanReview: boolean;
  /** True when an emergency-level hazard fired, even if speculative. */
  possibleEmergency: boolean;
  questions: string[];
}

/** Trusted structured-context statements (from form checkboxes), used as evidence. */
export const CONTEXT_STATEMENTS: Record<keyof RequestContext, string> = {
  activeLeak: "Resident indicated: active leaking",
  noHeat: "Resident indicated: loss of heat",
  visibleSmoke: "Resident indicated: visible smoke",
  electricalSparking: "Resident indicated: electrical sparking",
};

export function contextStatements(context: RequestContext | undefined): string[] {
  if (!context) return [];
  return (Object.keys(CONTEXT_STATEMENTS) as (keyof RequestContext)[])
    .filter((k) => context[k])
    .map((k) => CONTEXT_STATEMENTS[k]);
}

function fullText(input: Pick<ParsedClassificationInput, "title" | "description">): string {
  // Title is included because residents often put the key fact there ("GAS SMELL").
  return input.title ? `${input.title}. ${input.description}` : input.description;
}

function firstMatch(text: string, patterns: RegExp[], excludeFollowing?: RegExp, excludeClause?: RegExp): TextMatch[] {
  const all: TextMatch[] = [];
  for (const p of patterns) {
    for (const m of findMatches(text, p)) {
      if (excludeFollowing && excludeFollowing.test(text.slice(m.index + m.match.length))) continue;
      if (excludeClause && excludeClause.test(m.clause)) continue;
      all.push(m);
    }
  }
  return all.sort((a, b) => a.index - b.index);
}

function hasSevereCold(text: string): { severe: boolean; evidence?: string } {
  const words = findMatches(text, SEVERE_COLD_WORDS).filter((m) => !m.negated);
  if (words.length > 0) return { severe: true, evidence: words[0].clause };
  for (const m of findMatches(text, TEMPERATURE)) {
    const value = Number.parseInt(m.match, 10);
    if (!Number.isNaN(value) && value <= SEVERE_COLD_MAX_F) return { severe: true, evidence: m.clause };
  }
  return { severe: false };
}

export function evaluateSafety(input: ParsedClassificationInput): SafetyReport {
  const text = fullText(input);
  const context = input.context ?? {};
  const triggered: TriggeredSafetyRule[] = [];
  const negated: NegatedMention[] = [];

  for (const rule of SAFETY_RULES) {
    const matches = firstMatch(text, rule.patterns, rule.excludeFollowing, rule.excludeClause);
    const active = matches.filter((m) => !m.negated);
    const fromContext = rule.contextFlag && context[rule.contextFlag];

    if (fromContext) {
      triggered.push(toTriggered(rule, CONTEXT_STATEMENTS[rule.contextFlag!], false, false));
      continue;
    }

    // "It was sparking earlier but it stopped sparking": the latest statement wins.
    const lastCeased = matches.filter((m) => m.ceased).at(-1);
    const latestIsCeased = lastCeased !== undefined && active.every((m) => m.index < lastCeased.index);

    if (active.length > 0 && !latestIsCeased) {
      // Prefer a non-speculative match as the evidence if one exists.
      const best = active.find((m) => !m.speculative) ?? active[0];
      const speculative = !active.some((m) => !m.speculative);
      triggered.push(toTriggered(rule, best.clause, speculative, false));
      continue;
    }

    const ceased = matches.find((m) => m.ceased);
    if (ceased) {
      // "It was sparking but stopped" is not proof of safety: keep it in front of a human.
      triggered.push(toTriggered(rule, ceased.clause, false, true));
      continue;
    }

    if (matches.length > 0) {
      negated.push({ ruleId: rule.id, label: rule.label, evidence: toEvidence(matches[0].clause) });
    }
  }

  // Heat loss: Emergency with severe cold, Urgent otherwise (needs temperature info).
  const heatMatches = firstMatch(text, NO_HEAT_PATTERNS).filter((m) => !m.negated);
  const heatEvidence = context.noHeat ? CONTEXT_STATEMENTS.noHeat : heatMatches[0]?.clause;
  if (heatEvidence) {
    const cold = hasSevereCold(text);
    triggered.push({
      ruleId: cold.severe ? "NO_HEAT_SEVERE_COLD" : "NO_HEAT",
      label: cold.severe ? "Loss of heat in severe cold" : "Loss of heat",
      level: cold.severe ? "Emergency" : "Urgent",
      hazardType: cold.severe ? "Loss of heat in severe cold" : "Loss of essential heat service",
      evidence: toEvidence(cold.severe && cold.evidence ? cold.evidence : heatEvidence),
      speculative: false,
      ceased: false,
      trade: "HVAC",
      question: cold.severe ? undefined : "What is the current indoor temperature, and is the whole unit without heat?",
    });
  }

  // Safety net: a hazard word the rules could not interpret goes to a person.
  const unmatched: UnmatchedHazardTerm[] = [];
  if (triggered.length === 0 && negated.length === 0) {
    const hit = findMatches(text, HAZARD_TERMS).find((m) => !m.negated);
    if (hit) unmatched.push({ term: hit.match, evidence: toEvidence(hit.clause) });
  }

  return summarize(triggered, negated, unmatched);
}

function toTriggered(rule: SafetyRule, clause: string, speculative: boolean, ceased: boolean): TriggeredSafetyRule {
  let level: Urgency = rule.level;
  // Hypothetical or stopped hazards go to prompt human review as Urgent, except
  // gas / CO / entrapment, which stay Emergency (conservative escalation).
  if ((speculative && !rule.escalateWhenSpeculative) || ceased) level = "Urgent";
  return {
    ruleId: rule.id,
    label: rule.label,
    level,
    hazardType: rule.hazardType,
    evidence: toEvidence(clause),
    speculative,
    ceased,
    trade: rule.trade,
    secondaryTrades: rule.secondaryTrades,
    question: rule.question,
  };
}

export const UNMATCHED_HAZARD_QUESTION =
  "The request mentions a possible hazard the rules could not interpret. Is there any gas odor, smoke, sparking, flooding or person in danger right now?";

function summarize(triggered: TriggeredSafetyRule[], negated: NegatedMention[], unmatched: UnmatchedHazardTerm[] = []): SafetyReport {
  const minimumUrgency = triggered.reduce<Urgency>((acc, t) => mostSevere(acc, t.level), "Routine");
  const emergencyRules = triggered.filter((t) => t.level === "Emergency");
  const possibleEmergency =
    emergencyRules.length > 0 || triggered.some((t) => t.speculative || t.ceased);
  const questions = unique([
    ...triggered
      .filter((t) => t.speculative || t.ceased || t.level === "Urgent")
      .map((t) => t.question)
      .filter((q): q is string => Boolean(q)),
    ...(unmatched.length > 0 ? [UNMATCHED_HAZARD_QUESTION] : []),
  ]);
  return {
    triggered,
    negated,
    unmatchedHazardTerms: unmatched,
    minimumUrgency,
    safetyHazard: emergencyRules.length > 0 || triggered.some((t) => t.ruleId === "FIRE_SAFETY_EQUIPMENT" || t.ruleId === "STRUCTURAL_CONCERN"),
    hazardTypes: unique(triggered.map((t) => t.hazardType)).slice(0, 5),
    requiresHumanReview: triggered.length > 0 || unmatched.length > 0,
    possibleEmergency,
    questions,
  };
}

export interface SafetyOverrideResult {
  classification: Classification;
  /** Human-readable notes describing every change the safety layer made. */
  overrides: string[];
  /** True when the safety layer raised the urgency (a disagreement with the classifier). */
  escalated: boolean;
}

/**
 * Apply deterministic safety rules on top of any classifier suggestion.
 * Rules may only make the result MORE cautious.
 */
export function applySafetyOverrides(classification: Classification, report: SafetyReport): SafetyOverrideResult {
  const c: Classification = {
    ...classification,
    secondary_trades: [...classification.secondary_trades],
    hazard_types: [...classification.hazard_types],
    clarifying_questions: [...classification.clarifying_questions],
    evidence: [...classification.evidence],
  };
  const overrides: string[] = [];
  let escalated = false;

  if (compareUrgency(report.minimumUrgency, c.urgency) < 0) {
    const rule = report.triggered.find((t) => t.level === report.minimumUrgency);
    overrides.push(
      `Urgency escalated from ${c.urgency} to ${report.minimumUrgency} by safety rule ${rule?.ruleId ?? "(unknown)"}.`,
    );
    c.urgency = report.minimumUrgency;
    escalated = true;
  }

  if (report.safetyHazard && !c.safety_hazard) {
    c.safety_hazard = true;
    overrides.push("Safety hazard flag set by deterministic safety rules.");
  }

  for (const h of report.hazardTypes) {
    if (!c.hazard_types.includes(h) && c.hazard_types.length < 5) c.hazard_types.push(h);
  }

  if ((c.urgency === "Emergency" || report.requiresHumanReview) && !c.requires_human_review) {
    c.requires_human_review = true;
    overrides.push("Human review required by safety policy.");
  }

  if (c.urgency === "Emergency" && c.suggested_assignment !== "On-call Maintenance") {
    overrides.push(`Assignment changed from ${c.suggested_assignment} to On-call Maintenance (emergency routing policy).`);
    c.suggested_assignment = "On-call Maintenance";
  }

  // Speculative or stopped hazards need a human to ask follow-up questions.
  const followUps = report.triggered.filter((t) => t.speculative || t.ceased);
  const unmatched = report.unmatchedHazardTerms ?? [];
  if (unmatched.length > 0) {
    overrides.push(`Clarification flagged: the request mentions "${unmatched[0].term}" but no safety rule could interpret it.`);
  }
  if (followUps.length > 0 || unmatched.length > 0) {
    if (!c.needs_clarification && followUps.length > 0) {
      overrides.push("Clarification flagged: a hazard was described as possible or recently stopped.");
    }
    c.needs_clarification = true;
    for (const q of report.questions) {
      if (!c.clarifying_questions.includes(q) && c.clarifying_questions.length < 4) c.clarifying_questions.push(q);
    }
  }

  return { classification: c, overrides, escalated };
}
