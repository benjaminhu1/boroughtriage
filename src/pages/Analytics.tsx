import { BarChart3 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { Button, cn, EmptyState, inputClass, PageHeader, Panel, Select } from "../components/ui/primitives";
import { PROPERTIES } from "../data/properties";
import {
  analyticsKpis,
  backlogByStatus,
  countByProperty,
  countByTrade,
  countByUrgency,
  filterRequests,
  requestsByWeek,
  type CountRow,
  type WeeklyRow,
} from "../lib/analytics";
import { formatHours, formatPercent, pluralize } from "../lib/formatters";
import { useWorkspace } from "../state/WorkspaceContext";
import { URGENCIES, type Urgency } from "../types";

const INK = "#223345";
const MUTED = "#718093";
const GRID = "#eef1f4";
const ACCENT = "#284966";
const URGENCY_FILL: Record<Urgency, string> = { Emergency: "#B83F3F", Urgent: "#A76B27", Routine: "#5B7189" };
const AXIS_TICK = { fill: MUTED, fontSize: 12 };

function ChartCard({ title, description, table, children }: { title: string; description: string; table: ReactNode; children: ReactNode }) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Panel className="flex flex-col p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <p className="text-xs text-muted">{description}</p>
        </div>
        <button type="button" className="shrink-0 text-xs text-accent underline underline-offset-2" aria-expanded={showTable} onClick={() => setShowTable((s) => !s)}>
          {showTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {showTable ? <div className="overflow-x-auto">{table}</div> : children}
    </Panel>
  );
}

function CountTable({ rows, label }: { rows: CountRow[]; label: string }) {
  const total = rows.reduce((a, r) => a + r.count, 0);
  return (
    <table className="w-full text-left text-[13px]">
      <thead className="text-muted">
        <tr className="border-b border-line">
          <th className="py-1.5 font-normal">{label}</th>
          <th className="py-1.5 text-right font-normal">Requests</th>
          <th className="py-1.5 text-right font-normal">Share</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} className="border-b border-line-soft">
            <td className="py-1.5">{r.name}</td>
            <td className="py-1.5 text-right tabular-nums">{r.count}</td>
            <td className="py-1.5 text-right text-muted tabular-nums">{formatPercent(total ? r.count / total : null)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CountTooltip({ active, payload }: TooltipContentProps<number, string>) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload as CountRow;
  return (
    <div className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs shadow-sm">
      <p className="font-medium text-ink">{row.name}</p>
      <p className="text-muted">{pluralize(row.count, "request")}</p>
    </div>
  );
}

function WeekTooltip({ active, payload }: TooltipContentProps<number, string>) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload as WeeklyRow & { total: number };
  return (
    <div className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs shadow-sm">
      <p className="font-medium text-ink">Week of {row.label}</p>
      <p className="text-ink">{pluralize(row.total, "request")}</p>
      {URGENCIES.map((u) => (
        <p key={u} className="text-muted">
          {u}: {row[u]}
        </p>
      ))}
    </div>
  );
}

/** Horizontal single-series bar chart; categories are named on the axis so color never carries identity alone. */
function HorizontalBars({ rows, fill, height }: { rows: CountRow[]; fill: (row: CountRow) => string; height?: number }) {
  return (
    <div style={{ height: height ?? Math.max(140, rows.length * 34 + 20) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 32, bottom: 0, left: 0 }} barCategoryGap={6}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={150} tick={{ ...AXIS_TICK, fill: INK }} axisLine={false} tickLine={false} />
          <Tooltip content={(props) => <CountTooltip {...(props as TooltipContentProps<number, string>)} />} cursor={{ fill: "#f3f5f8" }} />
          <Bar dataKey="count" radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false}>
            {rows.map((r) => (
              <Cell key={r.name} fill={fill(r)} />
            ))}
            <LabelList dataKey="count" position="right" fill={INK} fontSize={12} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function Analytics() {
  const { requests } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const property = params.get("property") ?? "all";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";

  function setParam(key: string, value: string, fallback: string) {
    const next = new URLSearchParams(params);
    if (value === fallback) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  }

  const rangeInvalid = Boolean(from && to && from > to);
  const filtered = useMemo(
    () => (rangeInvalid ? [] : filterRequests(requests, { propertyId: property, from: from || undefined, to: to || undefined })),
    [requests, property, from, to, rangeInvalid],
  );
  const kpis = analyticsKpis(filtered);
  const weekly = requestsByWeek(filtered).map((w) => ({ ...w, total: w.Emergency + w.Urgent + w.Routine }));
  const byTrade = countByTrade(filtered);
  const byUrgency = countByUrgency(filtered);
  const byProperty = countByProperty(filtered, PROPERTIES);
  const backlog = backlogByStatus(filtered);
  const filtersActive = property !== "all" || from || to;

  const kpiCells = [
    { label: "Total requests", value: String(kpis.total), note: "In the selected range" },
    { label: "Emergency rate", value: formatPercent(kpis.emergencyRate), note: "Share classified Emergency" },
    {
      label: "Average resolution time",
      value: formatHours(kpis.averageResolutionHours),
      note: kpis.resolutionSampleSize ? `Across ${pluralize(kpis.resolutionSampleSize, "resolved request")}` : "No resolved requests",
    },
    { label: "Outstanding", value: String(kpis.outstanding), note: "Not yet resolved" },
  ];

  return (
    <div className="px-4 py-5 lg:px-6">
      <PageHeader title="Analytics" subtitle="Volume, urgency mix and resolution times, computed from the requests in this workspace." />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Select label="Property" value={property} onChange={(e) => setParam("property", e.target.value, "all")} className="min-w-[200px]">
          <option value="all">All properties</option>
          {PROPERTIES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="text-muted">From</span>
          <input type="date" value={from} max={to || undefined} onChange={(e) => setParam("from", e.target.value, "")} className={cn(inputClass, "h-8 py-0 text-[13px]")} />
        </label>
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="text-muted">To</span>
          <input type="date" value={to} min={from || undefined} onChange={(e) => setParam("to", e.target.value, "")} className={cn(inputClass, "h-8 py-0 text-[13px]")} />
        </label>
        {filtersActive && <Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button>}
      </div>
      {rangeInvalid && (
        <p role="alert" className="mb-4 text-[13px] text-emergency">
          The start date is after the end date. Adjust the range to see results.
        </p>
      )}

      <dl className="mb-5 grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface md:grid-cols-4" data-testid="analytics-kpis">
        {kpiCells.map((c, i) => (
          <div key={c.label} className={cn("px-4 py-3", i % 2 === 1 && "border-l border-line", i >= 2 && "border-t border-line md:border-t-0", i === 2 && "md:border-l")}>
            <dt className="text-[13px] text-muted">{c.label}</dt>
            <dd className="mt-0.5 text-2xl font-semibold tabular-nums" data-testid={`analytics-${c.label.toLowerCase().replace(/\s+/g, "-")}`}>
              {c.value}
            </dd>
            <dd className="text-xs text-[#8d99a6]">{c.note}</dd>
          </div>
        ))}
      </dl>

      {filtered.length === 0 ? (
        <Panel>
          <EmptyState icon={<BarChart3 className="size-8" />} title="No requests in this range" action={<Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button>}>
            Widen the date range or choose a different property.
          </EmptyState>
        </Panel>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <ChartCard
            title="Requests over time"
            description="Requests received per week (weeks start Monday). Hover a bar for the urgency mix."
            table={
              <table className="w-full text-left text-[13px]">
                <thead className="text-muted">
                  <tr className="border-b border-line">
                    <th className="py-1.5 font-normal">Week of</th>
                    {URGENCIES.map((u) => (
                      <th key={u} className="py-1.5 text-right font-normal">
                        {u}
                      </th>
                    ))}
                    <th className="py-1.5 text-right font-normal">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {weekly.map((w) => (
                    <tr key={w.week} className="border-b border-line-soft">
                      <td className="py-1.5">{w.label}</td>
                      {URGENCIES.map((u) => (
                        <td key={u} className="py-1.5 text-right tabular-nums">
                          {w[u]}
                        </td>
                      ))}
                      <td className="py-1.5 text-right font-medium tabular-nums">{w.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          >
            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekly} margin={{ top: 16, right: 8, bottom: 0, left: -16 }} barCategoryGap="30%">
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={{ stroke: "#dfe4ea" }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
                  <Tooltip content={(props) => <WeekTooltip {...(props as TooltipContentProps<number, string>)} />} cursor={{ fill: "#f3f5f8" }} />
                  <Bar dataKey="total" fill={ACCENT} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
                    <LabelList dataKey="total" position="top" fill={INK} fontSize={12} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartCard>

          <ChartCard title="By urgency" description="Current classification, after any reviewer edits." table={<CountTable rows={byUrgency} label="Urgency" />}>
            <HorizontalBars rows={byUrgency} fill={(r) => URGENCY_FILL[r.name as Urgency]} height={150} />
            <p className="mt-2 text-xs text-muted">
              Open backlog: {backlog.map((b) => `${b.name} ${b.count}`).join(", ")}.
            </p>
          </ChartCard>

          <ChartCard title="By trade" description="Primary trade of each request." table={<CountTable rows={byTrade} label="Trade" />}>
            <HorizontalBars rows={byTrade} fill={() => ACCENT} />
          </ChartCard>

          <ChartCard title="By property" description="Where requests came from." table={<CountTable rows={byProperty} label="Property" />}>
            <HorizontalBars rows={byProperty} fill={() => ACCENT} />
          </ChartCard>
        </div>
      )}

      <p className="mt-5 text-xs text-muted">
        All figures describe the synthetic demo requests stored in this browser. Requests closed as duplicates are excluded from the average resolution time.
      </p>
    </div>
  );
}
