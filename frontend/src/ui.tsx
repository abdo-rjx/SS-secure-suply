import { useEffect, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useMagnet } from "./components/Motion";
import type { TxState } from "./wallet-ui";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/** Paper card: ink border, paper-card fill, soft round corners. `data-card` is a stable hook for tests. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-card
      className={cx(
        "rounded-2xl border border-ink/20 bg-card p-4 shadow-[0_14px_32px_-24px_rgba(31,28,24,0.45)] sm:p-5",
        className,
      )}
    >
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
  primary: "btn-primary border-ink bg-ink text-paper",
  secondary: "btn-secondary border-ink/40 bg-transparent text-ink",
  danger: "btn-danger border-accent bg-accent text-paper",
  ghost: "btn-ghost border-transparent bg-transparent text-ink",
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
  const reduce = useReducedMotion();
  const magnet = useMagnet<HTMLButtonElement>();
  const isDisabled = Boolean(disabled || loading);
  return (
    <motion.button
      type={type}
      disabled={isDisabled}
      className={cx(
        "btn-pill inline-flex min-h-11 items-center justify-center gap-2 border-2 px-5 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...(props as any)}
      style={isDisabled ? undefined : magnet.style}
      onPointerMove={(e) => {
        if (!isDisabled) magnet.onPointerMove(e);
      }}
      onPointerLeave={magnet.onPointerLeave}
      whileHover={reduce || isDisabled ? undefined : { scale: 1.04 }}
      whileTap={reduce || isDisabled ? undefined : { scale: 0.93 }}
      transition={{ type: "spring", stiffness: 420, damping: 24 }}
    >
      <span className="relative z-10 inline-flex items-center justify-center gap-2">
        {loading ? (
          <span
            aria-hidden="true"
            className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        ) : null}
        {children}
      </span>
    </motion.button>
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
        "inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em]",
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
  "w-full rounded-xl border border-ink/30 bg-card px-3.5 py-2.5 text-sm text-ink shadow-[inset_0_1px_2px_rgba(31,28,24,0.05)] outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-soft/70 focus:border-accent focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_18%,transparent)]";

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
      className={cx("rounded-xl border border-l-4 px-3 py-2 text-sm", NOTICE_TONES[tone])}
    >
      {children}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-ink/30 bg-card/50 p-6 text-center text-sm text-soft">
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
  const reduce = useReducedMotion();
  const layoutId = useId();
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="relative inline-flex max-w-full flex-wrap gap-1 rounded-full border border-ink/25 bg-paper2/70 p-1"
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
              "relative min-h-9 rounded-full px-4 text-sm font-medium transition-colors duration-200",
              isActive ? "text-paper" : "text-soft hover:text-ink",
            )}
          >
            {isActive ? (
              <motion.span
                layoutId={layoutId}
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-ink shadow-[0_4px_10px_-4px_rgba(31,28,24,0.5)]"
                transition={
                  reduce ? { duration: 0 } : { type: "spring", stiffness: 430, damping: 34 }
                }
              />
            ) : null}
            <span className="relative z-10">{tab.label}</span>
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
          "t-modal is-open relative max-h-[90vh] w-full overflow-y-auto rounded-3xl border-2 border-ink bg-paper p-5 text-ink shadow-[0_24px_60px_-24px_rgba(31,28,24,0.65)]",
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
