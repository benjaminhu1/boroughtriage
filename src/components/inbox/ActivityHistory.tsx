import { formatDateTime } from "../../lib/formatters";
import type { ActivityEntry } from "../../types";
import { cn } from "../ui/primitives";

const ACTOR_DOT: Record<ActivityEntry["actor"], string> = {
  Resident: "bg-[#a9b4c0]",
  System: "bg-accent",
  Reviewer: "bg-resolved",
};

/** Newest first. Every significant change in the workflow writes one of these. */
export function ActivityHistory({ entries }: { entries: ActivityEntry[] }) {
  const ordered = [...entries].reverse();
  return (
    <ol className="relative space-y-3 before:absolute before:top-1.5 before:bottom-1.5 before:left-[3px] before:w-px before:bg-line" aria-label="Activity history">
      {ordered.map((e) => (
        <li key={e.id} className="relative pl-5">
          <span className={cn("absolute top-1.5 left-0 size-[7px] rounded-full ring-2 ring-surface", ACTOR_DOT[e.actor])} aria-hidden />
          <div className="text-[13px]">
            <span className="font-medium">{e.action}</span>
            {e.from !== undefined && e.to !== undefined && (
              <span className="text-muted">
                {" "}
                from <span className="text-ink">{e.from}</span> to <span className="text-ink">{e.to}</span>
              </span>
            )}
          </div>
          {e.note && <p className="mt-0.5 text-[13px] text-muted">{e.note}</p>}
          <p className="mt-0.5 text-xs text-[#8d99a6]">
            {e.actor} <span aria-hidden>·</span> <time dateTime={e.at}>{formatDateTime(e.at)}</time>
          </p>
        </li>
      ))}
    </ol>
  );
}
