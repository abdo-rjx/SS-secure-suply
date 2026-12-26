import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import type { TxState } from "./wallet-ui";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/** Paper card: ink border, paper-card fill, no rounded corners. `data-card` is a stable hook for tests. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div data-card className={cx("border border-ink/25 bg-card p-4 sm:p-5", className)}>
      {children}
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-3">
      <h2 className="font-serif text-xl font-semibold sm:text-2xl">{children}</h2>
      {hint ? <p className="mt-1 max-w-2xl text-sm text-soft">{hint}</p> : null}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "border-ink bg-ink text-paper shadow-[4px_4px_0_var(--accent)] hover:shadow-[5px_5px_0_var(--accent)]",
  secondary: "border-ink/40 bg-transparent text-ink hover:bg-ink/5",
  danger: "border-accent bg-accent text-paper hover:bg-accent/90",
  ghost: "border-transparent bg-transparent text-ink hover:bg-ink/5",
};

export function Button({
  variant = "primary",
  loading,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  loading?: boolean;
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-none border-2 px-3 py-2 text-sm font-medium transition duration-150 ease-out active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50 sm:px-4",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : null}
      {children}
    </button>
  );
}

type BadgeTone = "neutral" | "success" | "warning" | "danger" | "info";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "border-ink/35 text-ink",
  success: "border-ok/55 text-ok",
  warning: "border-warn/55 text-warn",
  danger: "border-accent/55 text-accent",
  info: "border-soft/55 text-soft",
};

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: BadgeTone;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center border px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em]",
        BADGE_TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-xs text-soft">{hint}</span> : null}
    </label>
  );
}

const INPUT_CLASS =
  "w-full rounded-none border border-ink/35 bg-card px-3 py-2 text-sm text-ink outline-none placeholder:text-soft/70 focus:border-accent";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(INPUT_CLASS, className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(INPUT_CLASS, "min-h-24", className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(INPUT_CLASS, className)} {...props}>
      {children}
    </select>
  );
}

type NoticeTone = "error" | "success" | "info" | "warning";

const NOTICE_TONES: Record<NoticeTone, string> = {
  error: "border-ink/20 border-l-accent bg-accent/10 text-accent",
  success: "border-ink/20 border-l-ok bg-ok/10 text-ok",
  info: "border-ink/20 border-l-soft bg-ink/5 text-ink",
  warning: "border-ink/20 border-l-warn bg-warn/10 text-warn",
};

export function Notice({
  tone = "info",
  children,
  role,
}: {
  tone?: NoticeTone;
  children: ReactNode;
  role?: "alert" | "status";
}) {
  return (
    <div
      role={role ?? (tone === "error" ? "alert" : "status")}
      className={cx("rounded-none border border-l-4 px-3 py-2 text-sm", NOTICE_TONES[tone])}
    >
      {children}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="border border-dashed border-ink/30 bg-card/50 p-6 text-center text-sm text-soft">
      {children}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-sm text-soft">
      <span
        aria-hidden="true"
        className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
      {label ?? "Chargement…"}
    </div>
  );
}

/** Own simple skeleton block (no third-party code). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx("skeleton", className ?? "h-4 w-full")} />;
}

/** Own simple toast, announced to screen readers. */
export function Toast({
  message,
  tone = "info",
  onDismiss,
}: {
  message: string;
  tone?: NoticeTone;
  onDismiss?: () => void;
}) {
  useEffect(() => {
    if (!onDismiss) return;
    const timer = window.setTimeout(onDismiss, 5000);
    return () => window.clearTimeout(timer);
  }, [onDismiss]);
  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        "toast-in fixed bottom-4 left-1/2 z-[70] w-[min(92vw,24rem)] -translate-x-1/2 border border-l-4 px-4 py-3 text-sm shadow-[5px_5px_0_var(--accent)]",
        NOTICE_TONES[tone],
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span>{message}</span>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Fermer la notification"
            className="shrink-0 rounded px-1 text-base leading-none opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Own simple tabs with a sliding indicator. */
export function Tabs({
  tabs,
  active,
  onChange,
  ariaLabel,
}: {
  tabs: Array<{ value: string; label: string }>;
  active: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="inline-flex max-w-full flex-wrap gap-1 border border-ink/30 bg-card p-1"
    >
      {tabs.map((tab) => {
        const isActive = tab.value === active;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.value)}
            className={cx(
              "min-h-9 rounded-none px-3 text-sm font-medium transition-colors duration-150",
              isActive ? "bg-ink text-paper" : "text-soft hover:text-ink",
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function TxStatus({ state }: { state: TxState }) {
  if (state.status === "idle") return null;
  const tone: NoticeTone =
    state.status === "error" ? "error" : state.status === "confirmed" ? "success" : "info";
  return (
    <Notice tone={tone}>
      <span>{state.message}</span>
      {state.hash ? (
        <span className="mt-1 block break-all font-mono text-xs opacity-80">{state.hash}</span>
      ) : null}
    </Notice>
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
    >
      <button
        type="button"
        aria-label="Fermer la fenêtre"
        onClick={onClose}
        className="t-modal-backdrop absolute inset-0 cursor-default bg-ink/60"
      />
      <div
        className={cx(
          "t-modal is-open relative max-h-[90vh] w-full overflow-y-auto border-2 border-ink bg-paper p-5 text-ink shadow-[8px_8px_0_var(--accent)]",
          wide ? "max-w-4xl" : "max-w-xl",
        )}
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-ink pb-3">
          <h3 className="font-serif text-xl font-semibold">{title}</h3>
          <Button variant="ghost" onClick={onClose} aria-label="Fermer">
            ✕
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function shortHex(value: string, size = 8): string {
  if (value.length <= size * 2 + 2) return value;
  return `${value.slice(0, size + 2)}…${value.slice(-size)}`;
}
