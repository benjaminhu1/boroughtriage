/**
 * Small shadcn/ui-style primitives (hand-written; no generated component
 * library). Native elements are used wherever possible for accessibility:
 * <button>, <select>, <dialog>.
 */
import { clsx, type ClassValue } from "clsx";
import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { twMerge } from "tailwind-merge";
import { X } from "lucide-react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-white hover:bg-accent-hover border border-accent",
  secondary: "bg-surface text-ink border border-line hover:bg-canvas hover:border-[#cbd3dc]",
  ghost: "text-ink hover:bg-line-soft border border-transparent",
  danger: "bg-emergency text-white border border-emergency hover:bg-[#a03535]",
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
        "inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors duration-150",
        "disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-7 px-2.5 text-[13px]" : "h-8 px-3 text-[13px]",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
});

/**
 * Labelled native select. `variant="filter"` is the compact toolbar style:
 * label hidden visually, smaller control, and highlighted while `active`
 * (i.e. while it narrows the results), so applied filters are visible at a glance.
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
    <label className={cn("flex flex-col gap-1 text-[13px]", className)}>
      <span className={cn("font-medium text-ink", (hideLabel || filter) && "sr-only")}>{label}</span>
      <select
        className={cn(
          "rounded-md border bg-surface pr-7 text-ink hover:border-[#cbd3dc]",
          filter ? "h-7 px-2 text-xs" : "h-8 px-2.5 text-[13px]",
          filter && active ? "border-[#b9c7d6] bg-accent-soft font-medium text-accent" : "border-line",
        )}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

export function FieldLabel({ htmlFor, children, hint }: { htmlFor: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-1 flex items-baseline justify-between gap-2">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-ink">
        {children}
      </label>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

/** Single-line inputs share the select height (32px); add `textareaClass` for multi-line text. */
export const inputClass =
  "w-full rounded-md border border-line bg-surface px-2.5 text-[13px] text-ink placeholder:text-[#9aa6b3] hover:border-[#cbd3dc] [&:not(textarea)]:h-8";
export const textareaClass = "py-2 text-[14px] leading-relaxed";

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
      className={cn(
        "m-auto w-[calc(100%-2rem)] rounded-lg border border-line bg-surface p-0 text-ink shadow-[0_12px_40px_rgb(24_37_50/0.18)]",
        wide ? "max-w-2xl" : "max-w-lg",
      )}
    >
      {open && (
        <div className="flex max-h-[85vh] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <h2 id="dialog-title" className="text-base font-semibold">
                {title}
              </h2>
              {description && <p className="mt-1 text-[13px] text-muted">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className="rounded p-1 text-muted hover:bg-line-soft hover:text-ink" aria-label="Close dialog">
              <X className="size-4" />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line bg-canvas px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 text-[#9aa6b3]">{icon}</div>}
      <p className="font-medium text-ink">{title}</p>
      {children && <p className="mt-1 max-w-sm text-[13px] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Panel({ className, children, ...props }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("rounded-lg border border-line bg-surface", className)} {...props}>
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[20px] leading-tight font-semibold tracking-[-0.015em]">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
