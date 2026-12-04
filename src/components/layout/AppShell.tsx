import { BarChart3, ClipboardList, FlaskConical, Inbox as InboxIcon, Menu, Monitor, Moon, PenSquare, RotateCcw, Sun, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import type { ThemePreference } from "../../lib/storage";
import { useTheme } from "../../state/theme";
import { useWorkspace } from "../../state/WorkspaceContext";
import { Button, cn, Dialog, Tip } from "../ui/primitives";

// Two groups: the daily queue, then the views for looking back and checking the classifier.
const NAV = [
  [
    { to: "/inbox", label: "Request inbox", icon: InboxIcon },
    { to: "/new", label: "New request", icon: PenSquare },
    { to: "/work-orders", label: "Work orders", icon: ClipboardList },
  ],
  [
    { to: "/analytics", label: "Analytics", icon: BarChart3 },
    { to: "/lab", label: "Classification Lab", icon: FlaskConical },
  ],
];

export function Logo({ className }: { className?: string }) {
  // A building outline whose doorway doubles as a sorting tray, with a priority dot.
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" className="fill-ink" />
      <path d="M9 24V11l7-4 7 4v13" fill="none" className="stroke-surface" strokeWidth="2" strokeLinejoin="round" />
      <path d="M13 24v-5h6v5" fill="none" className="stroke-surface" strokeWidth="2" />
      <circle cx="16" cy="13.5" r="1.9" className="fill-urgent" />
    </svg>
  );
}

function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <Logo className="size-7" />
      <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">BoroughTriage</span>
    </span>
  );
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  const { requests } = useWorkspace();
  const awaiting = requests.filter((r) => r.reviewStatus === "Pending" && r.status !== "Resolved").length;
  return (
    <div className="space-y-4">
      {NAV.map((group, g) => (
        <ul key={g} className={cn("space-y-0.5", g > 0 && "border-t border-line-soft pt-4")}>
          {group.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    "flex h-9 items-center gap-2.5 rounded-[10px] px-2.5 text-[13.5px] transition-colors",
                    isActive ? "bg-surface font-medium text-ink shadow-card ring-1 ring-line" : "text-ink-2 hover:bg-mist hover:text-ink",
                  )
                }
              >
                <Icon className="size-[17px] shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
                <span className="flex-1">{label}</span>
                {to === "/inbox" && awaiting > 0 && (
                  <span
                    className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-soft px-1.5 text-[11.5px] font-medium text-accent tabular-nums"
                    aria-label={`${awaiting} awaiting review`}
                  >
                    {awaiting}
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

const THEMES: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Match system", icon: Monitor },
];

/** Light, dark or follow the operating system; the choice is saved in this browser. */
function ThemeToggle({ theme, onChange }: { theme: ThemePreference; onChange: (t: ThemePreference) => void }) {
  const labelId = useId(); // the sidebar and the phone drawer each render one
  return (
    <div className="flex items-center justify-between gap-2 px-2.5">
      <span className="text-[13px] text-ink-2" id={labelId}>
        Theme
      </span>
      <div role="group" aria-labelledby={labelId} className="inline-flex rounded-full bg-mist p-[3px]">
        {THEMES.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            aria-pressed={theme === value}
            aria-label={label}
            title={label}
            onClick={() => onChange(value)}
            className={cn(
              "inline-flex size-7 items-center justify-center rounded-full transition-colors",
              theme === value ? "bg-surface text-ink shadow-card ring-1 ring-line" : "text-muted hover:text-ink",
            )}
          >
            <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Which classifier this deployment can use, the theme, and the reset action. */
function WorkspaceFooter({ onReset, theme, onThemeChange }: { onReset: () => void; theme: ThemePreference; onThemeChange: (t: ThemePreference) => void }) {
  const { liveStatus } = useWorkspace();
  const live = liveStatus?.liveEnabled;
  return (
    <div className="space-y-1 border-t border-line-soft px-3 py-3">
      <ThemeToggle theme={theme} onChange={onThemeChange} />
      <Tip
        content={
          live
            ? "This server can send a request to Claude when you choose Live Claude. Rule-based stays available."
            : "Requests are classified in your browser by the rule-based engine. Live Claude is turned off on this server."
        }
        align="start"
      >
        <span className="flex h-8 items-center gap-2 rounded-[10px] px-2.5 text-[13px] text-ink-2">
          <span className={cn("size-2 rounded-full", live ? "bg-resolved" : "bg-faint")} aria-hidden />
          {live ? "Live Claude available" : "Rule-based mode"}
        </span>
      </Tip>
      <button
        type="button"
        onClick={onReset}
        className="flex h-8 w-full items-center gap-2 rounded-[10px] px-2.5 text-[13px] text-muted hover:bg-mist hover:text-ink"
      >
        <RotateCcw className="size-3.5" strokeWidth={1.75} aria-hidden />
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
        <div key={t.id} className="pointer-events-auto flex items-start gap-3 rounded-xl bg-tip px-3.5 py-2.5 text-[13px] text-white shadow-pop">
          <span
            className={cn("mt-1.5 size-2 shrink-0 rounded-full", t.tone === "error" ? "bg-emergency" : t.tone === "info" ? "bg-accent" : "bg-resolved")}
            aria-hidden
          />
          <span className="flex-1 leading-snug">{t.message}</span>
          <button type="button" onClick={() => dismissToast(t.id)} className="text-white/60 hover:text-white" aria-label="Dismiss notification">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { resetDemo, storageNotice, dismissStorageNotice } = useWorkspace();
  const [confirmReset, setConfirmReset] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useTheme();
  const location = useLocation();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>

      {/* Desktop sidebar: the wrapper paints the full page height; the inner panel stays in view. */}
      <div className="hidden w-[236px] shrink-0 border-r border-line bg-side lg:block">
        <aside className="sticky top-0 flex h-screen flex-col" aria-label="Primary">
          <div className="px-5 pt-5 pb-6">
            <Wordmark />
          </div>
          <nav className="flex-1 px-3" aria-label="Main navigation">
            <NavItems />
          </nav>
          <WorkspaceFooter onReset={() => setConfirmReset(true)} theme={theme} onThemeChange={setTheme} />
        </aside>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-[rgb(14_16_20/0.45)]" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[272px] flex-col bg-side shadow-pop" aria-label="Mobile navigation">
            <div className="flex items-center justify-between px-5 pt-4 pb-5">
              <Wordmark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="inline-flex size-9 items-center justify-center rounded-full text-muted hover:bg-mist hover:text-ink"
                aria-label="Close menu"
              >
                <X className="size-5" strokeWidth={1.75} />
              </button>
            </div>
            <nav className="flex-1 px-3">
              <NavItems onNavigate={() => setMobileOpen(false)} />
            </nav>
            <WorkspaceFooter
              theme={theme}
              onThemeChange={setTheme}
              onReset={() => {
                setMobileOpen(false);
                setConfirmReset(true);
              }}
            />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone and tablet top bar; on desktop the sidebar carries the name. */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur sm:px-6 lg:hidden">
          <Wordmark />
          <button
            type="button"
            className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-[13px] font-medium text-ink shadow-card"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="size-4" strokeWidth={1.75} aria-hidden />
            Menu
          </button>
        </header>

        {storageNotice && (
          <div className="flex items-center justify-between gap-3 border-b border-urgent-line bg-urgent-soft px-4 py-2 text-[13px] text-urgent sm:px-6 lg:px-8">
            <span>{storageNotice}</span>
            <button type="button" onClick={dismissStorageNotice} className="font-medium underline underline-offset-2">
              Dismiss
            </button>
          </div>
        )}

        <main id="main" className="mx-auto w-full max-w-[1480px] min-w-0 flex-1">
          {children}
        </main>

        <footer className="mx-auto w-full max-w-[1480px] px-4 pt-2 pb-6 text-[12.5px] text-muted sm:px-6 lg:px-8">
          BoroughTriage is a student portfolio project. Requests, residents and buildings are fictional, and no message is ever sent. Not for emergency use.
        </footer>
      </div>

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Reset demo data?"
        description="This replaces every request, work order and activity entry in this browser with the original sample set."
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
