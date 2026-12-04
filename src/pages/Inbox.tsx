import { Inbox as InboxIcon, Plus, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RequestDetail } from "../components/inbox/RequestDetail";
import { RequestList } from "../components/inbox/RequestList";
import { PriorityIcon } from "../components/ui/badges";
import { Button, cn, EmptyState, inputClass, PageHeader, Select } from "../components/ui/primitives";
import { PROPERTIES, propertyName } from "../data/properties";
import { analyticsKpis, inboxKpis } from "../lib/analytics";
import { formatHours, formatRelative } from "../lib/formatters";
import { loadPreferences, savePreferences, type Preferences } from "../lib/storage";
import { sortByPriority } from "../lib/workflow";
import { useWorkspace } from "../state/WorkspaceContext";
import { TRADES, URGENCIES, WORK_STATUSES, type MaintenanceRequest, type Urgency } from "../types";

type KpiFilter = { status: string; priority: string };

/** One segment per request, colored by urgency: a count you can see at a glance. */
function UnitTicks({ units, label }: { units: { urgency: Urgency; filled: boolean }[]; label: string }) {
  const fill: Record<Urgency, string> = { Emergency: "bg-emergency", Urgent: "bg-urgent", Routine: "bg-routine/55" };
  const ring: Record<Urgency, string> = { Emergency: "ring-emergency", Urgent: "ring-urgent", Routine: "ring-routine/55" };
  return (
    <div className="flex h-5 items-stretch gap-[3px]" role="img" aria-label={label}>
      {units.length === 0 ? (
        <span className="w-full rounded-[3px] border border-dashed border-line-strong" />
      ) : (
        units.map((u, i) => (
          <span
            key={i}
            className={cn("max-w-[14px] min-w-[3px] flex-1 rounded-[3px]", u.filled ? fill[u.urgency] : cn("ring-1 ring-inset", ring[u.urgency]))}
          />
        ))
      )}
    </div>
  );
}

/**
 * The four queue numbers as tiles. Each is a filter: pressing one narrows the
 * list below. The strip under each number shows what makes it up, so the
 * count and its urgency mix read together.
 */
function KpiTiles({ requests, current, onPick }: { requests: MaintenanceRequest[]; current: KpiFilter; onPick: (f: KpiFilter) => void }) {
  const k = inboxKpis(requests);
  const open = sortByPriority(requests.filter((r) => r.status !== "Resolved"));
  const emergencies = open.filter((r) => r.classification.urgency === "Emergency");
  const awaiting = sortByPriority(open.filter((r) => r.status === "Awaiting Review"));
  const oldestAwaiting = awaiting.reduce<string | null>((min, r) => (min === null || r.submittedAt < min ? r.submittedAt : min), null);
  const resolution = analyticsKpis(requests);
  const mix = URGENCIES.map((u) => `${open.filter((r) => r.classification.urgency === u).length} ${u.toLowerCase()}`).join(", ");
  const unassigned = emergencies.filter((r) => !r.workOrder).length;

  const tiles: { label: string; value: number; filter: KpiFilter; alarm?: boolean; strip: ReactNode; note: ReactNode }[] = [
    {
      label: "Open requests",
      value: k.open,
      filter: { status: "open", priority: "all" },
      strip: <UnitTicks units={open.map((r) => ({ urgency: r.classification.urgency, filled: true }))} label={mix} />,
      note: mix,
    },
    {
      label: "Open emergencies",
      value: k.emergency,
      filter: { status: "open", priority: "Emergency" },
      alarm: k.emergency > 0,
      strip: (
        <UnitTicks
          units={emergencies.map((r) => ({ urgency: "Emergency" as const, filled: Boolean(r.workOrder) }))}
          label={`${emergencies.length - unassigned} with a work order, ${unassigned} without`}
        />
      ),
      note: unassigned === 0 ? "Every one has a work order" : `${unassigned} without a work order`,
    },
    {
      label: "Awaiting review",
      value: k.awaitingReview,
      filter: { status: "Awaiting Review", priority: "all" },
      strip: <UnitTicks units={awaiting.map((r) => ({ urgency: r.classification.urgency, filled: false }))} label="Requests waiting for a coordinator, by urgency" />,
      note: oldestAwaiting ? `Oldest submitted ${formatRelative(oldestAwaiting)}` : "Nothing waiting",
    },
    {
      label: "Resolved",
      value: k.resolved,
      filter: { status: "Resolved", priority: "all" },
      strip: null,
      note: resolution.averageResolutionHours === null ? "No resolved requests" : `${formatHours(resolution.averageResolutionHours)} on average to resolve`,
    },
  ];

  return (
    <div className="mb-5 grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4" data-testid="kpi-strip">
      {tiles.map((t) => {
        const active = current.status === t.filter.status && current.priority === t.filter.priority;
        return (
          <button
            key={t.label}
            type="button"
            onClick={() => onPick(t.filter)}
            aria-pressed={active}
            className={cn(
              "group flex min-w-0 flex-col rounded-2xl border p-1.5 text-left transition-colors",
              active ? "border-accent/40 bg-accent-soft" : "border-line bg-mist hover:border-line-strong",
            )}
          >
            <span className="flex items-center justify-between gap-2 px-2 pt-0.5 pb-1.5 text-[12.5px] sm:px-2.5 sm:pt-1 sm:pb-2 sm:text-[13px]">
              <span className={cn("flex items-center gap-1.5 font-medium", active ? "text-accent" : "text-ink-2")}>
                {t.alarm && <PriorityIcon urgency="Emergency" />}
                {t.label}
              </span>
              <span className={cn("text-[12px] max-sm:hidden", active ? "text-accent" : "text-muted opacity-0 group-hover:opacity-100")}>
                {active ? "Showing" : "Show"}
              </span>
            </span>
            <span className="flex flex-1 flex-col gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 shadow-card sm:px-3.5 sm:py-3">
              <span
                className={cn("text-[24px] leading-none font-medium sm:text-[30px] tracking-[-0.03em] tabular-nums", t.alarm ? "text-emergency" : "text-ink")}
                data-testid={`kpi-${t.label.toLowerCase().replace(/\s+/g, "-")}`}
              >
                {t.value}
              </span>
              <span className="max-sm:hidden">{t.strip ?? <span className="block h-5" aria-hidden />}</span>
              <span className="truncate text-[12.5px] text-muted max-sm:hidden">{t.note}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default function Inbox() {
  const { requests, getRequest } = useWorkspace();
  const { requestId } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [prefs, setPrefs] = useState<Preferences>(() => loadPreferences());

  const q = params.get("q") ?? "";
  const property = params.get("property") ?? "all";
  const trade = params.get("trade") ?? "all";
  const priority = params.get("priority") ?? "all";
  const status = params.get("status") ?? "open";

  function setFilter(key: string, value: string, fallback: string) {
    const next = new URLSearchParams(params);
    if (value === fallback) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  }

  function setSort(sort: Preferences["inboxSort"]) {
    const next = { ...prefs, inboxSort: sort };
    setPrefs(next);
    savePreferences({ inboxSort: sort });
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = requests.filter((r) => {
      if (property !== "all" && r.propertyId !== property) return false;
      if (trade !== "all" && r.classification.trade !== trade) return false;
      if (priority !== "all" && r.classification.urgency !== priority) return false;
      if (status === "open" && r.status === "Resolved") return false;
      if (status !== "open" && status !== "all" && r.status !== status) return false;
      if (needle) {
        const hay = `${r.id} ${r.title} ${r.description} ${r.unit} ${propertyName(r.propertyId)}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    if (prefs.inboxSort === "priority") return sortByPriority(list);
    const dir = prefs.inboxSort === "newest" ? -1 : 1;
    return [...list].sort((a, b) => dir * (Date.parse(a.submittedAt) - Date.parse(b.submittedAt)));
  }, [requests, q, property, trade, priority, status, prefs.inboxSort]);

  const routed = requestId ? getRequest(requestId) : undefined;
  // On desktop, show the first request when nothing is selected.
  const selected = routed ?? filtered[0];
  const search = params.toString() ? `?${params.toString()}` : "";
  const filtersActive = q || property !== "all" || trade !== "all" || priority !== "all" || status !== "open";

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className={cn(requestId && "hidden lg:block")}>
        <PageHeader
          title="Maintenance inbox"
          subtitle={`${requests.length} requests across ${PROPERTIES.length} buildings, highest priority first`}
          actions={
            <Button variant="primary" onClick={() => navigate("/new")}>
              <Plus className="size-4" strokeWidth={2} aria-hidden />
              New request
            </Button>
          }
        />
        <KpiTiles
          requests={requests}
          current={{ status, priority }}
          onPick={(f) => {
            const next = new URLSearchParams(params);
            next.delete("priority");
            next.delete("status");
            if (f.priority !== "all") next.set("priority", f.priority);
            if (f.status !== "open") next.set("status", f.status);
            setParams(next, { replace: true });
          }}
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card lg:grid lg:h-[calc(100vh-3rem)] lg:min-h-[600px] lg:grid-cols-[minmax(340px,400px)_1fr]">
        {/* Left: filters + list */}
        <div className={cn("flex min-h-0 flex-col lg:border-r lg:border-line-soft", requestId && "hidden lg:flex")}>
          <div className="space-y-2.5 border-b border-line-soft px-3.5 pt-3.5 pb-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" strokeWidth={1.75} aria-hidden />
              <input
                type="search"
                aria-label="Search requests"
                placeholder="Search by ID, title, unit or description"
                value={q}
                onChange={(e) => setFilter("q", e.target.value, "")}
                className={cn(inputClass, "rounded-full pl-9")}
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <Select label="Property" variant="filter" active={property !== "all"} value={property} onChange={(e) => setFilter("property", e.target.value, "all")}>
                <option value="all">All properties</option>
                {PROPERTIES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Select label="Trade" variant="filter" active={trade !== "all"} value={trade} onChange={(e) => setFilter("trade", e.target.value, "all")}>
                <option value="all">All trades</option>
                {TRADES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
              <Select label="Priority" variant="filter" active={priority !== "all"} value={priority} onChange={(e) => setFilter("priority", e.target.value, "all")}>
                <option value="all">All priorities</option>
                {URGENCIES.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </Select>
              <Select label="Status" variant="filter" active={status !== "open"} value={status} onChange={(e) => setFilter("status", e.target.value, "open")}>
                <option value="open">Open requests</option>
                <option value="all">All statuses</option>
                {WORK_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] text-muted tabular-nums" aria-live="polite">
                {filtered.length} of {requests.length} requests
                {filtersActive && (
                  <>
                    {" "}
                    <button type="button" className="ml-1 font-medium text-accent hover:underline" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                      Clear filters
                    </button>
                  </>
                )}
              </span>
              <label className="flex items-center gap-1.5 text-[12.5px] text-muted">
                Sort
                <select
                  aria-label="Sort requests"
                  value={prefs.inboxSort}
                  onChange={(e) => setSort(e.target.value as Preferences["inboxSort"])}
                  className="h-8 cursor-pointer rounded-full border border-line bg-surface px-2.5 text-[12.5px] text-ink hover:border-line-strong"
                >
                  <option value="priority">Priority</option>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>
              </label>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <EmptyState icon={<InboxIcon className="size-8" />} title="No requests match these filters" action={<Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button>}>
                Try a different property or status, or search for a request ID.
              </EmptyState>
            ) : (
              <RequestList requests={filtered} selectedId={selected?.id} onSelect={(id) => navigate(`/inbox/${id}${search}`)} />
            )}
          </div>
        </div>

        {/* Right: detail */}
        <div className={cn("min-h-0 overflow-y-auto", !requestId && "hidden lg:block")}>
          {requestId && !routed ? (
            <EmptyState title={`Request ${requestId} was not found`} action={<Link to="/inbox" className="font-medium text-accent hover:underline">Back to inbox</Link>}>
              It may have been removed when the demo data was reset.
            </EmptyState>
          ) : selected ? (
            <RequestDetail key={selected.id} request={selected} onBack={requestId ? () => navigate(`/inbox${search}`) : undefined} />
          ) : (
            <EmptyState icon={<InboxIcon className="size-8" />} title="Nothing selected">
              Choose a request from the list to review its classification.
            </EmptyState>
          )}
        </div>
      </div>
    </div>
  );
}
