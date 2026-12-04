/**
 * Shared UI building blocks, written by hand. Native elements are used
 * wherever possible for accessibility: <button>, <select>, <dialog>.
 *
 * Visual language: grey page, white panels with a hairline border, pill
 * controls, one dark tooltip style. Color is reserved for urgency, review
 * state and the accent used for actions and selection.
 */
import { clsx, type ClassValue } from "clsx";
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { twMerge } from "tailwind-merge";
import { ChevronDown, X } from "lucide-react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover",
  secondary: "border border-line bg-surface text-ink shadow-card hover:bg-mist",
  ghost: "text-ink-2 hover:bg-mist hover:text-ink",
  danger: "bg-emergency text-white hover:bg-emergency-ink",
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md" }
>(function Button({ variant = "secondary", size = "md", className, type = "button", ...props }, ref) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap transition-colors duration-150",
        "disabled:cursor-not-allowed disabled:opacity-45",
        size === "sm" ? "h-8 px-3 text-[12.5px]" : "h-9 px-4 text-[13px]",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
});

/**
 * Labelled native select. `variant="filter"` is the toolbar pill: label
 * hidden visually, and tinted while `active` (while it narrows the results),
 * so applied filters are visible at a glance.
 */
export function Select({
  label,
  hideLabel,
  className,
  children,
  variant = "field",
  active,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; hideLabel?: boolean; variant?: "field" | "filter"; active?: boolean }) {
  const filter = variant === "filter";
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5 text-[13px]", className)}>
      <span className={cn("font-medium text-ink-2", (hideLabel || filter) && "sr-only")}>{label}</span>
      <span className="relative min-w-0">
        <select
          className={cn(
            "w-full min-w-0 cursor-pointer appearance-none border pr-8 text-ink transition-colors",
            filter ? "h-8 rounded-full pl-3 text-[12.5px]" : "h-9 rounded-[10px] pl-3 text-[13px]",
            filter && active
              ? "border-accent/30 bg-accent-soft font-medium text-accent"
              : "border-line bg-surface hover:border-line-strong",
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          strokeWidth={1.75}
          className={cn("pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2", filter && active ? "text-accent" : "text-muted")}
        />
      </span>
    </label>
  );
}

export function FieldLabel({ htmlFor, children, hint }: { htmlFor: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-2">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-ink-2">
        {children}
      </label>
      {hint && <span className="text-xs text-muted tabular-nums">{hint}</span>}
    </div>
  );
}

/** Single-line inputs share the select height (36px); add `textareaClass` for multi-line text. */
export const inputClass =
  "w-full rounded-[10px] border border-line bg-surface px-3 text-[13px] text-ink placeholder:text-faint transition-colors hover:border-line-strong [&:not(textarea)]:h-9";
export const textareaClass = "py-2.5 text-[14px] leading-relaxed";

/** Modal built on the native <dialog> element (focus trap + Escape for free). */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      aria-labelledby="dialog-title"
      className={cn("m-auto w-[calc(100%-2rem)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-pop", wide ? "max-w-2xl" : "max-w-lg")}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-start justify-between gap-4 px-5 pt-5 pb-3">
            <div>
              <h2 id="dialog-title" className="text-[16px] font-semibold tracking-[-0.01em]">
                {title}
              </h2>
              {description && <p className="mt-1 text-[13px] leading-snug text-muted">{description}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mt-1 -mr-1 inline-flex size-8 items-center justify-center rounded-full text-muted hover:bg-mist hover:text-ink"
              aria-label="Close dialog"
            >
              <X className="size-4" strokeWidth={1.75} />
            </button>
          </div>
          <div className="overflow-y-auto px-5 pt-1 pb-5">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line-soft px-5 py-3.5">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 text-faint [&_svg]:stroke-[1.5]">{icon}</div>}
      <p className="text-[14px] font-medium text-ink">{title}</p>
      {children && <p className="mt-1 max-w-sm text-[13px] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Panel({ className, children, ...props }: { className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("min-w-0 rounded-2xl border border-line bg-surface shadow-card", className)} {...props}>
      {children}
    </section>
  );
}

/** Panel title row: title (and one short line under it) on the left, an action or muted meta on the right. */
export function PanelHeader({
  title,
  id,
  description,
  meta,
  action,
  className,
}: {
  title: ReactNode;
  id?: string;
  description?: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-5 pt-4 pb-3", className)}>
      <div className="min-w-0">
        <h2 id={id} className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          {title}
        </h2>
        {description && <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{description}</p>}
      </div>
      {action ?? (meta && <div className="pt-px text-[12.5px] text-muted tabular-nums">{meta}</div>)}
    </div>
  );
}

/**
 * The one tooltip style: dark surface, white text, shown on hover and on
 * keyboard focus. The trigger gets aria-describedby so screen readers read it.
 * Hidden with display:none (not opacity) so it never widens the page.
 */
export function Tip({
  content,
  children,
  className,
  align = "center",
  side = "top",
}: {
  content: ReactNode;
  children: ReactNode;
  className?: string;
  align?: "center" | "start" | "end";
  side?: "top" | "bottom";
}) {
  const id = useId();
  return (
    <span className={cn("group/tip relative inline-flex", className)} aria-describedby={id} tabIndex={0}>
      {children}
      <span
        id={id}
        role="tooltip"
        className={cn(
          "pointer-events-none absolute z-40 hidden w-max max-w-[min(280px,calc(100vw-32px))] rounded-[9px] bg-tip px-2.5 py-1.5 text-left text-[12px] leading-snug font-normal text-white shadow-pop group-hover/tip:block group-focus-visible/tip:block",
          side === "top" ? "bottom-full mb-2" : "top-full mt-2",
          align === "center" && "left-1/2 -translate-x-1/2",
          align === "start" && "left-0",
          align === "end" && "right-0",
        )}
      >
        {content}
      </span>
    </span>
  );
}

/** Segmented control: a soft track with the selected option raised as a white pill. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; count?: number }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex h-9 max-w-full min-w-0 rounded-full bg-mist p-[3px]", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex min-w-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] whitespace-nowrap transition-colors",
            value === o.value ? "bg-surface font-medium text-ink shadow-card ring-1 ring-line" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
          {o.count !== undefined && <span className="text-[12px] text-muted tabular-nums">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** The sample-data notice: once here, beside each page title, and once in the footer. */
export function SampleDataPill() {
  return (
    <Tip content="Requests, residents and buildings are fictional. Not for emergency use." align="start" side="bottom">
      <span
        className="inline-flex h-6 items-center rounded-full border border-line-strong px-2.5 text-[12px] font-normal tracking-normal text-ink-2"
        data-testid="demo-indicator"
      >
        Sample data
      </span>
    </Tip>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | BoroughTriage`;
  }, [title]);
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="text-[24px] leading-tight font-semibold tracking-[-0.025em] text-ink">{title}</h1>
          <SampleDataPill />
        </div>
        {subtitle && <p className="mt-1 text-[13.5px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
