import { AlertTriangle, Loader2, RotateCcw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  ClarifyingQuestions,
  ClassificationEditor,
  ClassificationFields,
  editFromClassification,
  EmergencyBanner,
  Rationale,
  SafetyRulesTable,
} from "../components/classification/ClassificationViews";
import { ModeSelector, type ClassifierMode } from "../components/classification/ModeSelector";
import { SourceLabel } from "../components/ui/badges";
import { Button, cn, FieldLabel, inputClass, PageHeader, Panel, Select, textareaClass } from "../components/ui/primitives";
import { EXAMPLE_REQUESTS } from "../data/exampleRequests";
import { PROPERTIES } from "../data/properties";
import { classifyLive, LiveClassificationError } from "../lib/api";
import { classifyRuleBased, type ClassificationOutcome } from "../lib/classification/engine";
import { findPotentialDuplicates } from "../lib/duplicates";
import { formatDate } from "../lib/formatters";
import { approveClassification, createRequest, editClassification, type ActionResult } from "../lib/workflow";
import { useWorkspace } from "../state/WorkspaceContext";
import {
  ClassificationInputSchema,
  ISSUE_LOCATIONS,
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
  type IssueLocation,
  type RequestContext,
} from "../types";

interface FormState {
  propertyId: string;
  unit: string;
  title: string;
  description: string;
  location: IssueLocation;
  duration: string;
  context: RequestContext;
}

const EMPTY: FormState = { propertyId: PROPERTIES[0].id, unit: "", title: "", description: "", location: "Kitchen", duration: "", context: {} };

const CONTEXT_OPTIONS: { key: keyof RequestContext; label: string }[] = [
  { key: "activeLeak", label: "Water is actively leaking" },
  { key: "noHeat", label: "No heat" },
  { key: "visibleSmoke", label: "Visible smoke" },
  { key: "electricalSparking", label: "Electrical sparking" },
];

type Errors = Partial<Record<"unit" | "title" | "description", string>>;

function validate(form: FormState): Errors {
  const errors: Errors = {};
  if (!form.unit.trim()) errors.unit = "Enter a unit, for example 4B.";
  else if (!/^[A-Za-z0-9 -]{1,12}$/.test(form.unit.trim())) errors.unit = "Use up to 12 letters, numbers, spaces or dashes.";
  if (!form.title.trim()) errors.title = "Enter a short title.";
  else if (form.title.length > MAX_TITLE_LENGTH) errors.title = `Keep the title under ${MAX_TITLE_LENGTH} characters.`;
  if (!form.description.trim()) errors.description = "Describe the problem so it can be classified.";
  else if (form.description.length > MAX_DESCRIPTION_LENGTH) errors.description = `Shorten the description to ${MAX_DESCRIPTION_LENGTH} characters or fewer.`;
  return errors;
}

export default function NewRequest() {
  const navigate = useNavigate();
  const { requests, accessToken, addRequest, nextRequestId, notify } = useWorkspace();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [mode, setMode] = useState<ClassifierMode>("rule-based");
  const [loading, setLoading] = useState(false);
  const [classifyError, setClassifyError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ClassificationOutcome | null>(null);
  const [classifiedAt, setClassifiedAt] = useState<string>("");
  const [edit, setEdit] = useState<ReturnType<typeof editFromClassification> | null>(null);
  const [reason, setReason] = useState("");

  const update = (patch: Partial<FormState>) => {
    setForm((f) => ({ ...f, ...patch }));
    // Any change after classifying makes the result stale.
    if (outcome) {
      setOutcome(null);
      setEdit(null);
    }
  };

  const input = () => ({
    title: form.title,
    description: form.description,
    location: form.location,
    duration: form.duration || undefined,
    context: form.context,
  });

  const duplicates = outcome
    ? findPotentialDuplicates(
        { id: "(new)", propertyId: form.propertyId, unit: form.unit.trim().toUpperCase(), title: form.title, description: form.description, submittedAt: classifiedAt },
        requests,
      )
    : [];

  async function onClassify(e: FormEvent) {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    setClassifyError(null);
    if (Object.keys(found).length > 0) return;
    const parsed = ClassificationInputSchema.safeParse(input());
    if (!parsed.success) {
      setClassifyError(parsed.error.issues[0]?.message ?? "The request could not be validated.");
      return;
    }
    setLoading(true);
    try {
      const result = mode === "claude-live" ? await classifyLive(input(), accessToken) : classifyRuleBased(input());
      setOutcome(result);
      setClassifiedAt(new Date().toISOString());
      setEdit(editFromClassification(result.classification));
      setReason("");
    } catch (error) {
      setClassifyError(
        error instanceof LiveClassificationError
          ? `${error.message} You can switch to rule-based classification, which works offline.`
          : "Classification failed unexpectedly. Try rule-based classification.",
      );
    } finally {
      setLoading(false);
    }
  }

  function submit(approve: boolean) {
    if (!outcome || !edit) return;
    const now = new Date().toISOString();
    const id = nextRequestId();
    let request = createRequest(
      {
        id,
        propertyId: form.propertyId,
        unit: form.unit.trim().toUpperCase(),
        title: form.title.trim(),
        description: form.description.trim(),
        location: form.location,
        duration: form.duration.trim() || undefined,
        context: form.context,
        submittedAt: now,
      },
      outcome,
      duplicates.length > 0,
    );
    if (approve) {
      const original = editFromClassification(outcome.classification);
      const changed = JSON.stringify(original) !== JSON.stringify(edit);
      const result: ActionResult = changed ? editClassification(request, edit, reason, now) : approveClassification(request, now);
      if (!result.ok) {
        notify(result.error, "error");
        return;
      }
      request = result.request;
    }
    addRequest(request);
    notify(approve ? `${id} created with an approved classification.` : `${id} added to the inbox for review.`);
    navigate(`/inbox/${id}`);
  }

  const descriptionLength = form.description.length;
  const c = outcome?.classification;
  const edited = outcome && edit ? JSON.stringify(editFromClassification(outcome.classification)) !== JSON.stringify(edit) : false;

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader title="New maintenance request" subtitle="Enter a request, classify it, then review the suggestion before it reaches the inbox." />

      <p className="mb-5 flex items-start gap-2 text-[13px] text-ink-2">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-emergency" strokeWidth={1.75} aria-hidden />
        This is a demonstration. Never use it to request emergency help. If there is immediate danger, contact emergency services.
      </p>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel className="p-5">
          <div className="mb-4">
            <p className="mb-1.5 text-[13px] font-medium">Start from an example</p>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLE_REQUESTS.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    setErrors({});
                    update({ ...ex, duration: ex.duration ?? "" });
                  }}
                  className="h-8 rounded-full border border-line bg-surface px-3 text-[12.5px] text-ink shadow-card transition-colors hover:border-accent/40 hover:bg-accent-soft hover:text-accent"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={onClassify} noValidate className="space-y-4" aria-label="New maintenance request">
            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
              <Select label="Property" value={form.propertyId} onChange={(e) => update({ propertyId: e.target.value })}>
                {PROPERTIES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <div>
                <FieldLabel htmlFor="unit">Unit</FieldLabel>
                <input
                  id="unit"
                  className={cn(inputClass, "h-8", errors.unit && "border-emergency")}
                  value={form.unit}
                  maxLength={12}
                  placeholder="4B"
                  aria-invalid={Boolean(errors.unit)}
                  aria-describedby={errors.unit ? "unit-error" : undefined}
                  onChange={(e) => update({ unit: e.target.value })}
                />
                {errors.unit && <p id="unit-error" className="mt-1 text-xs text-emergency">{errors.unit}</p>}
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="title" hint={`${form.title.length}/${MAX_TITLE_LENGTH}`}>
                Short title
              </FieldLabel>
              <input
                id="title"
                className={cn(inputClass, errors.title && "border-emergency")}
                value={form.title}
                maxLength={MAX_TITLE_LENGTH}
                placeholder="Kitchen faucet leaking"
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? "title-error" : undefined}
                onChange={(e) => update({ title: e.target.value })}
              />
              {errors.title && <p id="title-error" className="mt-1 text-xs text-emergency">{errors.title}</p>}
            </div>

            <div>
              <FieldLabel
                htmlFor="description"
                hint={<span className={cn(descriptionLength > MAX_DESCRIPTION_LENGTH && "text-emergency")}>{descriptionLength}/{MAX_DESCRIPTION_LENGTH}</span>}
              >
                Detailed description
              </FieldLabel>
              <textarea
                id="description"
                rows={5}
                className={cn(inputClass, textareaClass, errors.description && "border-emergency")}
                value={form.description}
                placeholder="What is happening, where, and since when? Avoid names and phone numbers."
                aria-invalid={Boolean(errors.description)}
                aria-describedby={errors.description ? "description-error" : undefined}
                onChange={(e) => update({ description: e.target.value })}
              />
              {errors.description && <p id="description-error" className="mt-1 text-xs text-emergency">{errors.description}</p>}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Select label="Issue location" value={form.location} onChange={(e) => update({ location: e.target.value as IssueLocation })}>
                {ISSUE_LOCATIONS.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </Select>
              <div>
                <FieldLabel htmlFor="duration" hint="Optional">
                  How long has this been happening?
                </FieldLabel>
                <input id="duration" className={cn(inputClass, "h-8")} maxLength={80} value={form.duration} placeholder="Since this morning" onChange={(e) => update({ duration: e.target.value })} />
              </div>
            </div>

            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium">Is any of this happening right now?</legend>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {CONTEXT_OPTIONS.map((o) => (
                  <label key={o.key} className="flex items-center gap-2 text-[13px]">
                    <input type="checkbox" checked={Boolean(form.context[o.key])} onChange={(e) => update({ context: { ...form.context, [o.key]: e.target.checked } })} />
                    {o.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <ModeSelector mode={mode} onChange={setMode} name="intake-mode" />

            {classifyError && (
              <p role="alert" className="rounded-[10px] border border-emergency-line bg-emergency-soft px-3 py-2 text-[13px] text-emergency-ink">
                {classifyError}
              </p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="primary" disabled={loading}>
                {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {loading ? "Classifying…" : "Classify request"}
              </Button>
              <Button
                onClick={() => {
                  setForm(EMPTY);
                  setErrors({});
                  setOutcome(null);
                  setClassifyError(null);
                }}
              >
                <RotateCcw className="size-3.5" aria-hidden />
                Clear form
              </Button>
            </div>
          </form>
        </Panel>

        <Panel className="overflow-hidden" aria-live="polite" data-testid="classification-result">
          {!outcome || !c || !edit ? (
            <div className="px-5 py-14 text-center">
              <p className="font-medium">No classification yet</p>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">
                Fill in the form and choose Classify request. The suggestion appears here for you to check before anything is created.
              </p>
            </div>
          ) : (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
                <h2 className="text-[15px] font-semibold">Suggested classification</h2>
                <SourceLabel source={outcome.source} model={outcome.model} />
              </div>
              <div className="space-y-4 px-5 py-4">
                {outcome.notice && <p className="rounded-[10px] border border-urgent-line bg-urgent-soft px-3 py-2 text-[13px] text-urgent">{outcome.notice}</p>}
                {c.urgency === "Emergency" && <EmergencyBanner />}
                <ClassificationFields c={c} />
                <Rationale c={c} overrides={outcome.overrides} disagreement={outcome.disagreement} removedEvidence={outcome.removedEvidence} />
                <ClarifyingQuestions c={c} />
                <div>
                  <h4 className="mb-1 text-[13px] font-medium">Safety rules</h4>
                  <SafetyRulesTable safety={outcome.safety} />
                </div>
                {duplicates.length > 0 && (
                  <div className="rounded-[10px] border border-urgent-line bg-urgent-soft px-3 py-2 text-[13px] text-urgent">
                    <p className="font-medium">Possible duplicate of an existing request from this unit</p>
                    <ul className="mt-1">
                      {duplicates.map((d) => (
                        <li key={d.requestId}>
                          {d.requestId} {d.title} ({Math.round(d.score * 100)}% text overlap, {d.status}, {formatDate(d.submittedAt)})
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-xs">It will be flagged for review, not merged. Emergencies are still reviewed.</p>
                  </div>
                )}
              </div>

              <details className="border-t border-line px-5 py-4" open={edited || undefined}>
                <summary className="cursor-pointer text-[13px] font-medium">Edit before approving</summary>
                <div className="mt-3">
                  <ClassificationEditor
                    value={edit}
                    onChange={setEdit}
                    originalUrgency={c.urgency}
                    reason={reason}
                    onReasonChange={setReason}
                    idPrefix="intake"
                  />
                </div>
              </details>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-mist/60 px-5 py-3">
                {edited && <span className="mr-auto text-xs text-muted">Edits apply only when you approve.</span>}
                <Button onClick={() => submit(false)}>Send to inbox for review</Button>
                <Button variant="primary" onClick={() => submit(true)}>
                  {edited ? "Save edits and approve" : "Approve and create request"}
                </Button>
              </div>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
