/**
 * Runs the labeled evaluation set (and the six New Request examples) through
 * live Claude and saves the real outputs to src/data/saved-claude-results.json.
 *
 * THIS MAKES PAID API CALLS (one per case, up to two on malformed output:
 * 38 evaluation cases + 6 examples = 44 to 88 requests). It refuses to run unless
 * you pass --confirm-paid-api-calls and ANTHROPIC_API_KEY is set in the
 * environment. The key is never printed or written to disk.
 *
 *   npx tsx scripts/run-claude-evaluation.ts --confirm-paid-api-calls
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EVALUATION_CASES } from "../src/data/evaluationCases.js";
import { EXAMPLE_REQUESTS } from "../src/data/exampleRequests.js";
import type { SavedClaudeEntry, SavedClaudeFile } from "../src/data/savedClaude.js";
import { parseInput } from "../src/lib/classification/engine.js";
import { evaluate } from "../src/lib/evaluation.js";
import { classifyWithClaude, createSdkParse, DEFAULT_MODEL } from "../server/claudeClassifier.js";

if (!process.argv.includes("--confirm-paid-api-calls")) {
  console.error("Refusing to run: this script makes paid Anthropic API calls. Re-run with --confirm-paid-api-calls.");
  process.exit(1);
}
const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error("ANTHROPIC_API_KEY is not set in the environment.");
  process.exit(1);
}
const model = process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
const parse = createSdkParse(apiKey);

async function run(id: string, raw: Parameters<typeof parseInput>[0]): Promise<SavedClaudeEntry> {
  const input = parseInput(raw);
  const outcome = await classifyWithClaude(input, { parse, model, log: (m) => console.warn(`[${id}] ${m}`) });
  console.log(`${id}: ${outcome.source} ${outcome.classification.urgency}/${outcome.classification.trade}`);
  return { id, description: input.description, source: outcome.source, model: outcome.model, classification: outcome.classification };
}

const evaluation: SavedClaudeEntry[] = [];
for (const c of EVALUATION_CASES) evaluation.push(await run(c.id, { description: c.description, context: c.context ?? {} }));

const examples: SavedClaudeEntry[] = [];
for (const ex of EXAMPLE_REQUESTS) {
  examples.push(await run(ex.label, { title: ex.title, description: ex.description, location: ex.location, duration: ex.duration, context: ex.context }));
}

const file: SavedClaudeFile = { model, generatedAt: new Date().toISOString(), examples, evaluation };
const out = fileURLToPath(new URL("../src/data/saved-claude-results.json", import.meta.url));
writeFileSync(out, `${JSON.stringify(file, null, 2)}\n`);

const answered = evaluation.filter((e) => e.source === "claude-live");
const byId = new Map(answered.map((e) => [e.id, e.classification]));
const summary = evaluate(
  EVALUATION_CASES.filter((c) => byId.has(c.id)),
  (c) => byId.get(c.id)!,
);
console.log(`Saved ${out}`);
console.log(
  `Claude answered ${answered.length}/${evaluation.length}; trade ${(summary.tradeAccuracy * 100).toFixed(1)}%, urgency ${(summary.urgencyAccuracy * 100).toFixed(1)}%, emergency recall ${summary.emergencyRecall ?? "n/a"}`,
);
