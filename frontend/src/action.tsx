import { useState } from "react";
import { Button, TxStatus } from "./ui";
import { useTx, type ContractCall } from "./wallet-ui";

export function ActionButton({
  label,
  variant = "primary",
  call,
  onDone,
  disabled,
  confirmText,
  className,
}: {
  label: string;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  call: ContractCall | (() => Promise<ContractCall | null> | ContractCall | null);
  onDone?: (hash: string) => void;
  disabled?: boolean;
  confirmText?: string;
  className?: string;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);

  async function run() {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try {
      const concrete = typeof call === "function" ? await call() : call;
      if (!concrete) return;
      const hash = await tx.send(concrete);
      if (hash) onDone?.(hash);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <Button variant={variant} loading={busy} disabled={disabled} onClick={run}>
        {label}
      </Button>
      <div className="mt-2">
        <TxStatus state={tx.state} />
      </div>
    </div>
  );
}
