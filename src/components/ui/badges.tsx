/**
 * Priority and status indicators shared by every view.
 *
 * Priority is encoded by SHAPE first (an alert square for Emergency, full
 * signal bars for Urgent, one bar for Routine) and color second, so it
 * survives color-vision deficiency and grayscale printing. Status uses a
 * progress circle that fills as work advances. Only Emergency gets a filled
 * background; everything else stays quiet so emergencies stand out.
 */
import { Flag } from "lucide-react";
import { SOURCE_LABELS, type ClassificationSource, type Urgency, type WorkStatus } from "../../types";
import { cn } from "./primitives";

export const URGENCY_STYLES: Record<Urgency, { text: string; bg: string; bar: string; dot: string }> = {
  Emergency: { text: "text-emergency", bg: "bg-emergency-soft", bar: "bg-emergency", dot: "bg-emergency" },
  Urgent: { text: "text-urgent", bg: "bg-urgent-soft", bar: "bg-urgent", dot: "bg-urgent" },
  Routine: { text: "text-routine", bg: "bg-routine-soft", bar: "bg-line-strong", dot: "bg-routine" },
};

const URGENCY_COLOR: Record<Urgency, string> = { Emergency: "var(--color-emergency)", Urgent: "var(--color-urgent)", Routine: "var(--color-routine)" };

export function PriorityIcon({ urgency, className }: { urgency: Urgency; className?: string }) {
  const color = URGENCY_COLOR[urgency];
  if (urgency === "Emergency") {
    return (
      <svg viewBox="0 0 16 16" className={cn("size-3.5 shrink-0", className)} aria-hidden focusable="false">
        <rect x="1" y="1" width="14" height="14" rx="3.5" fill={color} />
        <rect x="7" y="3.6" width="2" height="6" rx="1" fill="var(--color-surface)" />
        <circle cx="8" cy="12" r="1.15" fill="var(--color-surface)" />
      </svg>
    );
  }
  const filled = urgency === "Urgent" ? 3 : 1;
  return (
    <svg viewBox="0 0 16 16" className={cn("size-3.5 shrink-0", className)} aria-hidden focusable="false">
      {[0, 1, 2].map((i) => (
        <rect key={i} x={1.5 + i * 5} y={10 - i * 4} width="3" height={5 + i * 4} rx="1" fill={i < filled ? color : "var(--color-line-strong)"} />
      ))}
    </svg>
  );
}

export function UrgencyBadge({ urgency, className, iconOnly }: { urgency: Urgency; className?: string; iconOnly?: boolean }) {
  if (iconOnly) {
    return (
      <span className={cn("inline-flex", className)} title={`${urgency} priority`}>
        <PriorityIcon urgency={urgency} />
        <span className="sr-only">{urgency}</span>
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap",
        urgency === "Emergency" && "rounded-full bg-emergency-soft py-0.5 pr-2 pl-1.5 text-emergency-ink",
        urgency === "Urgent" && "text-urgent",
        urgency === "Routine" && "text-routine",
        className,
      )}
    >
      <PriorityIcon urgency={urgency} />
      {urgency}
    </span>
  );
}

const PIE: Partial<Record<WorkStatus, string>> = {
  Assigned: "M7 7 L7 4 A3 3 0 0 1 10 7 Z",
  "In Progress": "M7 7 L7 4 A3 3 0 0 1 7 10 Z",
};

export function StatusIcon({ status, className }: { status: WorkStatus; className?: string }) {
  if (status === "Resolved") {
    return (
      <svg viewBox="0 0 14 14" className={cn("size-3.5 shrink-0", className)} aria-hidden focusable="false">
        <circle cx="7" cy="7" r="6.25" fill="var(--color-resolved)" />
        <path d="M4.3 7.2 6.2 9 9.8 5.2" fill="none" stroke="var(--color-surface)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  const awaiting = status === "Awaiting Review";
  return (
    <svg viewBox="0 0 14 14" className={cn("size-3.5 shrink-0", className)} aria-hidden focusable="false">
      <circle
        cx="7"
        cy="7"
        r="5.6"
        fill="none"
        stroke={awaiting ? "var(--color-faint)" : "var(--color-accent)"}
        strokeWidth="1.5"
        strokeDasharray={awaiting ? "2.2 1.9" : undefined}
      />
      {PIE[status] && <path d={PIE[status]} fill="var(--color-accent)" />}
    </svg>
  );
}

export function StatusBadge({ status, className, iconOnly }: { status: WorkStatus; className?: string; iconOnly?: boolean }) {
  if (iconOnly) {
    return (
      <span className={cn("inline-flex", className)} title={status}>
        <StatusIcon status={status} />
        <span className="sr-only">{status}</span>
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs whitespace-nowrap", status === "Awaiting Review" ? "text-muted" : "text-ink", className)}>
      <StatusIcon status={status} />
      {status}
    </span>
  );
}

export function FlagBadge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "warning" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs whitespace-nowrap",
        tone === "warning" ? "bg-urgent-soft text-urgent" : "bg-line-soft text-muted",
      )}
    >
      <Flag className="size-3" strokeWidth={1.75} aria-hidden />
      {children}
    </span>
  );
}

export function SourceLabel({ source, model }: { source: ClassificationSource; model?: string }) {
  const isClaude = source === "claude-live" || source === "claude-saved";
  const isFallback = source === "rule-based-fallback";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs whitespace-nowrap",
        isClaude && "border-accent/25 bg-accent-soft text-accent",
        isFallback && "border-urgent-line bg-urgent-soft text-urgent",
        !isClaude && !isFallback && "border-line bg-mist text-ink-2",
      )}
    >
      {SOURCE_LABELS[source]}
      {model && isClaude ? ` (${model})` : ""}
    </span>
  );
}
