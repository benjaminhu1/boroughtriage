import { HelpCircle, Copy } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { propertyName } from "../../data/properties";
import { formatDate } from "../../lib/formatters";
import type { MaintenanceRequest } from "../../types";
import { StatusBadge, UrgencyBadge } from "../ui/badges";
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
                "group relative flex w-full gap-3 py-3 pr-4 pl-4 text-left transition-colors",
                selected ? "bg-accent-soft" : "hover:bg-mist/60",
              )}
            >
              {/* Only emergencies get an edge: the one loud cue in an otherwise calm list. */}
              {u === "Emergency" && <span className="absolute inset-y-0 left-0 w-[3px] bg-emergency" aria-hidden />}
              <UrgencyBadge urgency={u} iconOnly className="mt-[3px]" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={cn("min-w-0 truncate text-[13.5px] text-ink", selected ? "font-semibold" : "font-medium")}>{r.title}</span>
                  <span className="shrink-0 text-xs text-muted tabular-nums">{formatDate(r.submittedAt)}</span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted">
                  <span className="min-w-0 truncate">
                    <span className="tabular-nums">{r.id}</span>
                    <span aria-hidden className="mx-1.5 text-faint">/</span>
                    {propertyName(r.propertyId)} {r.unit}
                    <span aria-hidden className="mx-1.5 text-faint">/</span>
                    {r.classification.trade}
                  </span>
                  <span className="ml-auto flex shrink-0 items-center gap-2">
                    {r.needsClarification && r.status !== "Resolved" && (
                      <span className="inline-flex text-urgent" title="Needs clarification">
                        <HelpCircle className="size-3.5" strokeWidth={1.75} aria-hidden />
                        <span className="sr-only">Needs clarification</span>
                      </span>
                    )}
                    {r.duplicateReview && (
                      <span className="inline-flex text-urgent" title="Potential duplicate">
                        <Copy className="size-3.5" strokeWidth={1.75} aria-hidden />
                        <span className="sr-only">Potential duplicate</span>
                      </span>
                    )}
                    <StatusBadge status={r.status} iconOnly />
                  </span>
                </div>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
