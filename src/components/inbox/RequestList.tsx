import { HelpCircle, Copy } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { propertyName } from "../../data/properties";
import { formatDate } from "../../lib/formatters";
import type { MaintenanceRequest } from "../../types";
import { StatusBadge, URGENCY_STYLES, UrgencyBadge } from "../ui/badges";
import { cn } from "../ui/primitives";

export function RequestList({
  requests,
  selectedId,
  onSelect,
}: {
  requests: MaintenanceRequest[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  // Arrow keys (or j/k) move between requests, like an issue tracker inbox.
  function onKeyDown(e: KeyboardEvent<HTMLUListElement>) {
    const keys = ["ArrowDown", "ArrowUp", "j", "k"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const index = requests.findIndex((r) => r.id === selectedId);
    const delta = e.key === "ArrowDown" || e.key === "j" ? 1 : -1;
    const next = requests[Math.min(requests.length - 1, Math.max(0, index + delta))];
    if (next) {
      onSelect(next.id);
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>(`[data-request-id="${next.id}"]`)?.focus());
    }
  }

  return (
    <ul ref={listRef} onKeyDown={onKeyDown} aria-label="Maintenance requests" className="divide-y divide-line-soft">
      {requests.map((r) => {
        const selected = r.id === selectedId;
        const u = r.classification.urgency;
        return (
          <li key={r.id}>
            <button
              type="button"
              data-request-id={r.id}
              data-testid="request-item"
              data-urgency={u}
              onClick={() => onSelect(r.id)}
              aria-current={selected ? "true" : undefined}
              className={cn(
                "group relative block w-full py-2.5 pr-3 pl-4 text-left transition-colors",
                selected ? "bg-accent-soft" : "hover:bg-canvas",
              )}
            >
              {/* Urgency edge: the one persistent color cue in the list. */}
              <span className={cn("absolute inset-y-2 left-0 w-[3px] rounded-r", URGENCY_STYLES[u].bar, u === "Routine" && !selected && "opacity-60")} aria-hidden />
              <div className="flex items-start justify-between gap-2">
                <span className={cn("min-w-0 truncate text-[13.5px]", selected ? "font-semibold" : "font-medium")}>{r.title}</span>
                <span className="shrink-0 text-xs text-muted">{formatDate(r.submittedAt)}</span>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
                <span className="tabular-nums">{r.id}</span>
                <span aria-hidden className="text-[#c3ccd6]">/</span>
                <span className="truncate">
                  {propertyName(r.propertyId)} {r.unit}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <UrgencyBadge urgency={u} />
                <span className="rounded border border-line px-1.5 py-0.5 text-xs text-muted">{r.classification.trade}</span>
                <StatusBadge status={r.status} />
                {r.needsClarification && r.status !== "Resolved" && (
                  <span className="inline-flex items-center gap-0.5 text-xs text-urgent" title="Needs clarification">
                    <HelpCircle className="size-3.5" aria-hidden />
                    <span className="sr-only">Needs clarification</span>
                  </span>
                )}
                {r.duplicateReview && (
                  <span className="inline-flex items-center gap-0.5 text-xs text-urgent" title="Potential duplicate">
                    <Copy className="size-3.5" aria-hidden />
                    <span className="sr-only">Potential duplicate</span>
                  </span>
                )}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
