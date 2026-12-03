/**
 * Deterministic, offline rule-based classifier ("Mode A").
 *
 * It is intentionally simple and readable: keyword scoring picks the trade,
 * a short list of operational rules marks Urgent issues, and the separate
 * safety module (safety.ts) supplies hazard escalation. It is not an LLM and
 * is never labeled as one.
 */
import {
  type AssignmentTeam,
  type Classification,
  type ParsedClassificationInput,
  type Trade,
  type Urgency,
  TRADES,
  mostSevere,
} from "./schema.js";
import { CONTEXT_STATEMENTS, type SafetyReport } from "./safety.js";
import { findMatches, toEvidence, unique, wordCount } from "./text.js";

interface Keyword {
  pattern: RegExp;
  weight: number;
}

const kw = (pattern: RegExp, weight = 2): Keyword => ({ pattern, weight });

/**
 * Trade vocabulary. Weight 2 = a strong signal on its own; weight 1 = supportive.
 * A trade needs a score of at least 2 to count as a secondary trade.
 */
export const TRADE_KEYWORDS: Record<Exclude<Trade, "Other">, Keyword[]> = {
  Plumbing: [
    kw(/\bleak(?:s|ing|ed|y)?\b/i),
    kw(/\bdrip(?:s|ping|py)?\b/i),
    kw(/\bfaucets?\b/i),
    kw(/\bsinks?\b/i),
    kw(/\b(?:toilets?|toliets?|toilit|toilette?)\b/i),
    kw(/\bclog(?:s|ged|gd|d)?\b/i),
    kw(/\bdrain(?:s|ing|ed)?\b/i),
    kw(/\bpipes?\b/i),
    kw(/\bshowers?\b/i),
    kw(/\b(?:bath)?tubs?\b/i),
    kw(/\bsew(?:age|er)\b/i),
    kw(/\bplumbing\b/i),
    kw(/\bwater pressure\b/i),
    kw(/\bbacked up\b|\bbacking up\b/i),
    kw(/\boverflo\w*\b/i),
    kw(/\bhot water\b/i),
    kw(/\bwater heater\b/i),
    kw(/\bflood(?:s|ing|ed)?\b/i),
    kw(/\bwater\b/i, 1),
  ],
  Electrical: [
    kw(/\boutlets?\b/i),
    kw(/\bsockets?\b/i),
    kw(/\bspark(?:s|ing|in|ed|y)?\b/i),
    kw(/\bwir(?:e|es|ing)\b/i),
    kw(/\bbreakers?\b/i),
    kw(/\bcircuits?\b/i),
    kw(/\bfuses?\b/i),
    kw(/\b(?:light )?switch(?:es)?\b/i),
    kw(/\belectric(?:al|ity)?\b/i),
    kw(/\b(?:no power|lost power|power outage|power is out|power out)\b/i),
    kw(/\bflicker(?:s|ing)?\b/i),
    kw(/\blight fixtures?\b/i, 2),
    kw(/\blights?\b/i, 1),
  ],
  HVAC: [
    // "heat" as a service ("no heat"), not as a verb ("the oven won't heat up").
    kw(/\bheat(?:ing)?\b(?!\s+up\b)/i),
    kw(/\bradiators?\b/i),
    kw(/\bboiler\b/i),
    kw(/\bfurnace\b/i),
    kw(/\bthermostat\b/i),
    kw(/\bheaters?\b/i),
    kw(/\bair condition(?:er|ing)\b|\ba\/?c\b/i),
    kw(/\bvent(?:s|ilation)?\b/i),
    kw(/\b(?:exhaust|ceiling) fan\b/i, 1),
    kw(/\bgas\b/i, 1),
  ],
  Appliance: [
    kw(/\bdishwasher\b/i),
    kw(/\b(?:refrigerator|fridge)\b/i),
    kw(/\bfreezer\b/i),
    kw(/\boven\b/i),
    kw(/\b(?:stove|cooktop|burners?)\b/i),
    kw(/\bmicrowave\b/i),
    kw(/\b(?:washer|washing machine)\b/i),
    kw(/\bdryer\b/i),
    kw(/\b(?:garbage )?disposal\b/i),
    kw(/\bice maker\b/i),
    kw(/\bappliances?\b/i),
  ],
  Locksmith: [
    kw(/\blocks?\b/i),
    kw(/\bdeadbolt\b/i),
    kw(/\bkeys?\b/i),
    kw(/\blocked out\b|\blockout\b/i),
    kw(/\b(?:key ?fob|fob)\b/i),
    kw(/\bwon't lock\b|\bwill not lock\b/i),
  ],
  // Also matches misspellings such as "elevater" and "elavator".
  Elevator: [kw(/\bel[ae]v\w{0,3}t[oe]rs?\b/i, 3), kw(/\blift\b/i)],
  "Pest Control": [
    kw(/\b(?:mice|mouse)\b/i),
    kw(/\brats?\b/i),
    kw(/\brodents?\b/i),
    kw(/\b(?:cock)?roach(?:es)?\b/i),
    kw(/\bbed ?bugs?\b/i, 3),
    kw(/\bbugs?\b/i),
    kw(/\bants\b/i),
    kw(/\btermites?\b/i),
    kw(/\bpests?\b/i),
    kw(/\bdroppings\b/i),
    kw(/\b(?:wasps?|hornets?)\b/i),
    kw(/\binfest(?:ed|ation)\b/i),
  ],
  "General Maintenance": [
    kw(/\bcabinets?\b/i),
    kw(/\bdrawers?\b/i),
    kw(/\bhinges?\b/i),
    kw(/\bpaint(?:ing|ed)?\b/i),
    kw(/\bdrywall\b|\bplaster\b/i),
    kw(/\btiles?\b/i),
    kw(/\bwindows?\b/i),
    kw(/\bblinds\b/i),
    kw(/\bscreens?\b/i),
    kw(/\bfloor ?boards?\b/i),
    kw(/\bsqueak(?:s|y|ing)?\b/i),
    kw(/\bhandles?\b/i),
    kw(/\bclosets?\b/i),
    kw(/\bshel(?:f|ves)\b/i),
    kw(/\bcaulk(?:ing)?\b/i),
    kw(/\bbaseboards?\b/i),
    kw(/\bcountertops?\b/i),
    kw(/\b(?:mold|mould|mildew)\b/i),
    kw(/\blight ?bulbs?\b/i),
    kw(/\bdoors?\b/i, 1),
    kw(/\bsmoke (?:detector|alarm)s?\b/i, 1),
  ],
  Structural: [
    kw(/\b(?:ceiling|wall|foundation|beam|floor)\b[^.!?;,]{0,20}\bcrack(?:s|ed|ing)?\b/i, 3),
    kw(/\bcracks?\b[^.!?;,]{0,20}\b(?:ceiling|wall|foundation|beam)\b/i, 3),
    kw(/\bfoundation\b/i),
    kw(/\b(?:beams?|joists?)\b/i),
    kw(/\bsagg(?:ing|s)\b|\bbulging\b|\bbuckling\b/i),
    kw(/\bcollaps\w*\b|\bcaving in\b|\bcaved in\b/i, 3),
    kw(/\bbalcony\b/i),
    kw(/\bload[- ]bearing\b/i),
  ],
};

interface OperationalRule {
  id: string;
  label: string;
  trade: Trade;
  patterns: RegExp[];
  contextFlag?: "activeLeak";
}

/** Operational issues that need prompt attention but are not, by themselves, emergencies. */
export const URGENT_RULES: OperationalRule[] = [
  {
    id: "ACTIVE_LEAK",
    label: "Persistent or active leak",
    trade: "Plumbing",
    contextFlag: "activeLeak",
    patterns: [
      /\b(?:leak(?:s|ing)?|dripping|drips|water (?:is )?coming)\b[^.!?;,]{0,35}\b(?:ceiling|pipes?|under (?:the )?(?:\w+ )?sink|walls?|floor|water heater|toilet|radiator|upstairs|tub|light)\b/i,
      /\b(?:ceiling|pipes?|walls?|water heater|toilet|radiator|tub)\b[^.!?;,]{0,25}\b(?:leak(?:s|ing)?|dripping)\b/i,
    ],
  },
  {
    id: "NO_HOT_WATER",
    label: "Loss of hot water",
    trade: "Plumbing",
    patterns: [
      /\bno\s+hot\s+water\b/i,
      /\bhot water\b[^.!?;,]{0,25}\b(?:not working|isn't working|is out|gone|stopped|went out|ran out)\b/i,
      /\bwater heater\b[^.!?;,]{0,25}\b(?:not working|isn't working|broken|stopped|went out)\b/i,
    ],
  },
  {
    id: "NO_WATER",
    label: "No running water",
    trade: "Plumbing",
    patterns: [/\bno (?:running )?water\b(?!\s+(?:near|on|in|around|leak))/i],
  },
  {
    id: "BLOCKAGE",
    label: "Significant plumbing blockage or overflow",
    trade: "Plumbing",
    patterns: [
      /\b(?:toilet|toilit|toliet|sink|tub|shower|drain)s?\b[^.!?;,]{0,30}\b(?:overflo\w*|backed up|backing up|completely clogged|fully clogged|won't flush|will not flush|not flushing|doesn't flush)\b/i,
      // overflows, overflowing, overflowed and misspellings like "overflowng"; not the noun "overflow".
      /\boverfl\w*(?:s|ng|n|ed)\b/i,
    ],
  },
  { id: "SEWAGE", label: "Sewage backup", trade: "Plumbing", patterns: [/\bsew(?:age|er)\b/i] },
  {
    id: "REFRIGERATION",
    label: "Refrigerator or freezer not working",
    trade: "Appliance",
    patterns: [
      /\b(?:fridge|refrigerator|freezer)\b[^.!?;,]{0,40}\b(?:not cooling|isn't cooling|stopped (?:working|cooling)|not working|isn't working|is warm|warm|died|broken|won't turn on|is out)\b/i,
    ],
  },
  {
    id: "NO_POWER",
    label: "Loss of power to the unit",
    trade: "Electrical",
    patterns: [/\b(?:no power|lost power|power (?:is )?out|power outage)\b/i],
  },
  {
    id: "SECURITY_LOCK",
    label: "Entrance lock or security problem",
    trade: "Locksmith",
    patterns: [
      /\b(?:front|entrance|entry|building|lobby|main|apartment|unit)\s+door\b[^.!?;,]{0,30}\b(?:won't|will not|doesn't|does not|can't|cannot|isn't|not)\s+(?:lock|locking|close|closing|latch)/i,
      /\b(?:locks?|deadbolts?)\b[^.!?;,]{0,25}\b(?:broken|jammed|stuck|won't turn|doesn't work|not working|isn't working)\b/i,
      /\blocked out\b/i,
    ],
  },
  {
    id: "PEST_SERIOUS",
    label: "Serious pest complaint",
    trade: "Pest Control",
    patterns: [/\b(?:rats?|bed ?bugs?|infest(?:ed|ation)|droppings|mice|rodents?)\b/i],
  },
  {
    id: "ELEVATOR_OUT",
    label: "Elevator out of service",
    trade: "Elevator",
    patterns: [
      /\b(?:el[ae]v\w{0,3}t[oe]r|lift)s?\b[^.!?;,]{0,30}\b(?:out of service|not working|isn't working|broke|broken|stuck|stopped|down|won't move)\b/i,
    ],
  },
  {
    id: "MOLD_SPREADING",
    label: "Spreading mold",
    trade: "General Maintenance",
    patterns: [
      /\b(?:mold|mould)\b[^.!?;,]{0,30}\b(?:spreading|everywhere|growing|large|keeps coming back)\b/i,
      /\b(?:black|spreading) (?:mold|mould)\b/i,
    ],
  },
  {
    id: "WINDOW_SECURITY",
    label: "Window will not close or is broken",
    trade: "General Maintenance",
    patterns: [/\bwindows?\b[^.!?;,]{0,25}\b(?:won't (?:close|lock)|will not (?:close|lock)|shattered|smashed|broken glass)\b/i],
  },
];

const INTERMITTENT = /\b(?:sometimes|occasionally|intermittent(?:ly)?|on and off|every now and then|once in a while)\b/i;
const VAGUE_WORDS = /\b(?:something|somethings|wrong|weird|issue|problem|broken|acting up|not right|strange)\b/i;

export const CLARIFYING_QUESTIONS: Record<Trade, string[]> = {
  Plumbing: [
    "Is water actively leaking right now, and roughly how fast?",
    "Is the water near any outlets, lights, or electrical fixtures?",
  ],
  Electrical: [
    "Is anything sparking, smoking, or hot to the touch right now?",
    "Which outlets, switches, or rooms are affected?",
  ],
  HVAC: [
    "What is the current indoor temperature, if known?",
    "Is the whole unit without heat or cooling, or only one room?",
  ],
  Appliance: [
    "Does the issue prevent normal use of the appliance?",
    "Is there any leaking, burning smell, or unusual noise?",
  ],
  Locksmith: ["Can the door currently be secured?", "Is anyone locked out right now?"],
  Elevator: ["Is anyone inside the elevator right now?", "Which elevator and floor are affected?"],
  "Pest Control": ["What kind of pest was seen, and how often?", "Which rooms are affected?"],
  "General Maintenance": ["Which room and fixture are affected?", "Is the damage getting worse?"],
  Structural: ["Is the damage getting worse, and is anything falling from it?", "Has anyone been injured?"],
  Other: [
    "Which fixture, appliance, or area is affected?",
    "What exactly is happening (for example a leak, no power, a noise, or visible damage)?",
    "When did the problem start?",
  ],
};

const DEFAULT_TEAM: Record<Trade, AssignmentTeam> = {
  Plumbing: "Plumbing Team",
  Electrical: "Electrical Team",
  HVAC: "HVAC Team",
  Appliance: "General Maintenance",
  Locksmith: "General Maintenance",
  Elevator: "External Specialist Review",
  "Pest Control": "External Specialist Review",
  "General Maintenance": "General Maintenance",
  Structural: "External Specialist Review",
  Other: "General Maintenance",
};

/** Routing policy: every emergency goes to on-call first; otherwise by trade. */
export function defaultAssignment(trade: Trade, urgency: Urgency): AssignmentTeam {
  return urgency === "Emergency" ? "On-call Maintenance" : DEFAULT_TEAM[trade];
}

export interface TradeScore {
  trade: Trade;
  score: number;
  /** Position of the first keyword; earlier mentions usually name the subject. */
  firstIndex: number;
  keywords: string[];
  firstClause?: string;
}

export function scoreTrades(text: string): TradeScore[] {
  const scores: TradeScore[] = [];
  for (const trade of TRADES) {
    if (trade === "Other") continue;
    let score = 0;
    const keywords: string[] = [];
    let firstClause: string | undefined;
    let firstIndex = Infinity;
    for (const { pattern, weight } of TRADE_KEYWORDS[trade]) {
      const matches = findMatches(text, pattern);
      if (matches.length === 0) continue;
      // Negated words still hint at the domain but count half: in "small tile crack,
      // no leaks" the request is about tile, not plumbing.
      score += matches.some((m) => !m.negated) ? weight : weight / 2;
      keywords.push(matches[0].match.toLowerCase());
      if (matches[0].index < firstIndex) {
        firstIndex = matches[0].index;
        firstClause = matches[0].clause;
      }
    }
    if (score > 0) scores.push({ trade, score, firstIndex, keywords: unique(keywords), firstClause });
  }
  return scores.sort((a, b) => b.score - a.score || a.firstIndex - b.firstIndex);
}

export interface RuleSignal {
  id: string;
  label: string;
  kind: "urgent-rule" | "trade-keywords" | "ambiguity";
  detail: string;
}

export interface RuleBasedResult {
  classification: Classification;
  signals: RuleSignal[];
}

function quote(s: string): string {
  return `"${s}"`;
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/**
 * Classify a request with deterministic rules. The safety report is passed in
 * (rather than recomputed) so every mode shares exactly one safety evaluation.
 */
export function classifyWithRules(input: ParsedClassificationInput, safety: SafetyReport): RuleBasedResult {
  const text = input.title ? `${input.title}. ${input.description}` : input.description;
  const signals: RuleSignal[] = [];

  // 1. Trade scores from vocabulary.
  const scores = scoreTrades(text);
  for (const s of scores.slice(0, 4)) {
    signals.push({ id: `TRADE_${s.trade.toUpperCase().replace(/\s+/g, "_")}`, label: `${s.trade} vocabulary`, kind: "trade-keywords", detail: `score ${s.score}: ${s.keywords.join(", ")}` });
  }

  // 2. Operational urgent rules (non-negated matches only).
  const urgentHits: { rule: OperationalRule; clause: string }[] = [];
  for (const rule of URGENT_RULES) {
    if (rule.contextFlag && input.context?.[rule.contextFlag]) {
      urgentHits.push({ rule, clause: CONTEXT_STATEMENTS[rule.contextFlag] });
      continue;
    }
    for (const p of rule.patterns) {
      const hit = findMatches(text, p).find((m) => !m.negated);
      if (hit) {
        urgentHits.push({ rule, clause: hit.clause });
        break;
      }
    }
  }
  for (const h of urgentHits) {
    signals.push({ id: h.rule.id, label: h.rule.label, kind: "urgent-rule", detail: toEvidence(h.clause, 120) });
  }

  // 3. Urgency = the most severe of safety floor and operational rules.
  let urgency: Urgency = safety.minimumUrgency;
  if (urgentHits.length > 0) urgency = mostSevere(urgency, "Urgent");

  // 4. Primary trade: the highest-risk issue wins. Prefer the trade of the most
  //    severe safety rule, then of an urgent operational rule, then vocabulary.
  const topHazards = safety.triggered.filter((t) => t.level === safety.minimumUrgency);
  const severeRule = topHazards.find((t) => t.trade);
  // Hazards like fire/smoke have no trade of their own: score only the clause that
  // describes the hazard ("burning smell from the OUTLET"), not the whole message.
  const hazardClauseTrade = topHazards.length > 0 ? scoreTrades(topHazards[0].evidence)[0] : undefined;
  const strongestScore = scores[0];
  let trade: Trade;
  if (severeRule?.trade) trade = severeRule.trade;
  else if (hazardClauseTrade && safety.minimumUrgency === "Emergency") trade = hazardClauseTrade.trade;
  else if (urgentHits.length > 0 && safety.minimumUrgency !== "Emergency") trade = urgentHits[0].rule.trade;
  else if (strongestScore && strongestScore.score >= 1) trade = strongestScore.trade;
  else trade = "Other";

  if (trade === "Other" && strongestScore && strongestScore.score >= 2) trade = strongestScore.trade;

  // 5. Secondary trades: other trades with a strong signal, plus rule-implied ones.
  const secondary = unique<Trade>([
    ...safety.triggered.flatMap((t) => [...(t.trade ? [t.trade] : []), ...(t.secondaryTrades ?? [])]),
    ...urgentHits.map((h) => h.rule.trade),
    ...scores.filter((s) => s.score >= 2).map((s) => s.trade),
  ])
    .filter((t) => t !== trade && t !== "Other")
    .slice(0, 3);

  // 6. Clarification: unknown trade, vague text, intermittent faults, or missing temperature.
  const questions: string[] = [];
  const words = wordCount(input.description);
  const vague =
    safety.triggered.length === 0 &&
    (strongestScore?.score ?? 0) < 2 &&
    (words < 6 || VAGUE_WORDS.test(input.description));
  // One or two words ("Fridge.") name a thing but not the problem.
  const tooShort = words < 3;
  if (trade === "Other" || vague || tooShort) {
    questions.push(...CLARIFYING_QUESTIONS[trade === "Other" ? "Other" : trade]);
    signals.push({
      id: "AMBIGUOUS",
      label: "Ambiguous description",
      kind: "ambiguity",
      detail: tooShort ? "Too short to describe a problem" : "Few recognizable maintenance terms",
    });
  }
  if (INTERMITTENT.test(text) && urgency === "Routine") {
    questions.push(CLARIFYING_QUESTIONS[trade][0]);
    signals.push({ id: "INTERMITTENT", label: "Intermittent issue", kind: "ambiguity", detail: "Described as happening only sometimes" });
  }
  for (const q of safety.questions) questions.push(q);
  const clarifyingQuestions = unique(questions).slice(0, 4);
  const needsClarification = clarifyingQuestions.length > 0;

  // 7. Evidence: exact clauses from the text (or trusted context statements).
  const evidence = unique([
    ...safety.triggered.map((t) => t.evidence),
    ...urgentHits.map((h) => toEvidence(h.clause)),
    ...(strongestScore?.firstClause ? [toEvidence(strongestScore.firstClause)] : []),
  ]).filter(Boolean).slice(0, 5);

  // 8. A short, evidence-grounded rationale (not hidden reasoning).
  const rationale: string[] = [];
  const emergencyRules = safety.triggered.filter((t) => t.level === "Emergency");
  if (emergencyRules.length > 0) {
    rationale.push(`Safety rules matched: ${emergencyRules.map((t) => lowerFirst(t.label)).join("; ")}.`);
  } else if (safety.triggered.length > 0) {
    rationale.push(`Possible risk noted: ${safety.triggered.map((t) => lowerFirst(t.label) + (t.speculative ? " (described as possible)" : t.ceased ? " (described as stopped)" : "")).join("; ")}.`);
  }
  if (trade === "Other") rationale.push("No specific maintenance category could be identified from the text.");
  else if (strongestScore && strongestScore.trade === trade) rationale.push(`Trade is ${trade} based on ${strongestScore.keywords.slice(0, 3).map(quote).join(", ")}.`);
  else rationale.push(`Trade is ${trade} because the highest-risk issue falls under it.`);
  if (urgency === "Urgent" && urgentHits.length > 0) rationale.push(`Urgent because of: ${urgentHits.map((h) => lowerFirst(h.rule.label)).join("; ")}.`);
  if (urgency === "Routine") rationale.push("No hazard or loss of an essential service was identified, so it is Routine.");
  if (secondary.length > 0 && scores.filter((s) => s.score >= 2).length > 1) rationale.push("Multiple issues are described; the highest-risk issue sets the priority.");
  if (safety.negated.length > 0) rationale.push(`Negated mentions were not treated as active hazards (${safety.negated.map((n) => lowerFirst(n.label)).join("; ")}).`);
  let rationaleText = rationale.join(" ");
  if (rationaleText.length > 600) rationaleText = rationaleText.slice(0, 597) + "...";

  const classification: Classification = {
    trade,
    secondary_trades: secondary,
    urgency,
    safety_hazard: safety.safetyHazard,
    hazard_types: safety.hazardTypes,
    needs_clarification: needsClarification,
    clarifying_questions: clarifyingQuestions,
    rationale: rationaleText,
    evidence,
    suggested_assignment: defaultAssignment(trade, urgency),
    requires_human_review: urgency === "Emergency" || safety.requiresHumanReview || needsClarification,
  };

  return { classification, signals };
}
