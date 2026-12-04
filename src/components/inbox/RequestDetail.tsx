import { ArrowLeft, Check } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { propertyName } from "../../data/properties";
import { findPotentialDuplicates } from "../../lib/duplicates";
import { formatDate, formatDateTime } from "../../lib/formatters";
import {
  approveClassification,
  createWorkOrder,
  dismissDuplicateFlag,
  editClassification,
  markAsDuplicate,
  markClarificationReceived,
  requestClarification,
} from "../../lib/workflow";
import { useWorkspace } from "../../state/WorkspaceContext";
import { ASSIGNMENT_TEAMS, type AssignmentTeam, type MaintenanceRequest } from "../../types";
import {
  ClarifyingQuestions,
  ClassificationEditor,
  ClassificationFields,
  editFromClassification,
  EmergencyBanner,
  Rationale,
} from "../classification/ClassificationViews";
import { FlagBadge, SourceLabel, StatusBadge, UrgencyBadge } from "../ui/badges";
import { Button, cn, Dialog, inputClass, Select } from "../ui/primitives";
import { ActivityHistory } from "./ActivityHistory";

const now = () => new Date().toISOString();

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-t border-line px-5 py-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * The decision trail: the four steps every request passes through, showing
 * where the machine stopped and the human started. This is a real sequence.
 */
function DecisionTrail({ request }: { request: MaintenanceRequest }) {
  const original = request.originalClassification;
  const current = request.classification;
  const steps = [
    { label: "Resident request", detail: `Submitted ${formatDateTime(request.submittedAt)}`, state: "done" as const },
    {
      label: "Classifier suggestion",
      detail: `${original.urgency}, ${original.trade}`,
      extra: <SourceLabel source={request.classificationSource} model={request.classificationModel} />,
      state: "done" as const,
    },
    {
      label: "Safety rules",
      detail:
        request.safetyOverrides.length > 0
          ? `${request.safetyOverrides.length} adjustment${request.safetyOverrides.length === 1 ? "" : "s"} applied`
          : "No adjustment needed",
      state: request.disagreement ? ("flag" as const) : ("done" as const),
    },
    {
      label: "Human review",
      detail:
        request.reviewStatus === "Approved"
          ? `${request.editedByReviewer ? "Edited and approved" : "Approved"} ${request.reviewedAt ? formatDateTime(request.reviewedAt) : ""}`
          : "Waiting for a coordinator",
      extra:
        request.editedByReviewer && original.urgency !== current.urgency ? (
          <span className="text-xs text-muted">
            {original.urgency} → {current.urgency}
          </span>
        ) : undefined,
      state: request.reviewStatus === "Approved" ? ("done" as const) : ("pending" as const),
    },
  ];
  return (
    <ol className="grid gap-y-4 sm:grid-cols-4" aria-label="Decision trail">
      {steps.map((s, i) => (
        <li key={s.label} className="relative min-w-0 pr-3">
          {/* The rail: each step's marker sits on a line that runs to the next step. */}
          <div className="flex items-center" aria-hidden>
            <span
              className={cn(
                "relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold tabular-nums",
                s.state === "done" && "bg-resolved text-surface",
                s.state === "pending" && "bg-surface text-accent ring-2 ring-accent",
                s.state === "flag" && "bg-urgent text-surface",
              )}
            >
              {s.state === "done" ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            {i < steps.length - 1 && (
              <span className={cn("ml-1.5 h-px flex-1 max-sm:hidden", s.state === "done" ? "bg-resolved/50" : "border-t border-dashed border-line-strong")} />
            )}
          </div>
          <p className="mt-2 text-[12px] text-muted">{s.label}</p>
          <p className={cn("mt-0.5 text-[13px] leading-snug", s.state === "pending" ? "font-medium text-accent" : "text-ink")}>{s.detail}</p>
          {s.extra && <div className="mt-1.5">{s.extra}</div>}
        </li>
      ))}
    </ol>
  );
}

export function RequestDetail({ request, onBack }: { request: MaintenanceRequest; onBack?: () => void }) {
  const { requests, runAction, nextWorkOrderId } = useWorkspace();
  const [dialog, setDialog] = useState<null | "edit" | "clarify" | "workOrder" | "duplicate">(null);
  const c = request.classification;
  const isEmergency = c.urgency === "Emergency";
  const approved = request.reviewStatus === "Approved";
  const resolved = request.status === "Resolved";

  const duplicates = useMemo(
    () => findPotentialDuplicates(request, requests).filter((d) => d.requestId !== request.duplicateOf),
    [request, requests],
  );

  const workOrderBlocked = request.workOrder
    ? `Work order ${request.workOrder.id} already exists.`
    : !approved
      ? "Approve or edit the classification first."
      : resolved
        ? "This request is resolved."
        : null;
  const duplicateBlocked = resolved
    ? "This request is resolved."
    : isEmergency && !approved
      ? "Emergency requests must be reviewed before they can be closed as duplicates."
      : c.safety_hazard && !approved
        ? "Requests with a safety flag must be reviewed before they can be closed as duplicates."
        : null;

  return (
    <article className="flex h-full flex-col" aria-labelledby="request-title" data-testid="request-detail">
      {/* Emergencies get a red rule across the top; other priorities stay quiet. */}
      {isEmergency && <div className="h-1 shrink-0 bg-emergency" aria-hidden />}
      <div className="px-5 pt-4 pb-4">
        {onBack && (
          <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink lg:hidden">
            <ArrowLeft className="size-4" aria-hidden /> All requests
          </button>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="font-medium tabular-nums text-ink">{request.id}</span>
          <UrgencyBadge urgency={c.urgency} />
          <StatusBadge status={request.status} />
          {request.needsClarification && !resolved && <FlagBadge tone="warning">Needs clarification</FlagBadge>}
          {request.duplicateReview && <FlagBadge tone="warning">Potential duplicate</FlagBadge>}
          {request.workOrder && <FlagBadge>{request.workOrder.id}{request.workOrder.assignedTeam ? `, ${request.workOrder.assignedTeam}` : ""}</FlagBadge>}
        </div>
        <h2 id="request-title" className="mt-2 text-[17px] leading-snug font-semibold tracking-[-0.01em]">
          {request.title}
        </h2>
        <p className="mt-0.5 text-[13px] text-muted">
          {propertyName(request.propertyId)}, unit {request.unit}
          {request.location ? `, ${request.location.toLowerCase()}` : ""}. Submitted {formatDateTime(request.submittedAt)}
          {request.duration ? `. Reported duration: ${request.duration}` : ""}
        </p>

        {(isEmergency || request.safetyWarning) && !resolved && (
          <div className="mt-3">
            <EmergencyBanner message={request.safetyWarning ?? undefined} preserved={!isEmergency && Boolean(request.safetyWarning)} />
          </div>
        )}

        {/* Actions */}
        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Review actions">
          <Button
            size="sm"
            variant={approved ? "secondary" : "primary"}
            disabled={approved}
            onClick={() => runAction(request.id, (r) => approveClassification(r, now()), "Classification approved.")}
          >
            <Check className="size-3.5" aria-hidden />
            {approved ? "Approved" : "Approve classification"}
          </Button>
          <Button size="sm" onClick={() => setDialog("edit")}>
            Edit classification
          </Button>
          <Button size="sm" onClick={() => setDialog("clarify")} disabled={resolved}>
            Request clarification
          </Button>
          <Button size="sm" onClick={() => setDialog("workOrder")} disabled={Boolean(workOrderBlocked)} title={workOrderBlocked ?? undefined}>
            Create work order
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDialog("duplicate")} disabled={Boolean(duplicateBlocked)} title={duplicateBlocked ?? undefined}>
            Mark as duplicate
          </Button>
        </div>
        {(workOrderBlocked || duplicateBlocked) && !approved && !resolved && (
          <p className="mt-2 text-xs text-muted">Work orders and duplicate closure unlock after a person approves the classification.</p>
        )}
        {request.workOrder && (
          <p className="mt-2 text-xs text-muted">
            Status and assignment are managed on the{" "}
            <Link to={`/work-orders?open=${request.id}`} className="text-accent underline underline-offset-2">
              work orders page
            </Link>
            .
          </p>
        )}
      </div>

      <Section title="Original resident description">
        <blockquote className="rounded-[10px] bg-mist/60 px-3 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap">{request.description}</blockquote>
        {Object.values(request.context).some(Boolean) && (
          <p className="mt-2 text-xs text-muted">
            Resident also indicated:{" "}
            {[
              request.context.activeLeak && "active leaking",
              request.context.noHeat && "loss of heat",
              request.context.visibleSmoke && "visible smoke",
              request.context.electricalSparking && "electrical sparking",
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
        )}
      </Section>

      <Section title="Decision trail">
        <DecisionTrail request={request} />
      </Section>

      <Section
        title="Classification"
        aside={
          // After a reviewer edit the current values are the reviewer's, not the
          // classifier's; the decision trail keeps the original source.
          request.editedByReviewer ? (
            <SourceLabel source="reviewer" />
          ) : (
            <SourceLabel source={request.classificationSource} model={request.classificationModel} />
          )
        }
      >
        <ClassificationFields c={c} />
        <div className="mt-3">
          <Rationale c={c} overrides={request.safetyOverrides} disagreement={request.disagreement} />
        </div>
      </Section>

      <Section
        title="Clarification"
        aside={
          request.needsClarification && !resolved ? (
            <Button size="sm" variant="ghost" onClick={() => runAction(request.id, (r) => markClarificationReceived(r, now()), "Clarification marked as received.")}>
              Mark clarification received
            </Button>
          ) : undefined
        }
      >
        <ClarifyingQuestions c={c} />
      </Section>

      <Section
        title="Potential duplicates"
        aside={
          request.duplicateReview ? (
            <Button size="sm" variant="ghost" onClick={() => runAction(request.id, (r) => dismissDuplicateFlag(r, now()), "Marked as not a duplicate.")}>
              Not a duplicate
            </Button>
          ) : undefined
        }
      >
        {request.duplicateOf && (
          <p className="mb-2 text-[13px]">
            Closed as a duplicate of{" "}
            <Link to={`/inbox/${request.duplicateOf}`} className="font-medium text-accent underline underline-offset-2">
              {request.duplicateOf}
            </Link>
            .
          </p>
        )}
        {duplicates.length === 0 ? (
          <p className="text-[13px] text-muted">No similar requests from this unit in the last 14 days.</p>
        ) : (
          <>
            <ul className="divide-y divide-line-soft rounded-[10px] border border-line">
              {duplicates.map((d) => (
                <li key={d.requestId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
                  <Link to={`/inbox/${d.requestId}`} className="min-w-0 font-medium text-accent hover:underline">
                    {d.requestId} <span className="font-normal text-ink">{d.title}</span>
                  </Link>
                  <span className="flex items-center gap-2 text-xs text-muted">
                    <span>{Math.round(d.score * 100)}% text overlap</span>
                    <span>{formatDate(d.submittedAt)}</span>
                    <span>{d.status}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-xs text-muted">
              Similarity measures shared words between descriptions, not classification certainty. Nothing is merged automatically.
            </p>
          </>
        )}
      </Section>

      <Section title="Activity history">
        <ActivityHistory entries={request.activity} />
      </Section>

      <EditDialog open={dialog === "edit"} onClose={() => setDialog(null)} request={request} />
      <ClarifyDialog open={dialog === "clarify"} onClose={() => setDialog(null)} request={request} />
      <WorkOrderDialog
        open={dialog === "workOrder"}
        onClose={() => setDialog(null)}
        request={request}
        onCreate={(team) => {
          const ok = runAction(request.id, (r) => createWorkOrder(r, team, nextWorkOrderId(), now()), `Work order created and assigned to ${team} (simulated).`);
          if (ok) setDialog(null);
        }}
      />
      <DuplicateDialog open={dialog === "duplicate"} onClose={() => setDialog(null)} request={request} suggestions={duplicates.map((d) => d.requestId)} />
    </article>
  );
}

function EditDialog({ open, onClose, request }: { open: boolean; onClose: () => void; request: MaintenanceRequest }) {
  const { runAction } = useWorkspace();
  const [value, setValue] = useState(() => editFromClassification(request.classification));
  const [reason, setReason] = useState("");
  const [lastId, setLastId] = useState(request.id);
  if (lastId !== request.id) {
    setLastId(request.id);
    setValue(editFromClassification(request.classification));
    setReason("");
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={`Edit classification for ${request.id}`}
      description="Saving records each change in the activity history and approves the corrected classification."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              if (runAction(request.id, (r) => editClassification(r, value, reason, now()), "Classification updated and approved.")) {
                setReason("");
                onClose();
              }
            }}
          >
            Save and approve
          </Button>
        </>
      }
    >
      <ClassificationEditor
        value={value}
        onChange={setValue}
        originalUrgency={request.classification.urgency}
        reason={reason}
        onReasonChange={setReason}
        idPrefix="edit"
      />
    </Dialog>
  );
}

function ClarifyDialog({ open, onClose, request }: { open: boolean; onClose: () => void; request: MaintenanceRequest }) {
  const { runAction } = useWorkspace();
  const suggested = request.classification.clarifying_questions.length
    ? request.classification.clarifying_questions
    : ["Can you describe the problem in more detail, including which room is affected?"];
  const [selected, setSelected] = useState<string[]>(suggested);
  const [custom, setCustom] = useState("");
  const questions = [...selected, ...(custom.trim() ? [custom.trim()] : [])];
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Request clarification"
      description="This is a simulation: no email, text or notification is sent. The request is flagged and the questions are logged."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={questions.length === 0}
            onClick={() => {
              if (runAction(request.id, (r) => requestClarification(r, questions, now()), "Clarification request logged (simulated; nothing was sent).")) {
                setCustom("");
                onClose();
              }
            }}
          >
            Log clarification request
          </Button>
        </>
      }
    >
      {request.classification.urgency === "Emergency" && (
        <p className="mb-3 rounded-[10px] border border-emergency-line bg-emergency-soft px-3 py-2 text-[13px] text-emergency-ink">
          Do not wait for answers before handling a possible emergency. Clarification runs alongside review.
        </p>
      )}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-[13px] font-medium">Questions to ask</legend>
        {suggested.map((q) => (
          <label key={q} className="flex items-start gap-2 text-[13px]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={selected.includes(q)}
              onChange={(e) => setSelected((s) => (e.target.checked ? [...s, q] : s.filter((x) => x !== q)))}
            />
            {q}
          </label>
        ))}
      </fieldset>
      <label htmlFor="custom-question" className="mt-3 mb-1 block text-[13px] font-medium">
        Add a question
      </label>
      <input id="custom-question" className={inputClass} value={custom} maxLength={200} onChange={(e) => setCustom(e.target.value)} placeholder="Optional" />
    </Dialog>
  );
}

function WorkOrderDialog({
  open,
  onClose,
  request,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  request: MaintenanceRequest;
  onCreate: (team: AssignmentTeam) => void;
}) {
  const [team, setTeam] = useState<AssignmentTeam>(request.classification.suggested_assignment);
  const [lastId, setLastId] = useState(request.id);
  if (lastId !== request.id) {
    setLastId(request.id);
    setTeam(request.classification.suggested_assignment);
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create work order"
      description="Assignment is simulated inside this demo. No vendor or team is contacted."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onCreate(team)}>
            Create work order
          </Button>
        </>
      }
    >
      <p className="mb-3 text-[13px]">
        <span className="font-medium">{request.id}</span> {request.title}
      </p>
      <Select label="Assign to" value={team} onChange={(e) => setTeam(e.target.value as AssignmentTeam)}>
        {ASSIGNMENT_TEAMS.map((t) => (
          <option key={t} value={t}>
            {t}
            {t === request.classification.suggested_assignment ? " (suggested)" : ""}
          </option>
        ))}
      </Select>
    </Dialog>
  );
}

function DuplicateDialog({ open, onClose, request, suggestions }: { open: boolean; onClose: () => void; request: MaintenanceRequest; suggestions: string[] }) {
  const { requests, runAction } = useWorkspace();
  const sameUnit = requests.filter((r) => r.id !== request.id && r.propertyId === request.propertyId && r.unit === request.unit);
  const options = [...new Set([...suggestions, ...sameUnit.map((r) => r.id)])];
  const [original, setOriginal] = useState(options[0] ?? "");
  const value = options.includes(original) ? original : (options[0] ?? "");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Mark as duplicate"
      description="The request is closed and linked to the original. Nothing is deleted, and the history is kept."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!value}
            onClick={() => {
              if (runAction(request.id, (r) => markAsDuplicate(r, value, now()), `Marked as duplicate of ${value}.`)) onClose();
            }}
          >
            Mark as duplicate
          </Button>
        </>
      }
    >
      {options.length === 0 ? (
        <p className="text-[13px] text-muted">There are no other requests from {propertyName(request.propertyId)} unit {request.unit} to link to.</p>
      ) : (
        <Select label="Original request" value={value} onChange={(e) => setOriginal(e.target.value)}>
          {options.map((id) => {
            const r = requests.find((x) => x.id === id);
            return (
              <option key={id} value={id}>
                {id}: {r?.title} {suggestions.includes(id) ? "(similar text)" : ""}
              </option>
            );
          })}
        </Select>
      )}
    </Dialog>
  );
}
