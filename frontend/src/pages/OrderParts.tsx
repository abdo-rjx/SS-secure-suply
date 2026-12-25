import { useState } from "react";
import { keccak256, toBytes } from "viem";
import { ORDER_STATE, orderTurnLabel, type ChainData, type OrderView } from "../chain";
import type { PublicActor } from "../api";
import { actorName } from "../useChainData";
import { ActionButton } from "../action";
import { Badge, Button, Card, Input, Notice, TxStatus } from "../ui";
import { useTx } from "../wallet-ui";

const STEPS = ["Demandée", "Acceptée", "Prêt", "En transit", "Attente réception", "Terminée"];

export function OrderStepper({ order }: { order: OrderView }) {
  const disputed = order.state === 8;
  const current = disputed ? order.previousState : order.state;
  const stopped = order.state === 6 || order.state === 7;
  return (
    <div>
      <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Étapes de l'ordre">
        {STEPS.map((label, index) => {
          const done = !disputed && !stopped && (order.state === 5 ? true : index < current);
          const active = !disputed && !stopped && index === current && order.state !== 5;
          return (
            <li
              key={label}
              aria-current={active ? "step" : undefined}
              className={`min-w-20 flex-1 rounded-lg border px-2 py-1.5 text-center text-[11px] transition-colors duration-200 ${
                active
                  ? "border-[#D9A441] bg-[#D9A441]/20 font-semibold"
                  : done
                    ? "border-[#2FA36B]/40 bg-[#2FA36B]/10"
                    : "border-[#0B1F1A]/10 opacity-55 dark:border-[#F2E9D8]/10"
              }`}
            >
              {done ? "✓ " : ""}
              {label}
            </li>
          );
        })}
      </ol>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <Badge
          tone={
            order.state === 5
              ? "success"
              : order.state === 8
                ? "danger"
                : order.state === 6 || order.state === 7
                  ? "neutral"
                  : "warning"
          }
        >
          {ORDER_STATE[order.state] ?? `État ${order.state}`}
        </Badge>
        <span className="opacity-75">{orderTurnLabel(order.state)}</span>
      </div>
    </div>
  );
}

export function OrderHeader({
  order,
  actors,
  data,
}: {
  order: OrderView;
  actors: PublicActor[];
  data: ChainData;
}) {
  void data;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-serif text-lg font-semibold">Ordre #{order.id.toString()}</h3>
        <span className="text-xs opacity-70">
          {order.quantity} carton{order.quantity > 1 ? "s" : ""}
        </span>
      </div>
      <dl className="grid gap-1 text-xs sm:grid-cols-2">
        <div>
          <dt className="inline opacity-60">Fournisseur : </dt>
          <dd className="inline font-medium">{actorName(actors, order.sender)}</dd>
        </div>
        <div>
          <dt className="inline opacity-60">Acheteur : </dt>
          <dd className="inline font-medium">{actorName(actors, order.buyer)}</dd>
        </div>
        <div>
          <dt className="inline opacity-60">Transporteur : </dt>
          <dd className="inline font-medium">{actorName(actors, order.transporter)}</dd>
        </div>
        <div>
          <dt className="inline opacity-60">Origine : </dt>
          <dd className="inline font-medium">
            {order.origin === "0x0000000000000000000000000000000000000000"
              ? "—"
              : actorName(actors, order.origin)}
          </dd>
        </div>
        {order.cartonIds.length > 0 ? (
          <div className="sm:col-span-2">
            <dt className="inline opacity-60">Cartons : </dt>
            <dd className="inline font-mono">
              {order.cartonIds.map((id) => `#${id}`).join(", ")}
            </dd>
          </div>
        ) : null}
      </dl>
      <OrderStepper order={order} />
    </div>
  );
}

export function ReportProblemForm({
  order,
  onDone,
}: {
  order: OrderView;
  onDone: () => void;
}) {
  const tx = useTx();
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState(false);

  async function submit() {
    const clean = reason.trim();
    if (!clean) return;
    const reasonHash = keccak256(toBytes(clean));
    const hash = await tx.send({
      functionName: "reportProblem",
      args: [order.id, reasonHash],
    });
    if (hash) {
      setReason("");
      setOpen(false);
      onDone();
    }
  }

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Signaler un problème
      </Button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-[#D9534F]/30 p-3">
      <p className="text-sm font-medium">Signaler un problème sur l'ordre #{order.id.toString()}</p>
      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Motif (ex. carton endommagé)"
        maxLength={200}
      />
      <p className="text-xs opacity-70">
        Le motif est haché localement (keccak256) ; seul le hash est stocké on-chain.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" onClick={submit} disabled={!reason.trim() || tx.state.status === "pending"}>
          Confirmer le litige
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Annuler
        </Button>
      </div>
      <TxStatus state={tx.state} />
    </div>
  );
}

export function OrderCard({
  order,
  actors,
  data,
  children,
}: {
  order: OrderView;
  actors: PublicActor[];
  data: ChainData;
  children?: React.ReactNode;
}) {
  return (
    <Card className="space-y-3">
      <OrderHeader order={order} actors={actors} data={data} />
      {children ? <div className="space-y-3 border-t border-[#0B1F1A]/10 pt-3 dark:border-[#F2E9D8]/10">{children}</div> : null}
    </Card>
  );
}

export function SenderOrderActions({
  order,
  data,
  myAddress,
  onDone,
}: {
  order: OrderView;
  data: ChainData;
  myAddress: string;
  onDone: () => void;
}) {
  const isSender = order.sender.toLowerCase() === myAddress.toLowerCase();
  const isOrigin = order.origin.toLowerCase() === myAddress.toLowerCase();
  const [selected, setSelected] = useState<string[]>([]);
  if (!isSender && !(isOrigin && order.state === 8)) {
    return <ReportIfAllowed order={order} myAddress={myAddress} onDone={onDone} />;
  }

  if (isSender && order.state === 0) {
    const eligible = data.cartons.filter(
      (c) => c.owner.toLowerCase() === myAddress.toLowerCase() && c.state === 0,
    );
    const chosen = eligible.filter((c) => selected.includes(c.id.toString()));
    const sameOrigin = new Set(chosen.map((c) => c.origin.toLowerCase())).size <= 1;
    const countOk = chosen.length === order.quantity && sameOrigin;
    return (
      <div className="space-y-3">
        <div className="space-y-2">
          <p className="text-sm font-medium">
            Choisir {order.quantity} carton{order.quantity > 1 ? "s" : ""} en stock :
          </p>
          {eligible.length === 0 ? (
            <Notice tone="warning">Aucun carton en stock ne vous appartient.</Notice>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {eligible.map((c) => {
                const key = c.id.toString();
                const checked = selected.includes(key);
                const product = data.products[c.productHash.toLowerCase()];
                return (
                  <label
                    key={key}
                    className={`flex cursor-pointer items-start gap-2 rounded-xl border p-2 text-sm ${
                      checked
                        ? "border-[#D9A441] bg-[#D9A441]/15"
                        : "border-[#0B1F1A]/15 dark:border-[#F2E9D8]/15"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelected((prev) =>
                          checked ? prev.filter((v) => v !== key) : [...prev, key],
                        )
                      }
                      className="mt-0.5"
                    />
                    <span>
                      <span className="block font-medium">
                        Carton #{key} — {product?.name ?? "produit inconnu"}
                      </span>
                      <span className="block text-xs opacity-70">
                        {c.unitHashes.length} unité{c.unitHashes.length > 1 ? "s" : ""} · origine{" "}
                        {c.origin.slice(0, 6)}…
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
          {chosen.length > 0 && !sameOrigin ? (
            <Notice tone="error">
              Tous les cartons choisis doivent venir de la même coopérative d'origine.
            </Notice>
          ) : null}
          <ActionButton
            label="Accepter l'ordre"
            disabled={!countOk}
            call={
              countOk
                ? {
                    functionName: "acceptOrder",
                    args: [order.id, chosen.map((c) => c.id)],
                  }
                : () => null
            }
            onDone={onDone}
          />
        </div>
        <ActionButton
          label="Refuser l'ordre"
          variant="danger"
          call={{ functionName: "rejectOrder", args: [order.id] }}
          onDone={onDone}
          confirmText="Refuser cette demande de commande ?"
        />
      </div>
    );
  }

  if (isSender && order.state === 1) {
    return (
      <ActionButton
        label="Libérer pour l'enlèvement"
        call={{ functionName: "releaseToTransporter", args: [order.id] }}
        onDone={onDone}
      />
    );
  }

  if (isOrigin && order.state === 8) {
    return (
      <div className="flex flex-wrap gap-3">
        <ActionButton
          label="Résoudre : reprendre l'ordre"
          call={{ functionName: "resolveProblem", args: [order.id, true] }}
          onDone={onDone}
        />
        <ActionButton
          label="Résoudre : annuler l'ordre"
          variant="danger"
          call={{ functionName: "resolveProblem", args: [order.id, false] }}
          onDone={onDone}
          confirmText="Annuler l'ordre et les cartons concernés ?"
        />
      </div>
    );
  }

  return <ReportIfAllowed order={order} myAddress={myAddress} onDone={onDone} />;
}

export function ReportIfAllowed({
  order,
  myAddress,
  onDone,
}: {
  order: OrderView;
  myAddress: string;
  onDone: () => void;
}) {
  const me = myAddress.toLowerCase();
  const party =
    order.sender.toLowerCase() === me ||
    order.buyer.toLowerCase() === me ||
    order.transporter.toLowerCase() === me;
  if (!party || ![2, 3, 4].includes(order.state)) return null;
  return <ReportProblemForm order={order} onDone={onDone} />;
}
