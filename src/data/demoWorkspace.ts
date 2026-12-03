/**
 * Builds the initial demo workspace by replaying the synthetic seeds through the
 * rule-based classifier and the real workflow functions. Deterministic: the
 * same seeds always produce the same workspace.
 */
import { classifyRuleBased } from "../lib/classification/engine.js";
import { findPotentialDuplicates } from "../lib/duplicates.js";
import {
  type ActionResult,
  approveClassification,
  createRequest,
  createWorkOrder,
  dismissDuplicateFlag,
  editClassification,
  markAsDuplicate,
  markClarificationReceived,
  reassignWorkOrder,
  requestClarification,
  updateStatus,
} from "../lib/workflow.js";
import type { MaintenanceRequest, Workspace } from "../types/index.js";
import { DEMO_SEEDS, type DemoAction } from "./demoRequests.js";

/** Convert "MM-DD HH:mm" (New York, EST in Nov/Dec) to an ISO timestamp. */
export function demoTime(local: string): string {
  const [date, time] = local.split(" ");
  return new Date(`2026-${date}T${time}:00-05:00`).toISOString();
}

function addHours(iso: string, hours: number): string {
  return new Date(Date.parse(iso) + Math.round(hours * 3600_000)).toISOString();
}

function unwrap(result: ActionResult, context: string): MaintenanceRequest {
  if (!result.ok) throw new Error(`Demo seed ${context} failed: ${result.error}`);
  return result.request;
}

export function buildDemoWorkspace(): Workspace {
  const requests: MaintenanceRequest[] = [];
  let workOrderCounter = 2000;

  const seeds = [...DEMO_SEEDS].sort((a, b) => Date.parse(demoTime(a.submitted)) - Date.parse(demoTime(b.submitted)));

  for (const seed of seeds) {
    const submittedAt = demoTime(seed.submitted);
    const outcome = classifyRuleBased(
      { title: seed.title, description: seed.description, location: seed.location, duration: seed.duration, context: seed.context ?? {} },
      { now: new Date(submittedAt) },
    );
    const duplicates = findPotentialDuplicates(
      { id: seed.id, propertyId: seed.propertyId, unit: seed.unit, title: seed.title, description: seed.description, submittedAt },
      requests,
    );
    let request = createRequest(
      {
        id: seed.id,
        propertyId: seed.propertyId,
        unit: seed.unit,
        title: seed.title,
        description: seed.description,
        location: seed.location,
        duration: seed.duration,
        context: seed.context ?? {},
        submittedAt,
      },
      outcome,
      duplicates.length > 0,
    );

    for (const action of seed.actions ?? []) {
      request = applyDemoAction(request, action, addHours(submittedAt, action.h), () => `WO-${++workOrderCounter}`);
    }
    requests.push(request);
  }

  const maxId = Math.max(...requests.map((r) => Number.parseInt(r.id.replace(/\D/g, ""), 10)));
  return { version: 1, requests, counters: { request: maxId, workOrder: workOrderCounter } };
}

function applyDemoAction(request: MaintenanceRequest, action: DemoAction, at: string, nextWorkOrderId: () => string): MaintenanceRequest {
  const label = `${request.id}/${action.type}`;
  switch (action.type) {
    case "approve":
      return unwrap(approveClassification(request, at), label);
    case "edit":
      return unwrap(editClassification(request, action.edit, action.reason, at), label);
    case "clarify":
      return unwrap(
        requestClarification(request, action.questions ?? fallbackQuestions(request), at),
        label,
      );
    case "clarified":
      return unwrap(markClarificationReceived(request, at), label);
    case "workOrder":
      return unwrap(createWorkOrder(request, action.team ?? request.classification.suggested_assignment, nextWorkOrderId(), at), label);
    case "status":
      return unwrap(updateStatus(request, action.to, at), label);
    case "reassign":
      return unwrap(reassignWorkOrder(request, action.team, at), label);
    case "duplicate":
      return unwrap(markAsDuplicate(request, action.of, at), label);
    case "notDuplicate":
      return unwrap(dismissDuplicateFlag(request, at), label);
  }
}

function fallbackQuestions(request: MaintenanceRequest): string[] {
  const suggested = request.classification.clarifying_questions.slice(0, 2);
  return suggested.length > 0 ? suggested : ["Can you describe when the problem happens and which room is affected?"];
}
