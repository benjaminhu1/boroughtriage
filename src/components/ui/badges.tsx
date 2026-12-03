import { AlertTriangle, CircleDot, Flag } from "lucide-react";
import { SOURCE_LABELS, type ClassificationSource, type Urgency, type WorkStatus } from "../../types";
import { cn } from "./primitives";

export const URGENCY_STYLES: Record<Urgency, { text: string; bg: string; bar: string; dot: string }> = {
  Emergency: { text: "text-emergency", bg: "bg-emergency-soft", bar: "bg-emergency", dot: "bg-emergency" },
  Urgent: { text: "text-urgent", bg: "bg-urgent-soft", bar: "bg-urgent", dot: "bg-urgent" },
  Routine: { text: "text-routine", bg: "bg-routine-soft", bar: "bg-[#a9b6c4]", dot: "bg-routine" },
};

export function UrgencyBadge({ urgency, className }: { urgency: Urgency; className?: string }) {
  const s = URGENCY_STYLES[urgency];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium", s.text, s.bg, className)}>
      {urgency === "Emergency" ? <AlertTriangle className="size-3" aria-hidden /> : <span className={cn("size-1.5 rounded-full", s.dot)} aria-hidden />}
      {urgency}
    </span>
  );
}

const STATUS_STYLES: Record<WorkStatus, string> = {
  "Awaiting Review": "text-[#4a5a6c] bg-[#eceff3]",
  Approved: "text-accent bg-accent-soft",
  Assigned: "text-[#2d5f7c] bg-[#e7f1f7]",
  "In Progress": "text-urgent bg-urgent-soft",
  Resolved: "text-resolved bg-resolved-soft",
};

export function StatusBadge({ status, className }: { status: WorkStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", STATUS_STYLES[status], className)}>
      <CircleDot className="size-3" aria-hidden />
      {status}
    </span>
  );
}

export function FlagBadge({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "warning" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs whitespace-nowrap",
        tone === "warning" ? "border-[#ead7bf] bg-urgent-soft text-urgent" : "border-line bg-canvas text-muted",
      )}
    >
      <Flag className="size-3" aria-hidden />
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
        "inline-flex items-center rounded border px-1.5 py-0.5 text-xs",
        isClaude && "border-[#c9d6e3] bg-accent-soft text-accent",
        isFallback && "border-[#ead7bf] bg-urgent-soft text-urgent",
        !isClaude && !isFallback && "border-line bg-canvas text-muted",
      )}
    >
      {SOURCE_LABELS[source]}
      {model && isClaude ? ` (${model})` : ""}
    </span>
  );
}
