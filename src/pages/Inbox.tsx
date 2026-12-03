import { Inbox as InboxIcon, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RequestDetail } from "../components/inbox/RequestDetail";
import { RequestList } from "../components/inbox/RequestList";
import { PriorityIcon } from "../components/ui/badges";
import { Button, cn, EmptyState, inputClass, PageHeader, Select } from "../components/ui/primitives";
import { PROPERTIES, propertyName } from "../data/properties";
import { inboxKpis } from "../lib/analytics";
import { loadPreferences, savePreferences, type Preferences } from "../lib/storage";
import { sortByPriority } from "../lib/workflow";
import { useWorkspace } from "../state/WorkspaceContext";
import { TRADES, URGENCIES, WORK_STATUSES, type MaintenanceRequest } from "../types";

type KpiFilter = { status: string; priority: string };

function KpiStrip({ requests, current, onPick }: { requests: MaintenanceRequest[]; current: KpiFilter; onPick: (f: KpiFilter) => void }) {
  const k = inboxKpis(requests);
  const cells: { label: string; value: number; filter: KpiFilter; emergency?: boolean }[] = [
    { label: "Open requests", value: k.open, filter: { status: "open", priority: "all" } },
    { label: "Open emergencies", value: k.emergency, filter: { status: "open", priority: "Emergency" }, emergency: true },
    { label: "Awaiting review", value: k.awaitingReview, filter: { status: "Awaiting Review", priority: "all" } },
    { label: "Resolved", value: k.resolved, filter: { status: "Resolved", priority: "all" } },
  ];
  return (
    <div className="mb-4 grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface md:grid-cols-4" data-testid="kpi-strip">
      {cells.map((c, i) => {
        const active = current.status === c.filter.status && current.priority === c.filter.priority;
        const alarm = c.emergency && c.value > 0;
        return (
          <button
            key={c.label}
            type="button"
            onClick={() => onPick(c.filter)}
            aria-pressed={active}
            title={`Show ${c.label.toLowerCase()}`}
            className={cn(
              "flex items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-canvas",
              i % 2 === 1 && "border-l border-line",
              i >= 2 && "border-t border-line md:border-t-0",
              i === 2 && "md:border-l",
              active && "bg-canvas shadow-[inset_0_-2px_0_var(--color-accent)]",
            )}
          >
            <span className="flex items-center gap-1.5 text-[13px] text-muted">
              {alarm && <PriorityIcon urgency="Emergency" />}
              {c.label}
            </span>
            <span
              className={cn("text-xl font-semibold tabular-nums", alarm ? "text-emergency" : "text-ink")}
              data-testid={`kpi-${c.label.toLowerCase().replace(/\s+/g, "-")}`}
            >
              {c.value}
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
    savePreferences(next);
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
    <div className="px-4 py-5 lg:px-6">
      <div className={cn(requestId && "hidden lg:block")}>
        <PageHeader
          title="Maintenance inbox"
          subtitle="Review, prioritize and organize incoming maintenance requests."
          actions={
            <Button variant="primary" onClick={() => navigate("/new")}>
              <Plus className="size-4" aria-hidden />
              New request
            </Button>
          }
        />
        <KpiStrip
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

      <div className="overflow-hidden rounded-lg border border-line bg-surface lg:grid lg:h-[calc(100vh-12.75rem)] lg:min-h-[560px] lg:grid-cols-[minmax(330px,380px)_1fr]">
        {/* Left: filters + list */}
        <div className={cn("flex min-h-0 flex-col lg:border-r lg:border-line", requestId && "hidden lg:flex")}>
          <div className="space-y-2 border-b border-line p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <input
                type="search"
                aria-label="Search requests"
                placeholder="Search by ID, title, unit or description"
                value={q}
                onChange={(e) => setFilter("q", e.target.value, "")}
                className={cn(inputClass, "pl-8")}
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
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
              <span className="text-xs text-muted" aria-live="polite">
                {filtered.length} of {requests.length} requests
                {filtersActive && (
                  <>
                    {" "}
                    <button type="button" className="text-accent underline underline-offset-2" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                      Clear filters
                    </button>
                  </>
                )}
              </span>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                Sort
                <select
                  aria-label="Sort requests"
                  value={prefs.inboxSort}
                  onChange={(e) => setSort(e.target.value as Preferences["inboxSort"])}
                  className="h-7 rounded-md border border-line bg-surface px-1.5 text-xs text-ink hover:border-[#cbd3dc]"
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
            <EmptyState title={`Request ${requestId} was not found`} action={<Link to="/inbox" className="text-accent underline">Back to inbox</Link>}>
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
