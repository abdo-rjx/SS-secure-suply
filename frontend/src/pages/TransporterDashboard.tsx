import { useState } from "react";
import type { MeResponse } from "../api";
import { ORDER_STATE, isSameAddress, type OrderView } from "../chain";
import { BarChart, StatCard } from "../components/Charts";
import { useActors, useChainData } from "../useChainData";
import { useTx } from "../wallet-ui";
import { ConnectWallet } from "../wallet-ui";
import { ActionButton } from "../action";
import { OrderCard, ReportIfAllowed } from "./OrderParts";
import { Button, Card, EmptyState, Field, Input, Notice, SectionTitle, Select, Spinner, shortHex, TxStatus } from "../ui";

function AddStepForm({
  order,
  onDone,
}: {
  order: OrderView;
  onDone: () => void;
}) {
  const tx = useTx();
  const [stepType, setStepType] = useState("Transport");
  const [place, setPlace] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanPlace = place.trim();
    if (!cleanPlace) {
      setError("Indiquez un lieu.");
      return;
    }
    if (new TextEncoder().encode(cleanPlace).length > 64) {
      setError("Le lieu doit faire 64 octets maximum (accents compris).");
      return;
    }
    const hash = await tx.send({
      functionName: "addStep",
      args: [order.id, stepType.trim() || "Transport", cleanPlace],
    });
    if (hash) {
      setPlace("");
      onDone();
    }
  }

  return (
    <form
      className="space-y-3 border border-ink/20 p-3"
      onSubmit={submit}
    >
      <p className="text-sm font-medium">Ajouter une étape logistique</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type d'étape">
          <Select value={stepType} onChange={(e) => setStepType(e.target.value)}>
            <option value="Transport">Transport</option>
            <option value="Douane">Douane</option>
            <option value="Entrepôt">Entrepôt</option>
            <option value="Livraison">Livraison</option>
          </Select>
        </Field>
        <Field label="Lieu" hint="64 octets maximum.">
          <Input
            value={place}
            onChange={(e) => setPlace(e.target.value)}
            placeholder="Ex. Port de Casablanca"
          />
        </Field>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Button type="submit" disabled={tx.state.status === "pending"}>
        Ajouter l'étape
      </Button>
      <TxStatus state={tx.state} />
    </form>
  );
}

function TransporterOrderCard({
  order,
  actors,
  data,
  myAddress,
  onDone,
}: {
  order: OrderView;
  actors: ReturnType<typeof useActors>["actors"];
  data: NonNullable<ReturnType<typeof useChainData>["data"]>;
  myAddress: string;
  onDone: () => void;
}) {
  return (
    <OrderCard order={order} actors={actors} data={data}>
      <div className="flex flex-wrap gap-3">
        {order.state === 1 || order.state === 2 ? (
          <ActionButton
            label="Refuser le transport"
            variant="danger"
            confirmText="Refuser ce transport ? Les cartons retournent en stock."
            call={{ functionName: "declineTransport", args: [order.id] }}
            onDone={onDone}
          />
        ) : null}
        {order.state === 2 ? (
          <ActionButton
            label="Confirmer l'enlèvement"
            call={{ functionName: "confirmPickup", args: [order.id] }}
            onDone={onDone}
          />
        ) : null}
        {order.state === 3 ? (
          <ActionButton
            label="Confirmer la livraison"
            call={{ functionName: "confirmDelivery", args: [order.id] }}
            onDone={onDone}
          />
        ) : null}
      </div>
      {order.state === 3 ? <AddStepForm order={order} onDone={onDone} /> : null}
      <ReportIfAllowed order={order} myAddress={myAddress} onDone={onDone} />
    </OrderCard>
  );
}

export function TransporterDashboard({ me }: { me: MeResponse }) {
  const actor = me.actor!;
  const myAddress = actor.wallet_address;
  const { data, loading, error, refresh } = useChainData();
  const { actors } = useActors();

  const myOrders = (data?.orders ?? []).filter((o) => isSameAddress(o.transporter, myAddress));
  const active = myOrders.filter((o) => ![5, 6, 7].includes(o.state));
  const finished = myOrders.filter((o) => [5, 6, 7].includes(o.state));

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">Tableau de bord transporteur</p>
        <h1 className="mt-1 font-serif text-[2.1rem] font-semibold leading-tight tracking-[-0.015em] sm:text-4xl">{actor.business_name}</h1>
        <p className="mt-1 text-sm text-soft">
          {actor.public_id} · Portefeuille {shortHex(myAddress)}
        </p>
      </div>

      <Card>
        <SectionTitle hint="Le portefeuille connecté doit être celui lié à ce compte.">
          Portefeuille MetaMask
        </SectionTitle>
        <ConnectWallet expectedAddress={myAddress} />
      </Card>

      <section aria-label="Aperçu des courses">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Courses actives" value={active.length} hint="À traiter" />
          <StatCard label="Courses terminées" value={finished.length} hint="Terminées, refusées ou annulées" />
          <StatCard
            label="En transit"
            value={myOrders.filter((o) => o.state === 3).length}
            hint="Colis en déplacement"
          />
        </div>
        <div className="mt-3">
          <BarChart
            title="Mes courses par état"
            data={ORDER_STATE.map((label, i) => ({
              label,
              value: myOrders.filter((o) => o.state === i).length,
            })).filter((d) => d.value > 0)}
            emptyText="Aucune course pour le moment."
          />
        </div>
      </section>

      <section>
        <SectionTitle hint="Enlèvement, étapes logistiques et livraison des ordres qui vous sont assignés.">
          Courses à effectuer
        </SectionTitle>
        {loading ? (
          <Spinner label="Lecture de la chaîne…" />
        ) : error ? (
          <Notice tone="error">{error}</Notice>
        ) : active.length === 0 ? (
          <EmptyState>Aucune course active pour le moment.</EmptyState>
        ) : (
          <div className="space-y-4">
            {active.map((order) => (
              <TransporterOrderCard
                key={order.id.toString()}
                order={order}
                actors={actors}
                data={data!}
                myAddress={myAddress}
                onDone={refresh}
              />
            ))}
          </div>
        )}
      </section>

      {finished.length > 0 ? (
        <section>
          <SectionTitle>Courses terminées ou annulées</SectionTitle>
          <div className="space-y-4">
            {finished.map((order) => (
              <OrderCard key={order.id.toString()} order={order} actors={actors} data={data!} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
