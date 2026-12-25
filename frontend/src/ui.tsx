import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import type { TxState } from "./wallet-ui";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cx(
        "rounded-2xl border border-[#0B1F1A]/10 bg-white/70 p-4 shadow-sm dark:border-[#F2E9D8]/10 dark:bg-white/5 sm:p-5",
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
      {hint ? <p className="mt-1 text-sm opacity-70">{hint}</p> : null}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-[#0B1F1A] text-[#F2E9D8] hover:bg-[#14352c] dark:bg-[#D9A441] dark:text-[#0B1F1A] dark:hover:bg-[#e5b65e]",
  secondary:
    "border border-[#0B1F1A]/20 bg-transparent hover:bg-[#0B1F1A]/5 dark:border-[#F2E9D8]/25 dark:hover:bg-[#F2E9D8]/10",
  danger: "bg-[#D9534F] text-white hover:bg-[#c24440]",
  ghost: "bg-transparent hover:bg-[#0B1F1A]/5 dark:hover:bg-[#F2E9D8]/10",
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
        "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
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
  neutral: "bg-[#0B1F1A]/10 text-[#0B1F1A] dark:bg-[#F2E9D8]/15 dark:text-[#F2E9D8]",
  success: "bg-[#2FA36B]/15 text-[#1c6b45] dark:text-[#7fe0ac]",
  warning: "bg-[#D9A441]/20 text-[#7a5a13] dark:text-[#f0c97a]",
  danger: "bg-[#D9534F]/15 text-[#a1322e] dark:text-[#ff9b98]",
  info: "bg-[#2F6FA3]/15 text-[#1e4d72] dark:text-[#8fc4ee]",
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
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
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
      {hint ? <span className="mt-1 block text-xs opacity-70">{hint}</span> : null}
    </label>
  );
}

const INPUT_CLASS =
  "w-full rounded-xl border border-[#0B1F1A]/20 bg-white/80 px-3 py-2 text-sm text-[#0B1F1A] outline-none focus:border-[#D9A441] dark:border-[#F2E9D8]/20 dark:bg-black/20 dark:text-[#F2E9D8]";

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
  error: "border-[#D9534F]/40 bg-[#D9534F]/10 text-[#a1322e] dark:text-[#ffb3b0]",
  success: "border-[#2FA36B]/40 bg-[#2FA36B]/10 text-[#1c6b45] dark:text-[#9be6bf]",
  info: "border-[#0B1F1A]/15 bg-[#0B1F1A]/5 dark:border-[#F2E9D8]/15 dark:bg-[#F2E9D8]/5",
  warning: "border-[#D9A441]/50 bg-[#D9A441]/15 text-[#6d4f10] dark:text-[#f0c97a]",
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
      className={cx("rounded-xl border px-3 py-2 text-sm", NOTICE_TONES[tone])}
    >
      {children}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-[#0B1F1A]/20 p-6 text-center text-sm opacity-70 dark:border-[#F2E9D8]/20">
      {children}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-sm opacity-80">
      <span
        aria-hidden="true"
        className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
      {label ?? "Chargement…"}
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
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
    >
      <div
        className={cx(
          "max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-[#F2E9D8] p-5 text-[#0B1F1A] shadow-xl dark:bg-[#102a23] dark:text-[#F2E9D8] sm:rounded-2xl",
          wide ? "max-w-4xl" : "max-w-xl",
        )}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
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
