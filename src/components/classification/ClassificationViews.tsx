import { AlertTriangle, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";
import type { ClassificationOutcome } from "../../lib/classification/engine";
import { EMERGENCY_NOTICE, type SafetyReport } from "../../lib/classification/safety";
import { ASSIGNMENT_TEAMS, TRADES, URGENCIES, type Classification, type Urgency } from "../../types";
import type { ClassificationEdit } from "../../lib/workflow";
import { UrgencyBadge } from "../ui/badges";
import { cn, inputClass, Select, textareaClass } from "../ui/primitives";

export function EmergencyBanner({ message = EMERGENCY_NOTICE, preserved }: { message?: string; preserved?: boolean }) {
  return (
    <div role="alert" className="flex gap-2.5 rounded-xl border border-emergency-line bg-emergency-soft px-3 py-2.5 text-[13px] text-emergency-ink">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-emergency" aria-hidden />
      <div>
        {preserved && <p className="mb-0.5 font-medium">Original safety warning (preserved after reviewer downgrade)</p>}
        <p>{message}</p>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_1fr] items-start gap-3 py-1.5 sm:grid-cols-[132px_1fr]">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="min-w-0 text-[13px]">{children}</dd>
    </div>
  );
}

export function ClassificationFields({ c }: { c: Classification }) {
  return (
    <dl className="divide-y divide-line-soft">
      <Row label="Suggested trade">
        <span className="font-medium">{c.trade}</span>
        {c.secondary_trades.length > 0 && <span className="text-muted"> with {c.secondary_trades.join(", ")}</span>}
      </Row>
      <Row label="Urgency">
        <UrgencyBadge urgency={c.urgency} />
      </Row>
      <Row label="Safety risk">
        {c.safety_hazard ? (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <ShieldAlert className="size-3.5 text-emergency" aria-hidden />
            <span className="font-medium text-emergency">Possible hazard</span>
            {c.hazard_types.length > 0 && <span className="text-muted">({c.hazard_types.join(", ")})</span>}
          </span>
        ) : (
          <span className="text-muted">No hazard identified in the text{c.hazard_types.length > 0 ? ` (${c.hazard_types.join(", ")})` : ""}</span>
        )}
      </Row>
      <Row label="Suggested team">{c.suggested_assignment}</Row>
      <Row label="Human review">{c.requires_human_review ? "Required before any action" : "Standard review"}</Row>
    </dl>
  );
}

export function Rationale({ c, overrides, disagreement, removedEvidence }: { c: Classification } & Partial<Pick<ClassificationOutcome, "overrides" | "disagreement" | "removedEvidence">>) {
  return (
    <div className="space-y-3">
      <div>
        <h4 className="mb-1 text-[13px] font-medium">Rationale</h4>
        <p className="text-[13px] leading-relaxed text-ink">{c.rationale}</p>
      </div>
      {c.evidence.length > 0 && (
        <div>
          <h4 className="mb-1 text-[13px] font-medium">Evidence from the request</h4>
          <ul className="space-y-1">
            {c.evidence.map((e) => (
              <li key={e} className="border-l-2 border-line pl-2.5 text-[13px] text-muted">
                “{e}”
              </li>
            ))}
          </ul>
        </div>
      )}
      {disagreement && (
        <p className="rounded-xl border border-urgent-line bg-urgent-soft px-3 py-2 text-[13px] text-urgent">
          <span className="font-medium">Classifier disagreement: </span>
          {disagreement}
        </p>
      )}
      {overrides && overrides.length > 0 && (
        <div>
          <h4 className="mb-1 text-[13px] font-medium">Safety-layer adjustments</h4>
          <ul className="list-disc space-y-0.5 pl-5 text-[13px] text-muted">
            {overrides.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </div>
      )}
      {removedEvidence && removedEvidence.length > 0 && (
        <p className="text-[13px] text-muted">Removed {removedEvidence.length} quote(s) that did not appear in the request.</p>
      )}
    </div>
  );
}

export function ClarifyingQuestions({ c }: { c: Classification }) {
  return (
    <div>
      <h4 className="mb-1 text-[13px] font-medium">Missing information</h4>
      {c.needs_clarification && c.clarifying_questions.length > 0 ? (
        <>
          <p className="mb-1.5 text-[13px] text-muted">Suggested clarifying questions:</p>
          <ul className="list-disc space-y-0.5 pl-5 text-[13px]">
            {c.clarifying_questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-[13px] text-muted">None identified. A reviewer may still ask for details.</p>
      )}
    </div>
  );
}

/**
 * Triggered and negated safety rules. A stacked list rather than a table so the
 * matched text stays readable on a phone.
 */
export function SafetyRulesTable({ safety }: { safety: SafetyReport }) {
  const unmatched = safety.unmatchedHazardTerms ?? [];
  if (safety.triggered.length === 0 && safety.negated.length === 0 && unmatched.length === 0) {
    return <p className="text-[13px] text-muted">No deterministic safety rule matched. That does not mean the situation is safe.</p>;
  }
  return (
    <ul className="divide-y divide-line-soft overflow-hidden rounded-xl border border-line text-[13px]">
      {unmatched.map((u) => (
        <li key={`term-${u.term}`} className="px-3 py-2" data-testid="unmatched-hazard-term">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="font-medium">
              Hazard word without a matching rule <span className="ml-1 text-xs font-normal text-muted">“{u.term}”</span>
            </span>
            <span className="text-xs text-urgent">Human review required</span>
          </div>
          <p className="mt-0.5 text-muted">“{u.evidence}”</p>
        </li>
      ))}
      {safety.triggered.map((t) => (
        <li key={t.ruleId} className="px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="font-medium">
              {t.label} <span className="ml-1 text-xs font-normal text-muted">{t.ruleId}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              Raises to <UrgencyBadge urgency={t.level} />
            </span>
          </div>
          <p className="mt-0.5 text-muted">“{t.evidence}”</p>
          {(t.speculative || t.ceased) && (
            <p className="mt-0.5 text-xs text-urgent">{t.ceased ? "Described as stopped; kept for review" : "Described as possible; kept for review"}</p>
          )}
        </li>
      ))}
      {safety.negated.map((n) => (
        <li key={`neg-${n.ruleId}`} className="px-3 py-2 text-muted">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span>
              {n.label} <span className="ml-1 text-xs">{n.ruleId}</span>
            </span>
            <span className="text-xs">Not applied: negated</span>
          </div>
          <p className="mt-0.5">“{n.evidence}”</p>
        </li>
      ))}
    </ul>
  );
}

/** Editable classification fields, shared by intake review and the edit dialog. */
export function ClassificationEditor({
  value,
  onChange,
  originalUrgency,
  reason,
  onReasonChange,
  idPrefix,
}: {
  value: Required<ClassificationEdit>;
  onChange: (next: Required<ClassificationEdit>) => void;
  originalUrgency: Urgency;
  reason: string;
  onReasonChange: (reason: string) => void;
  idPrefix: string;
}) {
  const downgradingEmergency = originalUrgency === "Emergency" && value.urgency !== "Emergency";
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Primary trade" value={value.trade} onChange={(e) => onChange({ ...value, trade: e.target.value as Classification["trade"] })}>
          {TRADES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </Select>
        <Select label="Urgency" value={value.urgency} onChange={(e) => onChange({ ...value, urgency: e.target.value as Urgency })}>
          {URGENCIES.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </Select>
        <Select
          label="Suggested team"
          value={value.suggested_assignment}
          onChange={(e) => onChange({ ...value, suggested_assignment: e.target.value as Classification["suggested_assignment"] })}
        >
          {ASSIGNMENT_TEAMS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </Select>
        <fieldset className="flex flex-col gap-1.5 text-[13px]">
          <legend className="mb-1 text-muted">Flags</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={value.safety_hazard} onChange={(e) => onChange({ ...value, safety_hazard: e.target.checked })} />
            Possible safety hazard
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={value.needs_clarification} onChange={(e) => onChange({ ...value, needs_clarification: e.target.checked })} />
            Needs clarification
          </label>
        </fieldset>
      </div>
      <fieldset>
        <legend className="mb-1 text-[13px] text-muted">Secondary trades</legend>
        <div className="flex flex-wrap gap-1.5">
          {TRADES.filter((t) => t !== value.trade && t !== "Other").map((t) => {
            const checked = value.secondary_trades.includes(t);
            return (
              <label
                key={t}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
                  checked ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:border-line-strong",
                )}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={checked}
                  disabled={!checked && value.secondary_trades.length >= 3}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      secondary_trades: e.target.checked ? [...value.secondary_trades, t] : value.secondary_trades.filter((x) => x !== t),
                    })
                  }
                />
                {t}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div>
        <label htmlFor={`${idPrefix}-reason`} className="mb-1 block text-[13px] font-medium">
          {downgradingEmergency ? "Reason for downgrading this emergency (required)" : "Reviewer note (optional)"}
        </label>
        <textarea
          id={`${idPrefix}-reason`}
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
          rows={2}
          maxLength={500}
          className={cn(inputClass, textareaClass, downgradingEmergency && reason.trim().length < 10 && "border-emergency-line")}
          placeholder={downgradingEmergency ? "What did you confirm that makes this less urgent?" : "Why was the classification changed?"}
        />
        {downgradingEmergency && (
          <p className="mt-1 text-xs text-emergency">The original emergency warning stays in the activity history.</p>
        )}
      </div>
    </div>
  );
}

export function editFromClassification(c: Classification): Required<ClassificationEdit> {
  return {
    trade: c.trade,
    secondary_trades: c.secondary_trades,
    urgency: c.urgency,
    suggested_assignment: c.suggested_assignment,
    safety_hazard: c.safety_hazard,
    needs_clarification: c.needs_clarification,
  };
}
