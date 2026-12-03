/**
 * Review and work-order workflow. Every function is pure: it takes a request
 * and returns either an updated copy (with a new activity entry) or an error
 * explaining why the action is not allowed.
 *
 * Human oversight rules enforced here:
 *  - Nothing is approved, assigned or resolved automatically.
 *  - A work order can only be created after a person approves the classification.
 *  - Downgrading an Emergency requires a written explanation, and the original
 *    safety warning stays in the record and activity history.
 *  - All "contact" actions (clarification requests) are local simulations.
 */
import type { ClassificationOutcome } from "./classification/engine.js";
import { EMERGENCY_NOTICE } from "./classification/safety.js";
import {
  type ActivityEntry,
  type AssignmentTeam,
  type Classification,
  type IssueLocation,
  type MaintenanceRequest,
  type RequestContext,
  type WorkStatus,
  compareUrgency,
  validateClassification,
} from "../types/index.js";

export type ActionResult = { ok: true; request: MaintenanceRequest } | { ok: false; error: string };

type NewActivity = Omit<ActivityEntry, "id" | "at"> & { at?: string };

function withActivity(request: MaintenanceRequest, now: string, entries: NewActivity[]): MaintenanceRequest {
  const activity = [...request.activity];
  for (const e of entries) {
    activity.push({ ...e, id: `${request.id}-A${activity.length + 1}`, at: e.at ?? now });
  }
  return { ...request, activity };
}

function touchWorkOrder(request: MaintenanceRequest, now: string): MaintenanceRequest {
  return request.workOrder ? { ...request, workOrder: { ...request.workOrder, updatedAt: now } } : request;
}

export interface NewRequestFields {
  id: string;
  propertyId: string;
  unit: string;
  title: string;
  description: string;
  location?: IssueLocation;
  duration?: string;
  context: RequestContext;
  submittedAt: string;
}

/** Build a new request from intake data and a classifier outcome. Always starts Awaiting Review. */
export function createRequest(fields: NewRequestFields, outcome: ClassificationOutcome, hasPotentialDuplicates: boolean): MaintenanceRequest {
  const c = outcome.classification;
  const base: MaintenanceRequest = {
    ...fields,
    classification: c,
    originalClassification: c,
    classificationSource: outcome.source,
    classificationModel: outcome.model,
    safetyOverrides: outcome.overrides,
    disagreement: outcome.disagreement,
    safetyWarning: c.urgency === "Emergency" ? EMERGENCY_NOTICE : null,
    reviewStatus: "Pending",
    editedByReviewer: false,
    status: "Awaiting Review",
    needsClarification: c.needs_clarification,
    duplicateReview: hasPotentialDuplicates,
    workOrder: null,
    activity: [],
  };
  const entries: NewActivity[] = [
    { actor: "Resident", action: "Request submitted" },
    { actor: "System", action: `Classified as ${c.urgency} · ${c.trade}`, note: outcome.notice },
  ];
  if (outcome.overrides.length > 0) {
    entries.push({ actor: "System", action: "Safety rules adjusted the suggestion", note: outcome.overrides.join(" ") });
  }
  if (c.urgency === "Emergency") entries.push({ actor: "System", action: "Emergency safety warning issued", note: EMERGENCY_NOTICE });
  if (hasPotentialDuplicates) entries.push({ actor: "System", action: "Potential duplicate flagged for review" });
  return withActivity(base, fields.submittedAt, entries);
}

export function approveClassification(request: MaintenanceRequest, now: string): ActionResult {
  if (request.reviewStatus === "Approved") return { ok: false, error: "Classification is already approved." };
  const updated: MaintenanceRequest = {
    ...request,
    reviewStatus: "Approved",
    reviewedAt: now,
    status: request.status === "Awaiting Review" ? "Approved" : request.status,
  };
  return {
    ok: true,
    request: withActivity(updated, now, [
      { actor: "Reviewer", action: "Classification approved", note: `${request.classification.urgency} · ${request.classification.trade}` },
      ...(request.status === "Awaiting Review" ? [{ actor: "Reviewer" as const, action: "Status changed", from: "Awaiting Review", to: "Approved" }] : []),
    ]),
  };
}

const FIELD_LABELS: Partial<Record<keyof Classification, string>> = {
  trade: "Trade",
  urgency: "Classification",
  suggested_assignment: "Suggested assignment",
  safety_hazard: "Safety hazard flag",
  needs_clarification: "Clarification flag",
};

export interface ClassificationEdit {
  trade?: Classification["trade"];
  secondary_trades?: Classification["secondary_trades"];
  urgency?: Classification["urgency"];
  suggested_assignment?: AssignmentTeam;
  safety_hazard?: boolean;
  needs_clarification?: boolean;
}

/** Reviewer correction. Saving an edit also approves the classification. */
export function editClassification(
  request: MaintenanceRequest,
  edit: ClassificationEdit,
  reason: string,
  now: string,
): ActionResult {
  const before = request.classification;
  const next: Classification = { ...before, ...edit };
  next.secondary_trades = next.secondary_trades.filter((t) => t !== next.trade);
  if (next.needs_clarification && next.clarifying_questions.length === 0) {
    next.clarifying_questions = ["Please describe the problem in more detail."];
  }
  if (!next.needs_clarification) next.clarifying_questions = [];
  if (next.urgency === "Emergency") next.requires_human_review = true;

  const downgradedEmergency = before.urgency === "Emergency" && compareUrgency(next.urgency, "Emergency") > 0;
  const trimmedReason = reason.trim();
  if (downgradedEmergency && trimmedReason.length < 10) {
    return { ok: false, error: "Downgrading an Emergency requires an explanation of at least 10 characters." };
  }

  const checked = validateClassification(next);
  if (!checked.ok) return { ok: false, error: checked.errors.join("; ") };

  const entries: NewActivity[] = [];
  for (const key of Object.keys(FIELD_LABELS) as (keyof Classification)[]) {
    if (String(before[key]) !== String(next[key])) {
      entries.push({ actor: "Reviewer", action: `${FIELD_LABELS[key]} changed`, from: String(before[key]), to: String(next[key]) });
    }
  }
  if (before.secondary_trades.join(",") !== next.secondary_trades.join(",")) {
    entries.push({
      actor: "Reviewer",
      action: "Secondary trades changed",
      from: before.secondary_trades.join(", ") || "None",
      to: next.secondary_trades.join(", ") || "None",
    });
  }
  if (entries.length === 0 && request.reviewStatus === "Approved") {
    return { ok: false, error: "No changes to save." };
  }
  if (trimmedReason) entries.push({ actor: "Reviewer", action: "Reviewer note", note: trimmedReason });
  if (downgradedEmergency) {
    entries.push({
      actor: "System",
      action: "Emergency downgraded by reviewer; original safety warning preserved",
      note: request.safetyWarning ?? EMERGENCY_NOTICE,
    });
  }
  entries.push({ actor: "Reviewer", action: "Classification approved", note: `${next.urgency} · ${next.trade}` });

  const updated: MaintenanceRequest = {
    ...request,
    classification: checked.data,
    // Keep the warning: a downgrade does not erase the fact it was raised.
    safetyWarning: request.safetyWarning ?? (next.urgency === "Emergency" ? EMERGENCY_NOTICE : null),
    editedByReviewer: true,
    reviewStatus: "Approved",
    reviewedAt: now,
    needsClarification: next.needs_clarification,
    status: request.status === "Awaiting Review" ? "Approved" : request.status,
  };
  return { ok: true, request: touchWorkOrder(withActivity(updated, now, entries), now) };
}

export function requestClarification(request: MaintenanceRequest, questions: string[], now: string): ActionResult {
  if (questions.length === 0) return { ok: false, error: "Select or write at least one question." };
  const updated = { ...request, needsClarification: true };
  return {
    ok: true,
    request: withActivity(updated, now, [
      {
        actor: "Reviewer",
        action: "Clarification requested (simulated — no message was sent)",
        note: questions.join(" "),
      },
      ...(request.classification.urgency === "Emergency"
        ? [{ actor: "System" as const, action: "Emergency review continues while awaiting clarification" }]
        : []),
    ]),
  };
}

export function markClarificationReceived(request: MaintenanceRequest, now: string): ActionResult {
  if (!request.needsClarification) return { ok: false, error: "No clarification is outstanding." };
  return {
    ok: true,
    request: withActivity({ ...request, needsClarification: false }, now, [
      { actor: "Reviewer", action: "Clarification marked as received" },
    ]),
  };
}

export function createWorkOrder(request: MaintenanceRequest, team: AssignmentTeam, workOrderId: string, now: string): ActionResult {
  if (request.workOrder) return { ok: false, error: `Work order ${request.workOrder.id} already exists.` };
  if (request.reviewStatus !== "Approved") {
    return { ok: false, error: "Approve or edit the classification before creating a work order." };
  }
  if (request.status === "Resolved") return { ok: false, error: "This request is already resolved." };
  const updated: MaintenanceRequest = {
    ...request,
    workOrder: { id: workOrderId, createdAt: now, updatedAt: now, assignedTeam: team },
    status: "Assigned",
  };
  return {
    ok: true,
    request: withActivity(updated, now, [
      { actor: "Reviewer", action: `Work order ${workOrderId} created` },
      { actor: "Reviewer", action: `Work order assigned to ${team} (simulated)`, to: team },
      { actor: "Reviewer", action: "Status changed", from: request.status, to: "Assigned" },
    ]),
  };
}

export function reassignWorkOrder(request: MaintenanceRequest, team: AssignmentTeam, now: string): ActionResult {
  if (!request.workOrder) return { ok: false, error: "Create a work order first." };
  const previous = request.workOrder.assignedTeam;
  if (previous === team) return { ok: false, error: `Already assigned to ${team}.` };
  const updated: MaintenanceRequest = {
    ...request,
    workOrder: { ...request.workOrder, assignedTeam: team, updatedAt: now },
  };
  return {
    ok: true,
    request: withActivity(updated, now, [
      { actor: "Reviewer", action: `Work order assigned to ${team} (simulated)`, from: previous ?? "Unassigned", to: team },
    ]),
  };
}

/** Allowed manual status moves. Awaiting Review -> Approved happens only through approval. */
export const STATUS_TRANSITIONS: Record<WorkStatus, WorkStatus[]> = {
  "Awaiting Review": [],
  Approved: ["Assigned"],
  Assigned: ["In Progress", "Approved"],
  "In Progress": ["Resolved", "Assigned"],
  Resolved: ["In Progress"],
};

export function canTransition(request: MaintenanceRequest, to: WorkStatus): { ok: true } | { ok: false; reason: string } {
  if (request.status === to) return { ok: false, reason: `Already ${to}.` };
  if (request.reviewStatus !== "Approved") {
    return { ok: false, reason: "The classification must be reviewed and approved first." };
  }
  if (!STATUS_TRANSITIONS[request.status].includes(to)) {
    return { ok: false, reason: `Cannot move from ${request.status} to ${to}.` };
  }
  if (to === "Assigned" && !request.workOrder?.assignedTeam) {
    return { ok: false, reason: "Create a work order and choose a team first." };
  }
  return { ok: true };
}

export function updateStatus(request: MaintenanceRequest, to: WorkStatus, now: string): ActionResult {
  const check = canTransition(request, to);
  if (!check.ok) return { ok: false, error: check.reason };
  const updated: MaintenanceRequest = {
    ...request,
    status: to,
    resolvedAt: to === "Resolved" ? now : undefined,
    resolution: to === "Resolved" ? "Completed" : undefined,
  };
  const label =
    to === "Resolved" ? "Work order marked as resolved" : to === "In Progress" && request.status === "Resolved" ? "Work order reopened" : "Status changed";
  return {
    ok: true,
    request: touchWorkOrder(withActivity(updated, now, [{ actor: "Reviewer", action: label, from: request.status, to }]), now),
  };
}

export function markAsDuplicate(request: MaintenanceRequest, originalId: string, now: string): ActionResult {
  if (originalId === request.id) return { ok: false, error: "A request cannot duplicate itself." };
  if (request.status === "Resolved") return { ok: false, error: "This request is already resolved." };
  if (request.classification.urgency === "Emergency" && request.reviewStatus !== "Approved") {
    return { ok: false, error: "Emergency requests must be reviewed before they can be closed as duplicates." };
  }
  // A re-report can add a new hazard ("the leak is now near the outlet"), so a
  // safety-flagged request also needs a reviewer before it is closed.
  if (request.classification.safety_hazard && request.reviewStatus !== "Approved") {
    return { ok: false, error: "Requests with a safety flag must be reviewed before they can be closed as duplicates." };
  }
  const updated: MaintenanceRequest = {
    ...request,
    duplicateOf: originalId,
    duplicateReview: false,
    status: "Resolved",
    resolvedAt: now,
    resolution: `Closed as duplicate of ${originalId}`,
  };
  return {
    ok: true,
    request: touchWorkOrder(
      withActivity(updated, now, [
        { actor: "Reviewer", action: `Marked as duplicate of ${originalId}` },
        { actor: "Reviewer", action: "Status changed", from: request.status, to: "Resolved" },
      ]),
      now,
    ),
  };
}

export function dismissDuplicateFlag(request: MaintenanceRequest, now: string): ActionResult {
  if (!request.duplicateReview) return { ok: false, error: "No duplicate review is pending." };
  return {
    ok: true,
    request: withActivity({ ...request, duplicateReview: false }, now, [
      { actor: "Reviewer", action: "Potential duplicate reviewed: not a duplicate" },
    ]),
  };
}

/** Default inbox ordering: Emergency first, then Urgent, then Routine; newest first within a level. */
export function sortByPriority<T extends Pick<MaintenanceRequest, "classification" | "submittedAt">>(items: T[]): T[] {
  return [...items].sort(
    (a, b) =>
      compareUrgency(a.classification.urgency, b.classification.urgency) ||
      Date.parse(b.submittedAt) - Date.parse(a.submittedAt),
  );
}

export function isOpen(request: Pick<MaintenanceRequest, "status">): boolean {
  return request.status !== "Resolved";
}
