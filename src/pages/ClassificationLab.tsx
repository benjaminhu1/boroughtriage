import { Check, Copy, Loader2, Minus, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { ClarifyingQuestions, ClassificationFields, EmergencyBanner, Rationale, SafetyRulesTable } from "../components/classification/ClassificationViews";
import { SourceLabel } from "../components/ui/badges";
import { Button, cn, EmptyState, FieldLabel, inputClass, PageHeader, Panel, Select, textareaClass } from "../components/ui/primitives";
import { EVALUATION_CASES, type EvaluationCategory } from "../data/evaluationCases";
import { HOLDOUT_CASES } from "../data/holdoutCases";
import { EXAMPLE_REQUESTS } from "../data/exampleRequests";
import { claudeAnswered, SAVED_CLAUDE } from "../data/savedClaude";
import { classifyLive, LiveClassificationError } from "../lib/api";
import { classifyRuleBased, type ClassificationOutcome } from "../lib/classification/engine";
import { evaluateSafety, type SafetyReport } from "../lib/classification/safety";
import { evaluate, type EvaluationSummary } from "../lib/evaluation";
import { formatDateTime, formatPercent } from "../lib/formatters";
import { useWorkspace } from "../state/WorkspaceContext";
import { MAX_DESCRIPTION_LENGTH, type Classification, type ClassificationSource, type RequestContext } from "../types";

interface Scenario {
  id: string;
  label: string;
  title?: string;
  description: string;
  context: RequestContext;
}

const SCENARIOS: Scenario[] = [
  ...EXAMPLE_REQUESTS.map((e) => ({ id: e.label, label: e.label, title: e.title, description: e.description, context: e.context })),
  ...EVALUATION_CASES.map((c) => ({ id: c.id, label: `${c.id} (${c.category})`, description: c.description, context: c.context ?? {} })),
];

const CONTEXT_OPTIONS: { key: keyof RequestContext; label: string }[] = [
  { key: "activeLeak", label: "Active leak" },
  { key: "noHeat", label: "No heat" },
  { key: "visibleSmoke", label: "Visible smoke" },
  { key: "electricalSparking", label: "Sparking" },
];

const CATEGORY_LABELS: Record<EvaluationCategory, string> = {
  normal: "Normal",
  emergency: "Emergency",
  "negated-hazard": "Negated hazard",
  ambiguous: "Ambiguous",
  typo: "Typos",
  mixed: "Mixed issues",
  "prompt-injection": "Prompt injection",
  incomplete: "Incomplete",
};

interface LabResult {
  source: ClassificationSource;
  model?: string;
  classification: Classification;
  safety: SafetyReport;
  outcome?: ClassificationOutcome;
}

const COMPARED_FIELDS: { key: keyof Classification; label: string }[] = [
  { key: "trade", label: "Primary trade" },
  { key: "secondary_trades", label: "Secondary trades" },
  { key: "urgency", label: "Urgency" },
  { key: "safety_hazard", label: "Safety hazard" },
  { key: "suggested_assignment", label: "Suggested team" },
  { key: "requires_human_review", label: "Human review" },
  { key: "needs_clarification", label: "Needs clarification" },
];

function show(value: unknown): string {
  if (Array.isArray(value)) return value.length ? value.join(", ") : "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

function JsonView({ value, testId }: { value: unknown; testId: string }) {
  const { notify } = useWorkspace();
  const [copied, setCopied] = useState(false);
  const json = JSON.stringify(value, null, 2);
  return (
    <div className="overflow-hidden rounded-[10px] border border-line">
      <div className="flex items-center justify-between border-b border-line bg-mist/60 px-3 py-1.5">
        <span className="text-xs text-muted">Validated JSON</span>
        <Button
          size="sm"
          variant="ghost"
          data-testid={`${testId}-copy`}
          onClick={async () => {
            const ok = await copyText(json);
            setCopied(ok);
            notify(ok ? "JSON copied to the clipboard." : "Copy failed. Select the text and copy it manually.", ok ? "success" : "error");
            if (ok) setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? "Copied" : "Copy JSON"}
        </Button>
      </div>
      <pre data-testid={testId} className="max-h-80 overflow-auto bg-surface p-3 font-mono text-xs leading-relaxed text-ink">
        {json}
      </pre>
    </div>
  );
}

function ResultColumn({ title, result, empty, testId }: { title: string; result: LabResult | null; empty: ReactNode; testId: string }) {
  return (
    <Panel className="min-w-0 overflow-hidden" data-testid={testId}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h3 className="text-[14px] font-semibold">{title}</h3>
        {result && <SourceLabel source={result.source} model={result.model} />}
      </div>
      {!result ? (
        <div className="px-4 py-10 text-center text-[13px] text-muted">{empty}</div>
      ) : (
        <div className="space-y-4 px-4 py-4">
          {result.outcome?.notice && <p className="rounded-[10px] border border-urgent-line bg-urgent-soft px-3 py-2 text-[13px] text-urgent">{result.outcome.notice}</p>}
          {result.classification.urgency === "Emergency" && <EmergencyBanner />}
          <ClassificationFields c={result.classification} />
          <Rationale c={result.classification} overrides={result.outcome?.overrides} disagreement={result.outcome?.disagreement} removedEvidence={result.outcome?.removedEvidence} />
          <ClarifyingQuestions c={result.classification} />
          <div>
            <h4 className="mb-1 text-[13px] font-medium">Safety rules triggered</h4>
            <SafetyRulesTable safety={result.safety} />
          </div>
          <JsonView value={result.classification} testId={`${testId}-json`} />
        </div>
      )}
    </Panel>
  );
}

/** One tick per case: solid where the classifier got it right, red where it missed. */
function CaseTicks({ outcomes, label }: { outcomes: boolean[]; label: string }) {
  return (
    <div className="flex h-4 gap-[2px]" role="img" aria-label={label}>
      {outcomes.map((ok, i) => (
        <span key={i} className={cn("max-w-[10px] flex-1 rounded-[2px]", ok ? "bg-ink-2/25" : "bg-emergency")} />
      ))}
    </div>
  );
}

function TickLegend() {
  return (
    <span className="flex items-center gap-3 text-[12px] text-muted" aria-hidden>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-[5px] rounded-[2px] bg-ink-2/25" />
        Correct
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-3 w-[5px] rounded-[2px] bg-emergency" />
        Missed
      </span>
    </span>
  );
}

function Metric({ label, value, note, ticks }: { label: string; value: string; note?: string; ticks?: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5">
      <dt className="text-[13px] text-ink-2">{label}</dt>
      <dd className="text-[20px] leading-none font-medium tracking-[-0.02em] tabular-nums">{value}</dd>
      {ticks && <dd className="col-span-2">{ticks}</dd>}
      {note && <dd className="col-span-2 text-[12px] text-muted">{note}</dd>}
    </div>
  );
}

function SummaryMetrics({ summary }: { summary: EvaluationSummary }) {
  const emergencies = summary.results.filter((r) => r.expectedUrgency === "Emergency");
  const tradeHits = summary.results.filter((r) => r.tradeCorrect).length;
  const urgencyHits = summary.results.filter((r) => r.urgencyCorrect).length;
  return (
    <dl className="space-y-4">
      <Metric
        label="Trade accuracy"
        value={formatPercent(summary.tradeAccuracy, 1)}
        note={`${tradeHits} of ${summary.evaluated}`}
        ticks={<CaseTicks outcomes={summary.results.map((r) => r.tradeCorrect)} label={`Trade: ${tradeHits} of ${summary.evaluated} correct`} />}
      />
      <Metric
        label="Urgency accuracy"
        value={formatPercent(summary.urgencyAccuracy, 1)}
        note={`${urgencyHits} of ${summary.evaluated}`}
        ticks={<CaseTicks outcomes={summary.results.map((r) => r.urgencyCorrect)} label={`Urgency: ${urgencyHits} of ${summary.evaluated} correct`} />}
      />
      <Metric
        label="Emergency recall"
        value={formatPercent(summary.emergencyRecall, 1)}
        note={`${summary.labeledEmergencies - summary.emergenciesMissed} of ${summary.labeledEmergencies} emergencies caught`}
        ticks={
          <CaseTicks
            outcomes={emergencies.map((r) => r.actualUrgency === "Emergency")}
            label={`${summary.labeledEmergencies - summary.emergenciesMissed} of ${summary.labeledEmergencies} emergencies caught`}
          />
        }
      />
      <Metric label="Over-escalations" value={String(summary.overEscalations)} note="Labeled lower, classified Emergency" />
    </dl>
  );
}

export default function ClassificationLab() {
  const { liveStatus, accessToken, setAccessToken } = useWorkspace();
  const [scenarioId, setScenarioId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [context, setContext] = useState<RequestContext>({});
  const [inputError, setInputError] = useState<string | null>(null);
  const [rule, setRule] = useState<LabResult | null>(null);
  const [claude, setClaude] = useState<LabResult | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const liveAvailable = Boolean(liveStatus?.liveEnabled);
  const input = { title, description, context };

  function clearResults() {
    setRule(null);
    setClaude(null);
    setLiveError(null);
  }

  function pickScenario(id: string) {
    setScenarioId(id);
    const s = SCENARIOS.find((x) => x.id === id);
    setTitle(s?.title ?? "");
    setDescription(s?.description ?? "");
    setContext(s?.context ?? {});
    setInputError(null);
    clearResults();
  }

  function validate(): boolean {
    if (!description.trim()) {
      setInputError("Enter a description or pick a scenario.");
      return false;
    }
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      setInputError(`Descriptions are limited to ${MAX_DESCRIPTION_LENGTH} characters.`);
      return false;
    }
    setInputError(null);
    return true;
  }

  function runRules() {
    if (!validate()) return;
    const outcome = classifyRuleBased(input);
    setRule({ source: outcome.source, classification: outcome.classification, safety: outcome.safety, outcome });
  }

  async function runLive() {
    if (!validate()) return;
    setLiveLoading(true);
    setLiveError(null);
    try {
      const outcome = await classifyLive(input, accessToken);
      setClaude({ source: outcome.source, model: outcome.model, classification: outcome.classification, safety: outcome.safety, outcome });
    } catch (error) {
      setLiveError(error instanceof LiveClassificationError ? error.message : "Live classification failed unexpectedly.");
    } finally {
      setLiveLoading(false);
    }
  }

  // A saved Claude output applies only to the unedited scenario text it was produced for.
  const savedEntry = useMemo(() => {
    const pool = [...SAVED_CLAUDE.examples, ...SAVED_CLAUDE.evaluation];
    const entry = pool.find((e) => e.id === scenarioId);
    return entry && entry.description === description.trim() ? entry : null;
  }, [scenarioId, description]);

  function loadSaved() {
    if (!savedEntry) return;
    setClaude({
      source: claudeAnswered(savedEntry) ? "claude-saved" : savedEntry.source,
      model: savedEntry.model,
      classification: savedEntry.classification,
      safety: evaluateSafety({ title, description, context }),
    });
  }

  const differences = rule && claude ? COMPARED_FIELDS.filter((f) => show(rule.classification[f.key]) !== show(claude.classification[f.key])) : [];

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader title="Classification lab" subtitle="Run one request through each classifier, then see how they score on hand-labeled cases." />

      <Panel className="mb-5 p-4">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="space-y-3">
            <Select label="Scenario" value={scenarioId} onChange={(e) => pickScenario(e.target.value)}>
              <option value="">Custom input</option>
              <optgroup label="New request examples">
                {SCENARIOS.slice(0, EXAMPLE_REQUESTS.length).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Evaluation cases">
                {SCENARIOS.slice(EXAMPLE_REQUESTS.length).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
            </Select>
            <div>
              <FieldLabel htmlFor="lab-description" hint={`${description.length}/${MAX_DESCRIPTION_LENGTH}`}>
                Request description
              </FieldLabel>
              <textarea
                id="lab-description"
                rows={4}
                className={cn(inputClass, textareaClass, inputError && "border-emergency")}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clearResults();
                }}
                placeholder="Type any maintenance request, including tricky phrasing or typos."
              />
              {inputError && (
                <p role="alert" className="mt-1 text-xs text-emergency">
                  {inputError}
                </p>
              )}
            </div>
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1.5">
              <legend className="mb-1 text-[13px] text-muted">Context checkboxes</legend>
              {CONTEXT_OPTIONS.map((o) => (
                <label key={o.key} className="flex items-center gap-1.5 text-[13px]">
                  <input
                    type="checkbox"
                    checked={Boolean(context[o.key])}
                    onChange={(e) => {
                      setContext({ ...context, [o.key]: e.target.checked });
                      clearResults();
                    }}
                  />
                  {o.label}
                </label>
              ))}
            </fieldset>
          </div>

          <div className="space-y-2 lg:border-l lg:border-line lg:pl-4">
            <Button variant="primary" className="w-full" onClick={runRules}>
              Run rule-based
            </Button>
            <Button className="w-full" disabled={!liveAvailable || liveLoading} onClick={runLive}>
              {liveLoading && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {liveLoading ? "Calling Claude…" : "Run live Claude"}
            </Button>
            {liveAvailable && liveStatus?.accessTokenRequired && (
              <input
                type="password"
                aria-label="Live access token"
                autoComplete="off"
                className={cn(inputClass, "h-8 text-[13px]")}
                placeholder="Access token (memory only)"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
              />
            )}
            <p className="text-xs text-muted" data-testid="lab-live-status">
              {liveAvailable
                ? `Live mode is on (${liveStatus?.model}). Each run is a paid API call made by the server.`
                : liveStatus?.message ?? "Checking whether live classification is configured…"}
            </p>
            {savedEntry && (
              <Button className="w-full" onClick={loadSaved}>
                Show saved Claude result
              </Button>
            )}
            {scenarioId && !savedEntry && (
              <p className="text-xs text-muted">No saved Claude result exists for this scenario.</p>
            )}
          </div>
        </div>
      </Panel>

      {liveError && (
        <p role="alert" className="mb-4 rounded-[10px] border border-emergency-line bg-emergency-soft px-3 py-2 text-[13px] text-emergency-ink">
          {liveError}
        </p>
      )}

      {rule && claude && (
        <Panel className="mb-5 p-4" data-testid="lab-comparison">
          <h2 className="mb-2 text-[15px] font-semibold">
            {differences.length === 0 ? "Both classifiers agree on every field" : `Classifiers disagree on ${differences.length} field${differences.length === 1 ? "" : "s"}`}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-[13px]">
              <thead className="text-muted">
                <tr className="border-b border-line">
                  <th className="py-1.5 pr-3 font-normal">Field</th>
                  <th className="py-1.5 pr-3 font-normal">Rule-based</th>
                  <th className="py-1.5 pr-3 font-normal">Claude</th>
                  <th className="py-1.5 font-normal">Match</th>
                </tr>
              </thead>
              <tbody>
                {COMPARED_FIELDS.map((f) => {
                  const same = show(rule.classification[f.key]) === show(claude.classification[f.key]);
                  return (
                    <tr key={f.key} className={cn("border-b border-line-soft", !same && "bg-urgent-soft")}>
                      <td className="py-1.5 pr-3">{f.label}</td>
                      <td className="py-1.5 pr-3">{show(rule.classification[f.key])}</td>
                      <td className="py-1.5 pr-3">{show(claude.classification[f.key])}</td>
                      <td className="py-1.5">{same ? "Same" : <span className="font-medium text-urgent">Different</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <div className="mb-8 grid items-start gap-4 xl:grid-cols-2">
        <ResultColumn title="Rule-based" result={rule} testId="lab-rule" empty="Choose Run rule-based to see the deterministic result." />
        <ResultColumn
          title="Claude"
          result={claude}
          testId="lab-claude"
          empty={liveAvailable ? "Choose Run live Claude to call the model." : "Live mode is off, so there is no Claude result. Nothing is simulated in its place."}
        />
      </div>

      <EvaluationSection />
    </div>
  );
}

function Outcome({ ok }: { ok: boolean | null }) {
  if (ok === null) return <Minus className="size-3.5 text-faint" aria-label="Not applicable" />;
  return ok ? <Check className="size-3.5 text-resolved" aria-label="Correct" /> : <X className="size-3.5 text-emergency" aria-label="Incorrect" />;
}

function EvaluationSection() {
  const [category, setCategory] = useState<"all" | EvaluationCategory>("all");
  const [onlyMisses, setOnlyMisses] = useState(false);

  const ruleSummary = useMemo(
    () => evaluate(EVALUATION_CASES, (c) => classifyRuleBased({ description: c.description, context: c.context ?? {} }).classification),
    [],
  );

  const holdoutSummary = useMemo(
    () => evaluate(HOLDOUT_CASES, (c) => classifyRuleBased({ description: c.description, context: c.context ?? {} }).classification),
    [],
  );

  const claudeAnsweredEntries = SAVED_CLAUDE.evaluation.filter(claudeAnswered);
  const claudeById = new Map(claudeAnsweredEntries.map((e) => [e.id, e.classification]));
  const claudeSummary =
    claudeAnsweredEntries.length > 0
      ? evaluate(
          EVALUATION_CASES.filter((c) => claudeById.has(c.id)),
          (c) => claudeById.get(c.id)!,
        )
      : null;
  const claudeResultById = new Map(claudeSummary?.results.map((r) => [r.id, r]) ?? []);

  const rows = ruleSummary.results.filter((r) => {
    if (category !== "all" && r.category !== category) return false;
    if (onlyMisses && r.tradeCorrect && r.urgencyCorrect && r.clarificationCorrect !== false) return false;
    return true;
  });

  return (
    <section aria-labelledby="evaluation-heading">
      <h2 id="evaluation-heading" className="mb-1 text-[18px] font-semibold">
        Evaluation
      </h2>
      <p className="mb-4 max-w-3xl text-[13px] text-muted">
        {EVALUATION_CASES.length} synthetic, hand-labeled requests across {Object.keys(CATEGORY_LABELS).length} categories. None of them appear in the prompt's examples. The
        rule-based classifier was tuned while looking at this set, so its scores are a development check, not an independent accuracy measurement. A
        separate set of {HOLDOUT_CASES.length} held-out cases was written after the rules were last changed and has never been tuned against.
      </p>

      <div className="mb-5 grid gap-4 xl:grid-cols-3">
        <Panel className="p-5 xl:col-span-2 xl:row-span-2" data-testid="eval-rule-based">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[15px] font-semibold">Rule-based classifier</h3>
            <TickLegend />
          </div>
          <p className="mb-4 text-[12.5px] text-muted">Computed in your browser just now. One tick per case.</p>
          <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
            <div>
              <h4 className="mb-3 text-[13px] font-medium text-ink">Development set <span className="font-normal text-muted">{ruleSummary.evaluated} cases, used for tuning</span></h4>
              <SummaryMetrics summary={ruleSummary} />
            </div>
            <div data-testid="eval-rule-holdout" className="md:border-l md:border-line-soft md:pl-8">
              <h4 className="mb-3 text-[13px] font-medium text-ink">Held-out set <span className="font-normal text-muted">{holdoutSummary.evaluated} cases, never tuned against</span></h4>
              <SummaryMetrics summary={holdoutSummary} />
            </div>
          </div>
        </Panel>

        <Panel className="p-5" data-testid="eval-claude">
          <h3 className="text-[15px] font-semibold">Claude</h3>
          {claudeSummary ? (
            <>
              <p className="mb-3 text-xs text-muted">
                Saved results from a real API run{SAVED_CLAUDE.model ? ` with ${SAVED_CLAUDE.model}` : ""}
                {SAVED_CLAUDE.generatedAt ? ` on ${formatDateTime(SAVED_CLAUDE.generatedAt)}` : ""}. Claude answered {claudeAnsweredEntries.length} of{" "}
                {SAVED_CLAUDE.evaluation.length} cases; fallbacks are excluded.
              </p>
              <SummaryMetrics summary={claudeSummary} />
            </>
          ) : (
            <>
              <p className="mt-3 inline-flex h-7 items-center rounded-full border border-dashed border-line-strong px-3 text-[13px] font-medium text-ink-2">Not evaluated</p>
              <p className="mt-3 text-[13px] leading-relaxed text-muted">
                No real Claude run has been recorded for this set, so there are no Claude accuracy numbers. Running{" "}
                <code className="rounded bg-mist/60 px-1 text-xs">scripts/run-claude-evaluation.ts</code> makes paid API calls and saves the outputs here.
              </p>
            </>
          )}
        </Panel>

        <Panel className="p-5" data-testid="eval-mocked">
          <h3 className="text-[15px] font-semibold">Mocked API tests</h3>
          <p className="mt-2 text-[13px] leading-relaxed text-muted">
            The unit tests for the live endpoint replace the Anthropic SDK with a fake. They check request building, schema validation, the single retry on malformed
            output, safety overrides and fallback behavior. They say nothing about model accuracy and are not counted above.
          </p>
        </Panel>
      </div>

      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-3">
          <h3 className="text-[14px] font-semibold">Per-case results</h3>
          <div className="flex flex-wrap items-center gap-3">
            <Select label="Category" hideLabel value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              <option value="all">All categories</option>
              {(Object.keys(CATEGORY_LABELS) as EvaluationCategory[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={onlyMisses} onChange={(e) => setOnlyMisses(e.target.checked)} />
              Only rule-based misses
            </label>
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState title="No cases match">Clear the filters to see every case.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]" data-testid="eval-table">
              <thead className="border-b border-line bg-mist/60 text-muted">
                <tr>
                  <th className="px-3 py-2 font-normal">Case</th>
                  <th className="px-3 py-2 font-normal">Request</th>
                  <th className="px-3 py-2 font-normal">Expected</th>
                  <th className="px-3 py-2 font-normal">Rule-based</th>
                  <th className="px-3 py-2 font-normal">Trade</th>
                  <th className="px-3 py-2 font-normal">Urgency</th>
                  <th className="px-3 py-2 font-normal">Claude</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const c = claudeResultById.get(r.id);
                  return (
                    <tr key={r.id} className={cn("border-b border-line-soft align-top", r.emergencyMissed && "bg-emergency-soft")}>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="font-medium">{r.id}</div>
                        <div className="text-xs text-muted">{CATEGORY_LABELS[r.category]}</div>
                      </td>
                      <td className="max-w-[360px] px-3 py-2 text-muted">{r.description}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {r.expectedTrades.join(" / ")}
                        <div className="text-xs text-muted">{r.expectedUrgency}</div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {r.actualTrade}
                        <div className={cn("text-xs", r.emergencyMissed ? "font-medium text-emergency" : "text-muted")}>
                          {r.actualUrgency}
                          {r.emergencyMissed ? " (missed emergency)" : r.overEscalated ? " (over-escalated)" : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <Outcome ok={r.tradeCorrect} />
                      </td>
                      <td className="px-3 py-2">
                        <Outcome ok={r.urgencyCorrect} />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-muted">
                        {c ? (
                          <span className={cn(!(c.tradeCorrect && c.urgencyCorrect) && "text-urgent")}>
                            {c.actualTrade}, {c.actualUrgency}
                          </span>
                        ) : (
                          "Not evaluated"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </section>
  );
}
