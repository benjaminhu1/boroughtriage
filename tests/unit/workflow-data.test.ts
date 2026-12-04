import { describe, expect, it } from "vitest";
import { buildDemoWorkspace } from "../../src/data/demoWorkspace";
import { analyticsKpis, countByUrgency, filterRequests, inboxKpis, requestsByWeek, resolutionHours, weeklyByProperty } from "../../src/lib/analytics";
import { classifyRuleBased } from "../../src/lib/classification/engine";
import { EMERGENCY_NOTICE } from "../../src/lib/classification/safety";
import { formatDateTimeShort, formatRelative } from "../../src/lib/formatters";
import { DUPLICATE_SETTINGS, findPotentialDuplicates, jaccardSimilarity, normalizeText, tokenize } from "../../src/lib/duplicates";
import {
  approveClassification,
  canTransition,
  createRequest,
  createWorkOrder,
  editClassification,
  markAsDuplicate,
  requestClarification,
  sortByPriority,
  updateStatus,
} from "../../src/lib/workflow";
import { loadPreferences, loadWorkspace, PREFERENCES_KEY, resetWorkspace, savePreferences, saveWorkspace, WORKSPACE_KEY, type KeyValueStorage } from "../../src/lib/storage";
import type { MaintenanceRequest } from "../../src/types";

const NOW = "2026-12-02T15:00:00.000Z";

function makeRequest(description: string, id = "REQ-9001"): MaintenanceRequest {
  const outcome = classifyRuleBased({ description }, { now: new Date("2026-12-01T12:00:00Z") });
  return createRequest(
    { id, propertyId: "lenox-court", unit: "4B", title: "Test", description, context: {}, submittedAt: "2026-12-01T12:00:00.000Z" },
    outcome,
    false,
  );
}

function unwrap(result: { ok: true; request: MaintenanceRequest } | { ok: false; error: string }): MaintenanceRequest {
  if (!result.ok) throw new Error(result.error);
  return result.request;
}

class MemoryStorage implements KeyValueStorage {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

describe("duplicate detection", () => {
  it("normalizes case, punctuation and whitespace", () => {
    expect(normalizeText("  No HOT   water!!! ")).toBe("no hot water");
  });

  it("computes Jaccard similarity over tokens", () => {
    expect(jaccardSimilarity(new Set(["a", "b"]), new Set(["a", "b"]))).toBe(1);
    expect(jaccardSimilarity(new Set(["a", "b"]), new Set(["b", "c"]))).toBeCloseTo(1 / 3);
    expect(jaccardSimilarity(new Set(), new Set())).toBe(0);
    expect(tokenize("The leaks are leaking").has("leak")).toBe(true);
  });

  const base = { propertyId: "lenox-court", unit: "3A", title: "No hot water", description: "No hot water in the kitchen or bathroom since this morning.", submittedAt: "2026-11-25T12:00:00.000Z", status: "Assigned" };

  it("finds a re-report from the same unit", () => {
    const matches = findPotentialDuplicates(
      { id: "B", propertyId: "lenox-court", unit: "3A", title: "Still no hot water", description: "Still no hot water in the bathroom or kitchen since yesterday.", submittedAt: "2026-11-26T12:00:00.000Z" },
      [{ id: "A", ...base }],
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].requestId).toBe("A");
    expect(matches[0].score).toBeGreaterThanOrEqual(DUPLICATE_SETTINGS.threshold);
  });

  it("does not match identical text from a different unit or property", () => {
    const other = { id: "B", title: base.title, description: base.description, submittedAt: "2026-11-26T12:00:00.000Z" };
    expect(findPotentialDuplicates({ ...other, propertyId: "lenox-court", unit: "3C" }, [{ id: "A", ...base }])).toHaveLength(0);
    expect(findPotentialDuplicates({ ...other, propertyId: "riverside-house", unit: "3A" }, [{ id: "A", ...base }])).toHaveLength(0);
  });

  it("ignores requests outside the time window", () => {
    const later = { id: "B", propertyId: "lenox-court", unit: "3A", title: base.title, description: base.description, submittedAt: "2026-12-30T12:00:00.000Z" };
    expect(findPotentialDuplicates(later, [{ id: "A", ...base }])).toHaveLength(0);
  });

  it("flags two of the three seeded re-reports at the tuned threshold", () => {
    const ws = buildDemoWorkspace();
    const flagged = ws.requests.filter((r) => r.duplicateReview).map((r) => r.id);
    expect(flagged).toEqual(expect.arrayContaining(["REQ-1026", "REQ-1031"]));
  });
});

describe("workflow and status transitions", () => {
  it("starts every request Awaiting Review, including emergencies", () => {
    const r = makeRequest("The outlet is sparking.");
    expect(r.status).toBe("Awaiting Review");
    expect(r.reviewStatus).toBe("Pending");
    expect(r.safetyWarning).toBe(EMERGENCY_NOTICE);
  });

  it("blocks work orders, assignment and resolution before human approval", () => {
    const r = makeRequest("The outlet is sparking.");
    expect(createWorkOrder(r, "Electrical Team", "WO-1", NOW).ok).toBe(false);
    expect(updateStatus(r, "Resolved", NOW).ok).toBe(false);
    expect(updateStatus(r, "Assigned", NOW).ok).toBe(false);
    expect(canTransition(r, "In Progress").ok).toBe(false);
  });

  it("follows Approved -> Assigned -> In Progress -> Resolved", () => {
    let r = unwrap(approveClassification(makeRequest("Cabinet hinge is loose."), NOW));
    expect(r.status).toBe("Approved");
    r = unwrap(createWorkOrder(r, "General Maintenance", "WO-1", NOW));
    expect(r.status).toBe("Assigned");
    expect(r.workOrder?.assignedTeam).toBe("General Maintenance");
    expect(updateStatus(r, "Resolved", NOW).ok).toBe(false); // must start work first
    r = unwrap(updateStatus(r, "In Progress", NOW));
    r = unwrap(updateStatus(r, "Resolved", "2026-12-03T15:00:00.000Z"));
    expect(r.status).toBe("Resolved");
    expect(r.resolvedAt).toBe("2026-12-03T15:00:00.000Z");
    expect(r.activity.some((a) => a.action === "Work order marked as resolved")).toBe(true);
    expect(r.activity.some((a) => a.action.startsWith("Work order assigned to General Maintenance"))).toBe(true);
  });

  it("requires an explanation to downgrade an Emergency and preserves the warning", () => {
    const r = makeRequest("The outlet is sparking.");
    expect(editClassification(r, { urgency: "Routine" }, "", NOW).ok).toBe(false);
    const edited = unwrap(editClassification(r, { urgency: "Urgent" }, "Electrician confirmed outlet is cool and disconnected.", NOW));
    expect(edited.classification.urgency).toBe("Urgent");
    expect(edited.safetyWarning).toBe(EMERGENCY_NOTICE);
    expect(edited.activity.some((a) => a.action.includes("original safety warning preserved"))).toBe(true);
    const change = edited.activity.find((a) => a.action === "Classification changed");
    expect(change).toMatchObject({ from: "Emergency", to: "Urgent" });
    expect(edited.originalClassification.urgency).toBe("Emergency");
  });

  it("records clarification requests as simulations only", () => {
    const r = unwrap(requestClarification(makeRequest("Something is wrong."), ["What is wrong?"], NOW));
    expect(r.needsClarification).toBe(true);
    expect(r.activity.at(-1)?.action).toMatch(/simulated/);
  });

  it("does not let an unreviewed emergency be closed as a duplicate", () => {
    const r = makeRequest("The outlet is sparking.");
    expect(markAsDuplicate(r, "REQ-1", NOW).ok).toBe(false);
    const reviewed = unwrap(approveClassification(r, NOW));
    expect(unwrap(markAsDuplicate(reviewed, "REQ-1", NOW)).status).toBe("Resolved");
  });

  it("does not let an unreviewed safety-flagged request be closed as a duplicate", () => {
    const r = makeRequest("The smoke detector in the hallway is missing from the ceiling.");
    expect(r.classification.urgency).toBe("Urgent");
    expect(r.classification.safety_hazard).toBe(true);
    const blocked = markAsDuplicate(r, "REQ-1", NOW);
    expect(blocked.ok).toBe(false);
    const reviewed = unwrap(approveClassification(r, NOW));
    expect(unwrap(markAsDuplicate(reviewed, "REQ-1", NOW)).status).toBe("Resolved");
  });

  it("sorts Emergency first, then Urgent, then Routine, newest first within a level", () => {
    const mk = (u: "Emergency" | "Urgent" | "Routine", at: string) => ({ classification: { urgency: u } as MaintenanceRequest["classification"], submittedAt: at });
    const sorted = sortByPriority([mk("Routine", "2026-12-02"), mk("Emergency", "2026-11-01"), mk("Urgent", "2026-12-01"), mk("Emergency", "2026-11-05")]);
    expect(sorted.map((s) => `${s.classification.urgency}:${s.submittedAt}`)).toEqual([
      "Emergency:2026-11-05",
      "Emergency:2026-11-01",
      "Urgent:2026-12-01",
      "Routine:2026-12-02",
    ]);
  });
});

describe("analytics", () => {
  const ws = buildDemoWorkspace();

  it("computes KPIs from the dataset", () => {
    const k = analyticsKpis(ws.requests);
    expect(k.total).toBe(ws.requests.length);
    expect(k.outstanding).toBe(ws.requests.filter((r) => r.status !== "Resolved").length);
    expect(k.emergencyRate).toBeCloseTo(ws.requests.filter((r) => r.classification.urgency === "Emergency").length / ws.requests.length);
    expect(k.averageResolutionHours).toBeGreaterThan(0);
    const inbox = inboxKpis(ws.requests);
    expect(inbox.open + inbox.resolved).toBe(ws.requests.length);
  });

  it("ignores missing or invalid resolution timestamps", () => {
    expect(resolutionHours({ status: "Resolved", submittedAt: "2026-11-01T00:00:00Z", resolvedAt: undefined })).toBeNull();
    expect(resolutionHours({ status: "Resolved", submittedAt: "not a date", resolvedAt: "2026-11-02T00:00:00Z" })).toBeNull();
    expect(resolutionHours({ status: "Resolved", submittedAt: "2026-11-03T00:00:00Z", resolvedAt: "2026-11-02T00:00:00Z" })).toBeNull();
    expect(resolutionHours({ status: "In Progress", submittedAt: "2026-11-01T00:00:00Z", resolvedAt: "2026-11-02T00:00:00Z" })).toBeNull();
    expect(resolutionHours({ status: "Resolved", submittedAt: "2026-11-01T00:00:00Z", resolvedAt: "2026-11-02T06:00:00Z" })).toBe(30);
  });

  it("lines every building up on the same weeks, zero-filling quiet weeks", () => {
    const props = [
      { id: "lenox-court", name: "Lenox Court" },
      { id: "nowhere", name: "No requests" },
    ];
    const { weeks, rows } = weeklyByProperty(ws.requests, props);
    expect(weeks.map((w) => w.week)).toEqual(requestsByWeek(ws.requests).map((w) => w.week));
    for (const row of rows) expect(row.cells.map((c) => c.week)).toEqual(weeks.map((w) => w.week));
    expect(rows[0].total).toBe(ws.requests.filter((r) => r.propertyId === "lenox-court").length);
    expect(rows[1].total).toBe(0);
  });

  it("returns null averages for an empty selection", () => {
    const k = analyticsKpis([]);
    expect(k.emergencyRate).toBeNull();
    expect(k.averageResolutionHours).toBeNull();
  });

  it("filters by property and date and buckets by week", () => {
    const lenox = filterRequests(ws.requests, { propertyId: "lenox-court" });
    expect(lenox.every((r) => r.propertyId === "lenox-court")).toBe(true);
    const dec = filterRequests(ws.requests, { propertyId: "all", from: "2026-12-01" });
    expect(dec.length).toBeGreaterThan(0);
    expect(countByUrgency(ws.requests).reduce((a, r) => a + r.count, 0)).toBe(ws.requests.length);
    expect(requestsByWeek(ws.requests).reduce((a, w) => a + w.Emergency + w.Urgent + w.Routine, 0)).toBe(ws.requests.length);
  });
});

describe("demo workspace and storage", () => {
  it("builds 40 deterministic synthetic requests", () => {
    const a = buildDemoWorkspace();
    const b = buildDemoWorkspace();
    expect(a.requests).toHaveLength(40);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("seeds, saves and reloads the workspace", () => {
    const storage = new MemoryStorage();
    expect(loadWorkspace(storage).status).toBe("seeded");
    const loaded = loadWorkspace(storage);
    expect(loaded.status).toBe("loaded");
    expect(loaded.workspace.requests).toHaveLength(40);
  });

  it("recovers from corrupted JSON", () => {
    const storage = new MemoryStorage();
    storage.setItem(WORKSPACE_KEY, "{not json");
    const result = loadWorkspace(storage);
    expect(result.status).toBe("recovered");
    expect(result.workspace.requests).toHaveLength(40);
    expect(() => JSON.parse(storage.getItem(WORKSPACE_KEY)!)).not.toThrow();
  });

  it("recovers from data with the wrong shape", () => {
    const storage = new MemoryStorage();
    storage.setItem(WORKSPACE_KEY, JSON.stringify({ version: 1, requests: [{ id: 3 }], counters: {} }));
    expect(loadWorkspace(storage).status).toBe("recovered");
  });

  it("survives storage that throws", () => {
    const broken: KeyValueStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => undefined,
    };
    expect(loadWorkspace(broken).status).toBe("recovered");
    expect(saveWorkspace(buildDemoWorkspace(), broken)).toBe(false);
  });

  it("resets to the demo state", () => {
    const storage = new MemoryStorage();
    const ws = buildDemoWorkspace();
    ws.requests = ws.requests.slice(0, 2);
    saveWorkspace(ws, storage);
    expect(resetWorkspace(storage).requests).toHaveLength(40);
    expect(loadWorkspace(storage).workspace.requests).toHaveLength(40);
  });

  it("falls back to default preferences when stored preferences are invalid", () => {
    const storage = new MemoryStorage();
    storage.setItem(PREFERENCES_KEY, JSON.stringify({ inboxSort: "sideways" }));
    expect(loadPreferences(storage).inboxSort).toBe("priority");
  });

  it("defaults the theme to the system setting, including for preferences saved before themes existed", () => {
    const storage = new MemoryStorage();
    expect(loadPreferences(storage).theme).toBe("system");
    storage.setItem(PREFERENCES_KEY, JSON.stringify({ inboxSort: "newest", workOrderSort: "id-asc" }));
    expect(loadPreferences(storage)).toEqual({ inboxSort: "newest", workOrderSort: "id-asc", theme: "system" });
  });

  it("saves only the changed preference, so one page cannot undo another's choice", () => {
    const storage = new MemoryStorage();
    savePreferences({ theme: "dark" }, storage);
    savePreferences({ inboxSort: "oldest" }, storage);
    savePreferences({ workOrderSort: "priority-desc" }, storage);
    expect(loadPreferences(storage)).toEqual({ inboxSort: "oldest", workOrderSort: "priority-desc", theme: "dark" });
  });
});

describe("display formatters", () => {
  const now = new Date("2026-12-03T15:00:00Z");
  it("omits the year for dates in the current year and keeps it otherwise", () => {
    expect(formatDateTimeShort("2026-12-02T16:30:00Z", now)).toBe("Dec 2, 11:30 AM");
    expect(formatDateTimeShort("2025-12-02T16:30:00Z", now)).toBe("Dec 2, 2025, 11:30 AM");
  });
  it("returns a dash for invalid timestamps", () => {
    expect(formatDateTimeShort("not a date", now)).toBe("—");
    expect(formatRelative("not a date", now)).toBe("—");
  });
});
