/*
 * Analytics: how much arrived, how urgent it was, where it came from and how
 * fast it was closed. Layout, top to bottom:
 *   1. Four tiles (volume, emergency share, time to resolve, open backlog),
 *      each with a strip that shows what the number is made of.
 *   2. Weekly volume split by urgency, beside a building-by-week grid that
 *      shows where the load sits.
 *   3. Ranked lists by trade and by building, with share bars.
 * Every chart has a table view, and urgency is always named, never color alone.
 */
import { BarChart3, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { Button, cn, EmptyState, PageHeader, Panel, PanelHeader, Select } from "../components/ui/primitives";
import { PROPERTIES } from "../data/properties";
import {
  analyticsKpis,
  backlogByStatus,
  countByTrade,
  filterRequests,
  resolutionDurations,
  weeklyByProperty,
  type CountRow,
  type WeeklyRow,
} from "../lib/analytics";
import { formatHours, formatPercent, pluralize } from "../lib/formatters";
import { useWorkspace } from "../state/WorkspaceContext";
import { URGENCIES, type MaintenanceRequest, type Urgency } from "../types";

const URGENCY_FILL: Record<Urgency, string> = {
  Emergency: "var(--color-emergency)",
  Urgent: "var(--color-urgent)",
  Routine: "var(--color-line-strong)",
};
const URGENCY_DOT: Record<Urgency, string> = { Emergency: "bg-emergency", Urgent: "bg-urgent", Routine: "bg-line-strong" };
const AXIS_TICK = { fill: "var(--color-muted)", fontSize: 12 };

/** Panel with a chart and a table view of the same numbers. */
function ChartPanel({
  title,
  description,
  table,
  children,
  className,
  legend,
}: {
  title: string;
  description?: string;
  table: ReactNode;
  children: ReactNode;
  className?: string;
  legend?: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Panel className={cn("flex flex-col", className)}>
      <PanelHeader
        title={title}
        description={description}
        action={
          <div className="ml-auto flex items-center gap-4 pt-0.5">
            {!showTable && legend}
            <button
              type="button"
              className="shrink-0 text-[12.5px] font-medium text-accent hover:underline"
              aria-expanded={showTable}
              onClick={() => setShowTable((s) => !s)}
            >
              {showTable ? "Show chart" : "Show table"}
            </button>
          </div>
        }
      />
      <div className="min-w-0 flex-1 px-5 pb-5">{showTable ? <div className="overflow-x-auto">{table}</div> : children}</div>
    </Panel>
  );
}

function UrgencyLegend() {
  return (
    <ul className="hidden items-center gap-3 text-[12px] text-muted sm:flex" aria-label="Legend">
      {URGENCIES.map((u) => (
        <li key={u} className="flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", URGENCY_DOT[u])} aria-hidden />
          {u}
        </li>
      ))}
    </ul>
  );
}

const th = "h-9 border-b border-line-soft font-normal text-muted";
const td = "h-10 border-b border-line-soft tabular-nums";

function CountTable({ rows, label }: { rows: CountRow[]; label: string }) {
  const total = rows.reduce((a, r) => a + r.count, 0);
  return (
    <table className="w-full text-left text-[13px]">
      <thead>
        <tr>
          <th className={th}>{label}</th>
          <th className={cn(th, "text-right")}>Requests</th>
          <th className={cn(th, "text-right")}>Share</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name}>
            <td className={td}>{r.name}</td>
            <td className={cn(td, "text-right")}>{r.count}</td>
            <td className={cn(td, "text-right text-muted")}>{formatPercent(total ? r.count / total : null)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WeekTooltip({ active, payload }: TooltipContentProps<number, string>) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload as WeeklyRow & { total: number };
  return (
    <div className="min-w-[150px] rounded-[10px] bg-tip px-3 py-2 text-[12px] text-white shadow-pop">
      <p className="mb-1 font-medium">Week of {row.label}</p>
      {[...URGENCIES].map((u) => (
        <p key={u} className="flex items-center justify-between gap-4 text-white/75">
          <span className="flex items-center gap-1.5">
            <span className={cn("size-1.5 rounded-full", URGENCY_DOT[u])} aria-hidden />
            {u}
          </span>
          <span className="text-white tabular-nums">{row[u]}</span>
        </p>
      ))}
      <p className="mt-1 flex justify-between gap-4 border-t border-white/15 pt-1">
        <span>Total</span>
        <span className="tabular-nums">{row.total}</span>
      </p>
    </div>
  );
}

/** A strip of ticks filled to a share; used for the emergency rate. */
function ShareTicks({ share, count = 40, label }: { share: number | null; count?: number; label: string }) {
  const filled = share === null ? 0 : Math.round(share * count);
  return (
    <div className="flex h-5 gap-[2px]" role="img" aria-label={label}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={cn("flex-1 rounded-[2px]", i < filled ? "bg-emergency" : "bg-line")} />
      ))}
    </div>
  );
}

/** Each resolved request as a tick on a 0-to-slowest scale, with the average marked. */
function ResolutionStrip({ hours, average }: { hours: number[]; average: number | null }) {
  if (hours.length === 0) return <span className="h-5 border-b border-dashed border-line-strong" aria-hidden />;
  const max = Math.max(...hours, 1);
  return (
    <div className="relative mx-1.5 h-5" role="img" aria-label={`Fastest ${formatHours(Math.min(...hours))}, slowest ${formatHours(max)}`}>
      <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
      {hours.map((h, i) => (
        <span key={i} className="absolute top-1 bottom-1 w-[3px] -translate-x-1/2 rounded-full bg-resolved/45" style={{ left: `${(h / max) * 100}%` }} />
      ))}
      {average !== null && (
        <span className="absolute inset-y-0 w-[3px] -translate-x-1/2 rounded-full bg-ink" style={{ left: `${(average / max) * 100}%` }} />
      )}
    </div>
  );
}

function Tile({ label, value, testId, strip, note }: { label: string; value: string; testId: string; strip: ReactNode; note: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-line bg-mist p-1.5">
      <dt className="px-2.5 pt-1 pb-2 text-[13px] font-medium text-ink-2">{label}</dt>
      <dd className="flex flex-1 flex-col gap-3 rounded-xl border border-line bg-surface px-3.5 py-3 shadow-card">
        <span className="text-[30px] leading-none font-medium tracking-[-0.03em] text-ink tabular-nums" data-testid={testId}>
          {value}
        </span>
        {strip}
        <span className="text-[12.5px] leading-snug text-muted">{note}</span>
      </dd>
    </div>
  );
}

/** Building-by-week grid: one cell per building per week, darker where more arrived, with emergencies called out. */
function LoadGrid({ data }: { data: ReturnType<typeof weeklyByProperty> }) {
  const max = Math.max(1, ...data.rows.flatMap((r) => r.cells.map((c) => c.Emergency + c.Urgent + c.Routine)));
  const latest = data.weeks[data.weeks.length - 1]?.week;
  return (
    <div className="grid gap-[3px]" style={{ gridTemplateColumns: `minmax(76px,1fr) repeat(${data.weeks.length}, minmax(30px, 52px)) 36px` }}>
      <span />
      {data.weeks.map((w) => (
        <span key={w.week} className={cn("pb-1 text-center text-[11px] tracking-[-0.01em] whitespace-nowrap tabular-nums sm:text-[11.5px]", w.week === latest ? "font-medium text-accent" : "text-muted")}>
          {w.label}
        </span>
      ))}
      <span className="pb-1 text-right text-[11.5px] text-muted">Total</span>
      {data.rows.map((row) => (
        <Row key={row.id} row={row} max={max} />
      ))}
    </div>
  );
}

function Row({ row, max }: { row: ReturnType<typeof weeklyByProperty>["rows"][number]; max: number }) {
  return (
    <>
      <span className="flex min-w-0 items-center pr-2 text-[13px] text-ink" title={row.name}>
        {/* First word on phones (Lenox, Riverside...), the full name from sm up. */}
        <span className="truncate sm:hidden">{row.name.split(" ")[0]}</span>
        <span className="truncate max-sm:hidden">{row.name}</span>
      </span>
      {row.cells.map((c) => {
        const n = c.Emergency + c.Urgent + c.Routine;
        const level = n === 0 ? 0 : Math.ceil((n / max) * 4); // 1..4
        const label = `${row.name}, week of ${c.label}: ${pluralize(n, "request")}${c.Emergency ? `, ${c.Emergency} emergency` : ""}`;
        return (
          <span
            key={c.week}
            role="img"
            aria-label={label}
            title={label}
            className={cn(
              "relative flex h-9 items-center justify-center rounded-[8px] text-[12.5px] tabular-nums",
              level === 0 && "border border-dashed border-line text-faint",
              level === 1 && "bg-accent/[.07] text-ink-2",
              level === 2 && "bg-accent/[.16] text-ink",
              level === 3 && "bg-accent/[.28] text-ink",
              level === 4 && "bg-accent/[.42] font-medium text-ink",
            )}
          >
            {n === 0 ? "" : n}
            {c.Emergency > 0 && (
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-emergency ring-2 ring-surface" aria-hidden />
            )}
          </span>
        );
      })}
      <span className="flex items-center justify-end text-[13px] font-medium text-ink tabular-nums">{row.total}</span>
    </>
  );
}

/** Ranked list with a share bar under each row; optional urgency split for each bar. */
function RankedList({ rows, split }: { rows: CountRow[]; split?: (name: string) => Record<Urgency, number> }) {
  const total = rows.reduce((a, r) => a + r.count, 0);
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ol className="divide-y divide-line-soft">
      {rows.map((r, i) => {
        const parts = split?.(r.name);
        return (
          <li key={r.name} className="py-2.5">
            <div className="flex items-baseline gap-3 text-[13px]">
              <span className="w-4 shrink-0 text-right text-[12px] text-faint tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-ink">{r.name}</span>
              {parts && parts.Emergency > 0 && <span className="text-[12px] text-emergency-ink">{parts.Emergency} emergency</span>}
              <span className="w-8 text-right font-medium text-ink tabular-nums">{r.count}</span>
              <span className="w-10 text-right text-muted tabular-nums">{formatPercent(total ? r.count / total : null)}</span>
            </div>
            <div className="mt-1.5 ml-7" aria-hidden>
            <div className="flex h-[5px] gap-[2px] overflow-hidden" style={{ width: `${(r.count / max) * 100}%` }}>
              {parts ? (
                URGENCIES.map((u) =>
                  parts[u] > 0 ? <span key={u} className={cn("h-full rounded-full", URGENCY_DOT[u])} style={{ flexGrow: parts[u] }} /> : null,
                )
              ) : (
                <span className="h-full flex-1 rounded-full bg-ink-2/70" />
              )}
            </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function dateRangeLabel(requests: MaintenanceRequest[]): string {
  if (requests.length === 0) return "No requests in this range";
  const times = requests.map((r) => Date.parse(r.submittedAt)).filter((t) => !Number.isNaN(t));
  const fmt = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${pluralize(requests.length, "request")} received ${fmt(Math.min(...times))} to ${fmt(Math.max(...times))}`;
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
  const grid = useMemo(() => weeklyByProperty(filtered, property === "all" ? PROPERTIES : PROPERTIES.filter((p) => p.id === property)), [filtered, property]);
  const weekly = grid.weeks.map((w) => ({ ...w, total: w.Emergency + w.Urgent + w.Routine }));
  const latestWeek = weekly[weekly.length - 1]?.week;
  const byTrade = countByTrade(filtered);
  const byProperty = grid.rows
    .map((r) => ({ name: r.name, count: r.total }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);
  const propertySplit = (name: string) => {
    const row = grid.rows.find((r) => r.name === name);
    const out: Record<Urgency, number> = { Emergency: 0, Urgent: 0, Routine: 0 };
    row?.cells.forEach((c) => URGENCIES.forEach((u) => (out[u] += c[u])));
    return out;
  };
  const backlog = backlogByStatus(filtered);
  const resolvedHours = resolutionDurations(filtered);
  const filtersActive = property !== "all" || from || to;
  const emergencies = filtered.filter((r) => r.classification.urgency === "Emergency").length;
  const backlogTone: Record<string, string> = {
    "Awaiting Review": "bg-faint/60",
    Approved: "bg-accent/35",
    Assigned: "bg-accent/65",
    "In Progress": "bg-accent",
  };

  const pill = "flex h-9 items-center gap-2 rounded-full border border-line bg-surface pr-1.5 pl-3.5 text-[13px] shadow-card";

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <PageHeader
        title="Analytics"
        subtitle={dateRangeLabel(filtered)}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select label="Property" hideLabel value={property} onChange={(e) => setParam("property", e.target.value, "all")} className="w-full sm:w-52">
              <option value="all">All properties</option>
              {PROPERTIES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <label className={pill}>
              <span className="text-muted">From</span>
              <input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => setParam("from", e.target.value, "")}
                className="h-7 rounded-full bg-transparent px-1 text-ink tabular-nums"
              />
            </label>
            <label className={pill}>
              <span className="text-muted">To</span>
              <input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => setParam("to", e.target.value, "")}
                className="h-7 rounded-full bg-transparent px-1 text-ink tabular-nums"
              />
            </label>
            {filtersActive && (
              <Button variant="ghost" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                <X className="size-3.5" strokeWidth={2} aria-hidden />
                Clear filters
              </Button>
            )}
          </div>
        }
      />
      {rangeInvalid && (
        <p role="alert" className="mb-4 rounded-xl border border-emergency-line bg-emergency-soft px-3.5 py-2.5 text-[13px] text-emergency-ink">
          The start date is after the end date. Adjust the range to see results.
        </p>
      )}

      <dl className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="analytics-kpis">
        <Tile
          label="Total requests"
          value={String(kpis.total)}
          testId="analytics-total-requests"
          strip={
            <div className="flex h-5 items-end gap-[3px]" aria-hidden>
              {weekly.map((w) => (
                <span
                  key={w.week}
                  className={cn("flex-1 rounded-[3px]", w.week === latestWeek ? "bg-ink-2" : "bg-line-strong")}
                  style={{ height: `${Math.max(12, (w.total / Math.max(1, ...weekly.map((x) => x.total))) * 100)}%` }}
                />
              ))}
            </div>
          }
          note={weekly.length ? `${pluralize(weekly.length, "week")}, ${(kpis.total / weekly.length).toFixed(1)} a week on average` : "No weeks in range"}
        />
        <Tile
          label="Emergency rate"
          value={formatPercent(kpis.emergencyRate)}
          testId="analytics-emergency-rate"
          strip={<ShareTicks share={kpis.emergencyRate} label={`${emergencies} of ${kpis.total} requests classified Emergency`} />}
          note={`${emergencies} of ${kpis.total} classified Emergency`}
        />
        <Tile
          label="Average resolution time"
          value={formatHours(kpis.averageResolutionHours)}
          testId="analytics-average-resolution-time"
          strip={<ResolutionStrip hours={resolvedHours} average={kpis.averageResolutionHours} />}
          note={kpis.resolutionSampleSize ? `${pluralize(kpis.resolutionSampleSize, "resolved request")}, duplicates excluded` : "No resolved requests"}
        />
        <Tile
          label="Outstanding"
          value={String(kpis.outstanding)}
          testId="analytics-outstanding"
          strip={
            <div className="flex h-5 gap-[3px]" role="img" aria-label={backlog.map((b) => `${b.name} ${b.count}`).join(", ")}>
              {kpis.outstanding === 0 ? (
                <span className="flex-1 rounded-[3px] border border-dashed border-line-strong" />
              ) : (
                backlog.map((b) => (b.count > 0 ? <span key={b.name} className={cn("rounded-[3px]", backlogTone[b.name])} style={{ flexGrow: b.count }} /> : null))
              )}
            </div>
          }
          note={backlog
            .filter((b) => b.count > 0)
            .map((b) => `${b.count} ${b.name.toLowerCase()}`)
            .join(", ") || "Nothing outstanding"}
        />
      </dl>

      {filtered.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<BarChart3 className="size-8" />}
            title="No requests in this range"
            action={<Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>Clear filters</Button>}
          >
            Widen the date range or choose a different property.
          </EmptyState>
        </Panel>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <ChartPanel
            className="xl:col-span-6"
            title="Requests over time"
            description="Received per week, weeks start Monday"
            legend={<UrgencyLegend />}
            table={
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr>
                    <th className={th}>Week of</th>
                    {URGENCIES.map((u) => (
                      <th key={u} className={cn(th, "text-right")}>
                        {u}
                      </th>
                    ))}
                    <th className={cn(th, "text-right")}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {weekly.map((w) => (
                    <tr key={w.week}>
                      <td className={td}>{w.label}</td>
                      {URGENCIES.map((u) => (
                        <td key={u} className={cn(td, "text-right")}>
                          {w[u]}
                        </td>
                      ))}
                      <td className={cn(td, "text-right font-medium")}>{w.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          >
            <div className="h-[260px] touch-pan-y" aria-hidden>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekly} margin={{ top: 8, right: 0, bottom: 0, left: -20 }} barCategoryGap="34%">
                  <CartesianGrid vertical={false} stroke="var(--color-line-soft)" />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} dy={6} />
                  <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} />
                  <Tooltip
                    content={(props) => <WeekTooltip {...(props as TooltipContentProps<number, string>)} />}
                    cursor={{ fill: "var(--color-line-soft)", radius: 8 } as object}
                  />
                  {/* Stack from the bottom: routine, urgent, emergency on top. The latest week is drawn solid. */}
                  {[...URGENCIES].reverse().map((u, i) => (
                    <Bar
                      key={u}
                      dataKey={u}
                      stackId="u"
                      isAnimationActive={false}
                      maxBarSize={40}
                      stroke="var(--color-surface)"
                      strokeWidth={2}
                      radius={i === URGENCIES.length - 1 ? [6, 6, 0, 0] : 0}
                    >
                      {weekly.map((w) => (
                        <Cell key={w.week} fill={URGENCY_FILL[u]} fillOpacity={w.week === latestWeek ? 1 : 0.55} />
                      ))}
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </ChartPanel>

          <ChartPanel
            className="xl:col-span-6"
            title="Load by building"
            description="Requests per building per week; a red dot marks a week with an emergency"
            table={
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr>
                    <th className={th}>Building</th>
                    {grid.weeks.map((w) => (
                      <th key={w.week} className={cn(th, "text-right")}>
                        {w.label}
                      </th>
                    ))}
                    <th className={cn(th, "text-right")}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {grid.rows.map((r) => (
                    <tr key={r.id}>
                      <td className={cn(td, "pr-3 whitespace-nowrap")}>{r.name}</td>
                      {r.cells.map((c) => (
                        <td key={c.week} className={cn(td, "text-right")}>
                          {c.Emergency + c.Urgent + c.Routine}
                        </td>
                      ))}
                      <td className={cn(td, "text-right font-medium")}>{r.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
          >
            <LoadGrid data={grid} />
          </ChartPanel>

          <ChartPanel className="xl:col-span-6" title="By trade" description="Primary trade of each request" table={<CountTable rows={byTrade} label="Trade" />}>
            <RankedList rows={byTrade} />
          </ChartPanel>

          <ChartPanel
            className="xl:col-span-6"
            title="By building"
            description="Where requests came from, split by urgency"
            legend={<UrgencyLegend />}
            table={<CountTable rows={byProperty} label="Property" />}
          >
            <RankedList rows={byProperty} split={propertySplit} />
          </ChartPanel>
        </div>
      )}
    </div>
  );
}
