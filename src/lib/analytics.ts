/**
 * Operational metrics computed from whatever requests are in the workspace.
 * Every number on the Analytics page and the inbox KPI band comes from here;
 * nothing is hardcoded. With the demo data these describe synthetic requests only.
 */
import { TRADES, URGENCIES, WORK_STATUSES, type MaintenanceRequest, type Urgency } from "../types/index.js";

export interface AnalyticsFilters {
  propertyId: string; // "all" or a property id
  from?: string; // YYYY-MM-DD inclusive
  to?: string; // YYYY-MM-DD inclusive
}

export function filterRequests(requests: MaintenanceRequest[], filters: AnalyticsFilters): MaintenanceRequest[] {
  const from = filters.from ? Date.parse(`${filters.from}T00:00:00`) : -Infinity;
  const to = filters.to ? Date.parse(`${filters.to}T23:59:59.999`) : Infinity;
  return requests.filter((r) => {
    if (filters.propertyId !== "all" && r.propertyId !== filters.propertyId) return false;
    const t = Date.parse(r.submittedAt);
    return t >= from && t <= to;
  });
}

/** Hours between submission and resolution, or null when either timestamp is missing/invalid. */
export function resolutionHours(r: Pick<MaintenanceRequest, "submittedAt" | "resolvedAt" | "status">): number | null {
  if (r.status !== "Resolved" || !r.resolvedAt) return null;
  const start = Date.parse(r.submittedAt);
  const end = Date.parse(r.resolvedAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return (end - start) / 3_600_000;
}

export interface InboxKpis {
  open: number;
  emergency: number;
  awaitingReview: number;
  resolved: number;
}

export function inboxKpis(requests: MaintenanceRequest[]): InboxKpis {
  return {
    open: requests.filter((r) => r.status !== "Resolved").length,
    // Open emergencies are the operationally relevant count.
    emergency: requests.filter((r) => r.status !== "Resolved" && r.classification.urgency === "Emergency").length,
    awaitingReview: requests.filter((r) => r.reviewStatus === "Pending" && r.status !== "Resolved").length,
    resolved: requests.filter((r) => r.status === "Resolved").length,
  };
}

export interface AnalyticsKpis {
  total: number;
  emergencyRate: number | null;
  averageResolutionHours: number | null;
  /** How many resolved requests had valid timestamps for the average. */
  resolutionSampleSize: number;
  outstanding: number;
}

/** Hours to resolve each resolved request. Requests closed as duplicates were not "resolved" by any work, so they are excluded. */
export function resolutionDurations(requests: MaintenanceRequest[]): number[] {
  return requests
    .filter((r) => !r.duplicateOf)
    .map(resolutionHours)
    .filter((h): h is number => h !== null);
}

export function analyticsKpis(requests: MaintenanceRequest[]): AnalyticsKpis {
  const durations = resolutionDurations(requests);
  return {
    total: requests.length,
    emergencyRate: requests.length === 0 ? null : requests.filter((r) => r.classification.urgency === "Emergency").length / requests.length,
    averageResolutionHours: durations.length === 0 ? null : durations.reduce((a, b) => a + b, 0) / durations.length,
    resolutionSampleSize: durations.length,
    outstanding: requests.filter((r) => r.status !== "Resolved").length,
  };
}

export interface CountRow {
  name: string;
  count: number;
}

export function countByTrade(requests: MaintenanceRequest[]): CountRow[] {
  return TRADES.map((t) => ({ name: t, count: requests.filter((r) => r.classification.trade === t).length }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);
}

export function countByUrgency(requests: MaintenanceRequest[]): CountRow[] {
  return URGENCIES.map((u) => ({ name: u, count: requests.filter((r) => r.classification.urgency === u).length }));
}

export function countByProperty(requests: MaintenanceRequest[], properties: { id: string; name: string }[]): CountRow[] {
  return properties
    .map((p) => ({ name: p.name, count: requests.filter((r) => r.propertyId === p.id).length }))
    .sort((a, b) => b.count - a.count);
}

export function backlogByStatus(requests: MaintenanceRequest[]): CountRow[] {
  return WORK_STATUSES.filter((s) => s !== "Resolved").map((s) => ({ name: s, count: requests.filter((r) => r.status === s).length }));
}

export type WeeklyRow = { week: string; label: string } & Record<Urgency, number>;

/** Requests received per ISO week (Monday start, UTC), split by urgency. */
export function requestsByWeek(requests: MaintenanceRequest[]): WeeklyRow[] {
  const buckets = new Map<string, WeeklyRow>();
  for (const r of requests) {
    const d = new Date(r.submittedAt);
    if (Number.isNaN(d.getTime())) continue;
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const key = monday.toISOString().slice(0, 10);
    if (!buckets.has(key)) {
      buckets.set(key, {
        week: key,
        label: monday.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }),
        Emergency: 0,
        Urgent: 0,
        Routine: 0,
      });
    }
    buckets.get(key)![r.classification.urgency] += 1;
  }
  return [...buckets.values()].sort((a, b) => a.week.localeCompare(b.week));
}

export interface PropertyWeekRow {
  id: string;
  name: string;
  /** One entry per week in `weeks`, in the same order. */
  cells: WeeklyRow[];
  total: number;
}

/**
 * Requests per building per week, on one shared set of weeks (every week in
 * which any request in `requests` arrived), so the rows line up as a grid.
 * Weeks a building had no requests are zero-filled, never dropped.
 */
export function weeklyByProperty(
  requests: MaintenanceRequest[],
  properties: { id: string; name: string }[],
): { weeks: WeeklyRow[]; rows: PropertyWeekRow[] } {
  const weeks = requestsByWeek(requests);
  const rows = properties.map((p) => {
    const own = new Map(requestsByWeek(requests.filter((r) => r.propertyId === p.id)).map((w) => [w.week, w]));
    const cells = weeks.map((w) => own.get(w.week) ?? { week: w.week, label: w.label, Emergency: 0, Urgent: 0, Routine: 0 });
    return { id: p.id, name: p.name, cells, total: cells.reduce((a, c) => a + c.Emergency + c.Urgent + c.Routine, 0) };
  });
  return { weeks, rows };
}
