import { ArrowDown, ArrowUp, ClipboardList, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ActivityHistory } from "../components/inbox/ActivityHistory";
import { EmergencyBanner } from "../components/classification/ClassificationViews";
import { FlagBadge, StatusBadge, StatusIcon, UrgencyBadge } from "../components/ui/badges";
import { Button, cn, EmptyState, inputClass, PageHeader, Select } from "../components/ui/primitives";
import { PROPERTIES, propertyName } from "../data/properties";
import { formatDateTime, formatDateTimeShort, formatRelative } from "../lib/formatters";
import { loadPreferences, savePreferences } from "../lib/storage";
import { canTransition, createWorkOrder, reassignWorkOrder, STATUS_TRANSITIONS, updateStatus } from "../lib/workflow";
import { useWorkspace } from "../state/WorkspaceContext";
import { ASSIGNMENT_TEAMS, compareUrgency, URGENCIES, WORK_STATUSES, type AssignmentTeam, type MaintenanceRequest, type WorkStatus } from "../types";

type SortKey = "updated" | "submitted" | "priority" | "id";
type SortDir = "asc" | "desc";

const now = () => new Date().toISOString();

function lastUpdated(r: MaintenanceRequest): string {
  return r.activity.at(-1)?.at ?? r.submittedAt;
}

function parseSort(value: string): { key: SortKey; dir: SortDir } {
  const [key, dir] = value.split("-");
  const k: SortKey = key === "submitted" || key === "priority" || key === "id" ? key : "updated";
  return { key: k, dir: dir === "asc" ? "asc" : "desc" };
}

function statusActionLabel(from: WorkStatus, to: WorkStatus): string {
  if (to === "In Progress") return from === "Resolved" ? "Reopen" : "Start work";
  if (to === "Resolved") return "Mark resolved";
  if (to === "Assigned") return from === "Approved" ? "Mark assigned" : "Move back to assigned";
  if (to === "Approved") return "Unassign";
  return to;
}

/** Why the first unavailable next status is blocked, if any. */
function blockedReason(request: MaintenanceRequest): string | null {
  for (const to of STATUS_TRANSITIONS[request.status]) {
    const check = canTransition(request, to);
    if (!check.ok) return check.reason;
  }
  return null;
}

export default function WorkOrders() {
  const { requests, getRequest } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [sort, setSortState] = useState(() => parseSort(loadPreferences().workOrderSort));

  const q = params.get("q") ?? "";
  const status = params.get("status") ?? "all";
  const property = params.get("property") ?? "all";
  const team = params.get("team") ?? "all";
  const urgency = params.get("urgency") ?? "all";
  const openId = params.get("open");
  const open = openId ? getRequest(openId) : undefined;

  function setParam(key: string, value: string | null, fallback?: string) {
    const next = new URLSearchParams(params);
    if (value === null || value === fallback) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: key !== "open" });
  }

  function setSort(key: SortKey) {
    const next = { key, dir: (sort.key === key && sort.dir === "desc" ? "asc" : "desc") as SortDir };
    setSortState(next);
    savePreferences({ ...loadPreferences(), workOrderSort: `${next.key}-${next.dir}` });
  }

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = requests.filter((r) => {
      if (status !== "all" && r.status !== status) return false;
      if (property !== "all" && r.propertyId !== property) return false;
      if (urgency !== "all" && r.classification.urgency !== urgency) return false;
      if (team === "unassigned" && r.workOrder?.assignedTeam) return false;
      if (team !== "all" && team !== "unassigned" && r.workOrder?.assignedTeam !== team) return false;
      if (needle) {
        const hay = `${r.id} ${r.workOrder?.id ?? ""} ${r.title} ${r.unit} ${propertyName(r.propertyId)}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sort.key) {
        case "priority":
          return dir * (compareUrgency(a.classification.urgency, b.classification.urgency) || Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
        case "submitted":
          return dir * (Date.parse(a.submittedAt) - Date.parse(b.submittedAt));
        case "id":
          return dir * a.id.localeCompare(b.id);
        default:
          return dir * (Date.parse(lastUpdated(a)) - Date.parse(lastUpdated(b)));
      }
    });
  }, [requests, q, status, property, team, urgency, sort]);

  const counts = useMemo(() => Object.fromEntries(WORK_STATUSES.map((s) => [s, requests.filter((r) => r.status === s).length])), [requests]);
  const filtersActive = q || status !== "all" || property !== "all" || team !== "all" || urgency !== "all";

  function sortHeader(label: string, k: SortKey) {
    const active = sort.key === k;
    return (
      <th key={k} className="h-9 px-3 font-normal" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
        <button type="button" onClick={() => setSort(k)} className={cn("inline-flex items-center gap-1 hover:text-ink", active && "text-ink")}>
          {label}
          {active && (sort.dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
        </button>
      </th>
    );
  }

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader title="Work orders" subtitle="From review to resolution. Status changes and assignments are simulated in this browser." />

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="overflow-x-auto border-b border-line-soft px-3.5 pt-3.5 pb-3">
      {/* The statuses are a pipeline, left to right; each stage is a filter. */}
      <div className="inline-flex gap-0.5 rounded-full bg-mist p-[3px]" role="group" aria-label="Filter by status">
        {(["all", ...WORK_STATUSES] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => setParam("status", s, "all")}
            className={cn(
              "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] whitespace-nowrap transition-colors",
              status === s ? "bg-surface font-medium text-ink shadow-card ring-1 ring-line" : "text-muted hover:text-ink",
            )}
          >
            {s !== "all" && <StatusIcon status={s} />}
            {s === "all" ? "All" : s}
            <span className="text-[12px] text-muted tabular-nums">{s === "all" ? requests.length : counts[s]}</span>
          </button>
        ))}
      </div>
      </div>

        <div className="flex flex-wrap items-center gap-1.5 px-3.5 pb-3">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" strokeWidth={1.75} aria-hidden />
            <input
              type="search"
              aria-label="Search work orders"
              placeholder="Search by ID, title or unit"
              value={q}
              onChange={(e) => setParam("q", e.target.value, "")}
              className={cn(inputClass, "rounded-full pl-9 text-[12.5px] [&:not(textarea)]:h-8")}
            />
          </div>
          <Select label="Property" variant="filter" active={property !== "all"} value={property} onChange={(e) => setParam("property", e.target.value, "all")}>
            <option value="all">All properties</option>
            {PROPERTIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select label="Assigned team" variant="filter" active={team !== "all"} value={team} onChange={(e) => setParam("team", e.target.value, "all")}>
            <option value="all">All teams</option>
            <option value="unassigned">Unassigned</option>
            {ASSIGNMENT_TEAMS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
          <Select label="Priority" variant="filter" active={urgency !== "all"} value={urgency} onChange={(e) => setParam("urgency", e.target.value, "all")}>
            <option value="all">All priorities</option>
            {URGENCIES.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
          <span className="ml-auto flex items-center gap-2 text-[12.5px] text-muted tabular-nums" aria-live="polite">
            {filtersActive && (
              <button type="button" className="font-medium text-accent hover:underline" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                Clear filters
              </button>
            )}
            {rows.length} of {requests.length}
          </span>
        </div>

        {rows.length === 0 ? (
          <EmptyState icon={<ClipboardList className="size-8" />} title="No work orders match" action={<Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button>}>
            Change the status, team or priority filter to see more.
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-[13px]" data-testid="work-order-table">
              <thead className="border-y border-line-soft text-muted">
                <tr>
                  {sortHeader("Request", "id")}
                  <th className="h-9 px-3 font-normal">Issue</th>
                  {sortHeader("Priority", "priority")}
                  <th className="h-9 px-3 font-normal">Status</th>
                  <th className="h-9 px-3 font-normal">Assigned team</th>
                  {sortHeader("Submitted", "submitted")}
                  {sortHeader("Updated", "updated")}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    data-testid="work-order-row"
                    className={cn("cursor-pointer border-b border-line-soft hover:bg-mist/60", openId === r.id && "bg-accent-soft hover:bg-accent-soft")}
                    onClick={() => setParam("open", r.id)}
                  >
                    <td className="px-3 py-3 align-top whitespace-nowrap">
                      <button
                        type="button"
                        className="font-medium text-accent hover:underline"
                        onClick={(e) => {
                          e.stopPropagation();
                          setParam("open", r.id);
                        }}
                      >
                        {r.id}
                      </button>
                      {r.workOrder && <div className="text-xs text-muted tabular-nums">{r.workOrder.id}</div>}
                    </td>
                    <td className="max-w-[320px] px-3 py-3 align-top">
                      <div className="truncate font-medium">{r.title}</div>
                      <div className="truncate text-xs text-muted">
                        {propertyName(r.propertyId)} {r.unit}, {r.classification.trade}
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <UrgencyBadge urgency={r.classification.urgency} />
                    </td>
                    <td className="px-3 py-3 align-top">
                      <StatusBadge status={r.status} />
                      {r.duplicateOf && <div className="mt-0.5 text-xs text-muted">Duplicate of {r.duplicateOf}</div>}
                    </td>
                    <td className="px-3 py-3 align-top">{r.workOrder?.assignedTeam ?? <span className="text-muted">Unassigned</span>}</td>
                    <td className="px-3 py-3 align-top whitespace-nowrap text-muted tabular-nums">{formatDateTimeShort(r.submittedAt)}</td>
                    <td className="px-3 py-3 align-top whitespace-nowrap text-muted tabular-nums">{formatRelative(lastUpdated(r))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {openId && <WorkOrderDrawer request={open} requestedId={openId} onClose={() => setParam("open", null)} />}
    </div>
  );
}

function WorkOrderDrawer({ request, requestedId, onClose }: { request: MaintenanceRequest | undefined; requestedId: string; onClose: () => void }) {
  const { runAction, nextWorkOrderId } = useWorkspace();
  const panelRef = useRef<HTMLElement>(null);
  const [team, setTeam] = useState<AssignmentTeam | "">(request?.workOrder?.assignedTeam ?? request?.classification.suggested_assignment ?? "");

  useEffect(() => {
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    setTeam(request?.workOrder?.assignedTeam ?? request?.classification.suggested_assignment ?? "");
  }, [request?.id, request?.workOrder?.assignedTeam, request?.classification.suggested_assignment]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-[rgb(14_16_20/0.4)]" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="wo-drawer-title"
        data-testid="work-order-drawer"
        ref={panelRef}
        tabIndex={-1}
        className="relative outline-none flex h-full w-full max-w-xl flex-col border-l border-line bg-surface shadow-pop"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs text-muted">
              {requestedId}
              {request?.workOrder && <>, {request.workOrder.id}</>}
            </p>
            <h2 id="wo-drawer-title" className="truncate text-base font-semibold">
              {request?.title ?? "Request not found"}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-muted hover:bg-line-soft hover:text-ink" aria-label="Close work order">
            <X className="size-4" />
          </button>
        </div>

        {!request ? (
          <EmptyState title={`${requestedId} does not exist`}>It may have been removed when the demo data was reset.</EmptyState>
        ) : (
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <UrgencyBadge urgency={request.classification.urgency} />
              <StatusBadge status={request.status} />
              {request.reviewStatus !== "Approved" && <FlagBadge tone="warning">Classification not approved</FlagBadge>}
            </div>
            {request.classification.urgency === "Emergency" && request.status !== "Resolved" && <EmergencyBanner />}

            <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-[13px]">
              <dt className="text-muted">Location</dt>
              <dd>
                {propertyName(request.propertyId)}, unit {request.unit}
                {request.location ? ` (${request.location})` : ""}
              </dd>
              <dt className="text-muted">Trade</dt>
              <dd>{request.classification.trade}</dd>
              <dt className="text-muted">Suggested team</dt>
              <dd>{request.classification.suggested_assignment}</dd>
              <dt className="text-muted">Submitted</dt>
              <dd>{formatDateTime(request.submittedAt)}</dd>
              {request.resolvedAt && (
                <>
                  <dt className="text-muted">Resolved</dt>
                  <dd>
                    {formatDateTime(request.resolvedAt)}
                    {request.resolution ? ` (${request.resolution})` : ""}
                  </dd>
                </>
              )}
            </dl>

            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Status</h3>
              {request.reviewStatus !== "Approved" ? (
                <p className="text-[13px] text-muted">
                  Approve the classification in the{" "}
                  <Link to={`/inbox/${request.id}`} className="text-accent underline underline-offset-2">
                    inbox
                  </Link>{" "}
                  before changing its status.
                </p>
              ) : STATUS_TRANSITIONS[request.status].length === 0 ? (
                <p className="text-[13px] text-muted">No status changes are available.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {STATUS_TRANSITIONS[request.status].map((to) => {
                    const check = canTransition(request, to);
                    return (
                      <Button
                        key={to}
                        size="sm"
                        variant={to === "Resolved" || (to === "In Progress" && request.status !== "Resolved") ? "primary" : "secondary"}
                        disabled={!check.ok}
                        title={check.ok ? undefined : check.reason}
                        onClick={() => runAction(request.id, (r) => updateStatus(r, to, now()), `${request.id} moved to ${to}.`)}
                      >
                        {statusActionLabel(request.status, to)}
                      </Button>
                    );
                  })}
                </div>
              )}
              {request.reviewStatus === "Approved" && blockedReason(request) && <p className="mt-1.5 text-xs text-muted">{blockedReason(request)}</p>}
            </section>

            <section>
              <h3 className="mb-2 text-[13px] font-semibold">{request.workOrder ? "Assignment" : "Work order"}</h3>
              {request.reviewStatus !== "Approved" ? (
                <p className="text-[13px] text-muted">A work order can be created after the classification is approved.</p>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <Select label="Team" value={team} onChange={(e) => setTeam(e.target.value as AssignmentTeam)} className="min-w-[220px]">
                    {ASSIGNMENT_TEAMS.map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </Select>
                  {request.workOrder ? (
                    <Button
                      disabled={!team || team === request.workOrder.assignedTeam}
                      onClick={() => team && runAction(request.id, (r) => reassignWorkOrder(r, team, now()), `Reassigned to ${team} (simulated; nobody was notified).`)}
                    >
                      Reassign
                    </Button>
                  ) : (
                    <Button
                      variant="primary"
                      disabled={!team || request.status === "Resolved"}
                      onClick={() =>
                        team && runAction(request.id, (r) => createWorkOrder(r, team, nextWorkOrderId(), now()), `Work order created and assigned to ${team} (simulated).`)
                      }
                    >
                      Create work order
                    </Button>
                  )}
                </div>
              )}
              <p className="mt-1.5 text-xs text-muted">Assignments are recorded here only. No vendor or technician is contacted.</p>
            </section>

            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Activity history</h3>
              <ActivityHistory entries={request.activity} />
            </section>

            <Link to={`/inbox/${request.id}`} className="inline-block text-[13px] text-accent underline underline-offset-2">
              Open full request in the inbox
            </Link>
          </div>
        )}
      </aside>
    </div>
  );
}
