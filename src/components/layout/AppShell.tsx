import { BarChart3, ChevronRight, ClipboardList, FlaskConical, Inbox as InboxIcon, Menu, PlusSquare, RotateCcw, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useWorkspace } from "../../state/WorkspaceContext";
import { Button, cn, Dialog } from "../ui/primitives";

const NAV = [
  { to: "/inbox", label: "Request inbox", short: "Inbox", icon: InboxIcon },
  { to: "/new", label: "New request", short: "New request", icon: PlusSquare },
  { to: "/work-orders", label: "Work orders", short: "Work orders", icon: ClipboardList },
  { to: "/analytics", label: "Analytics", short: "Analytics", icon: BarChart3 },
  { to: "/lab", label: "Classification Lab", short: "Classification Lab", icon: FlaskConical },
];

export function Logo({ className }: { className?: string }) {
  // A building outline whose doorway doubles as a sorting tray, with a priority dot.
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="7" fill="#284966" />
      <path d="M9 24V11l7-4 7 4v13" fill="none" stroke="#DCE6F0" strokeWidth="2" strokeLinejoin="round" />
      <path d="M13 24v-5h6v5" fill="none" stroke="#DCE6F0" strokeWidth="2" />
      <circle cx="16" cy="13.5" r="1.8" fill="#E0A458" />
    </svg>
  );
}

function Breadcrumbs() {
  const { pathname } = useLocation();
  const parts = pathname.split("/").filter(Boolean);
  const section = NAV.find((n) => n.to === `/${parts[0]}`);
  const crumbs: { label: string; to?: string }[] = [{ label: "BoroughTriage", to: "/inbox" }];
  if (section) crumbs.push({ label: section.short, to: parts.length > 1 ? section.to : undefined });
  if (parts[1]) crumbs.push({ label: parts[1] });
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex items-center gap-1 text-[13px] text-muted">
        {crumbs.map((c, i) => (
          <li key={i} className={cn("flex min-w-0 items-center gap-1", i === 0 && crumbs.length > 1 && "hidden sm:flex", i === 1 && "[&>svg]:hidden sm:[&>svg]:block")}>
            {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-[#a9b4c0]" aria-hidden />}
            {c.to && i < crumbs.length - 1 ? (
              <Link to={c.to} className="truncate hover:text-ink">
                {c.label}
              </Link>
            ) : (
              <span className={cn("truncate", i === crumbs.length - 1 && "font-medium text-ink")} aria-current={i === crumbs.length - 1 ? "page" : undefined}>
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  const { requests } = useWorkspace();
  const awaiting = requests.filter((r) => r.reviewStatus === "Pending" && r.status !== "Resolved").length;
  return (
    <ul className="space-y-0.5">
      {NAV.map(({ to, label, icon: Icon }) => (
        <li key={to}>
          <NavLink
            to={to}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
                isActive ? "bg-sidebar-active font-medium text-white" : "text-sidebar-text hover:bg-sidebar-hover hover:text-white",
              )
            }
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="flex-1">{label}</span>
            {to === "/inbox" && awaiting > 0 && (
              <span className="rounded bg-[#33475d] px-1.5 text-[11px] leading-5 text-white tabular-nums" aria-label={`${awaiting} awaiting review`}>
                {awaiting}
              </span>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

function SidebarFooter({ onReset }: { onReset: () => void }) {
  return (
    <div className="border-t border-[#26384b] px-3 py-3">
      <div className="mb-2 rounded-md border border-[#33475d] px-2.5 py-2 text-xs leading-relaxed text-sidebar-text">
        <span className="font-medium text-white">Demo workspace.</span> All requests and residents are synthetic. Not for emergency use.
      </div>
      <button
        type="button"
        onClick={onReset}
        className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-[13px] text-sidebar-text hover:bg-sidebar-hover hover:text-white"
      >
        <RotateCcw className="size-3.5" aria-hidden />
        Reset demo data
      </button>
    </div>
  );
}

function Toaster() {
  const { toasts, dismissToast } = useWorkspace();
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(380px,calc(100%-2rem))] flex-col gap-2" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            "pointer-events-auto flex items-start gap-3 rounded-md border bg-surface px-3 py-2.5 text-[13px] shadow-[0_6px_20px_rgb(24_37_50/0.12)]",
            t.tone === "error" ? "border-[#e8c5c5]" : "border-line",
          )}
        >
          <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", t.tone === "error" ? "bg-emergency" : t.tone === "info" ? "bg-accent" : "bg-resolved")} />
          <span className="flex-1">{t.message}</span>
          <button type="button" onClick={() => dismissToast(t.id)} className="text-muted hover:text-ink" aria-label="Dismiss notification">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { resetDemo, storageNotice, dismissStorageNotice, liveStatus } = useWorkspace();
  const [confirmReset, setConfirmReset] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>

      {/* Desktop sidebar */}
      {/* The wrapper paints the sidebar color for the full page height; the inner panel stays in view. */}
      <div className="hidden w-[220px] shrink-0 bg-sidebar lg:block">
      <aside className="sticky top-0 flex h-screen flex-col" aria-label="Primary">
        <div className="px-4 pt-4 pb-5">
          <div className="flex items-center gap-2.5">
            <Logo className="size-7" />
            <span className="text-[14px] font-semibold tracking-[-0.01em] text-white">BoroughTriage</span>
          </div>
          <p className="mt-2 text-[11.5px] leading-snug text-sidebar-text">Every request, the right priority.</p>
        </div>
        <nav className="flex-1 px-2.5" aria-label="Main navigation">
          <NavItems />
        </nav>
        <SidebarFooter onReset={() => setConfirmReset(true)} />
      </aside>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-[rgb(24_37_50/0.45)]" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[260px] flex-col bg-sidebar" aria-label="Mobile navigation">
            <div className="flex items-center justify-between px-4 pt-4 pb-5">
              <div className="flex items-center gap-2.5">
                <Logo className="size-7" />
                <span className="text-[14px] font-semibold text-white">BoroughTriage</span>
              </div>
              <button type="button" onClick={() => setMobileOpen(false)} className="rounded p-1 text-sidebar-text hover:text-white" aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            <nav className="flex-1 px-2.5">
              <NavItems onNavigate={() => setMobileOpen(false)} />
            </nav>
            <SidebarFooter
              onReset={() => {
                setMobileOpen(false);
                setConfirmReset(true);
              }}
            />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-12 items-center gap-3 border-b border-line bg-surface px-4 lg:px-6">
          <button type="button" className="-ml-1 rounded p-1.5 text-ink hover:bg-line-soft lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <Logo className="size-6 lg:hidden" />
          <div className="min-w-0 flex-1">
            <Breadcrumbs />
          </div>
          <span className="hidden items-center gap-1.5 rounded border border-line px-2 py-0.5 text-xs text-muted sm:inline-flex" title={liveStatus?.message}>
            <span className={cn("size-1.5 rounded-full", liveStatus?.liveEnabled ? "bg-resolved" : "bg-[#a9b4c0]")} aria-hidden />
            {liveStatus?.liveEnabled ? "Live Claude available" : "Rule-based mode"}
          </span>
          <span className="rounded bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent" data-testid="demo-indicator" title="All requests, residents and properties are synthetic">
            Demo data
          </span>
        </header>

        {storageNotice && (
          <div className="flex items-center justify-between gap-3 border-b border-[#ead7bf] bg-urgent-soft px-4 py-2 text-[13px] text-urgent lg:px-6">
            <span>{storageNotice}</span>
            <button type="button" onClick={dismissStorageNotice} className="underline underline-offset-2">
              Dismiss
            </button>
          </div>
        )}

        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset demo data?"
        description="This replaces every request, work order and activity entry in this browser with the original synthetic dataset."
        footer={
          <>
            <Button onClick={() => setConfirmReset(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                resetDemo();
                setConfirmReset(false);
              }}
            >
              Reset demo data
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">Changes you made in this browser will be lost. Nothing outside this browser is affected.</p>
      </Dialog>

      <Toaster />
    </div>
  );
}
