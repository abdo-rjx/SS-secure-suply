import { useState } from "react";
import type { MeResponse, PublicActor } from "../api";
import {
  CARTON_STATE,
  ORDER_STATE,
  cartonLabel,
  isSameAddress,
  type CartonView,
  type ChainData,
  type UnitView,
} from "../chain";
import { BarChart, StatCard } from "../components/Charts";
import { actorName, useActors, useChainData } from "../useChainData";
import { useTx } from "../wallet-ui";
import { ConnectWallet } from "../wallet-ui";
import { ActionButton } from "../action";
import { OrderCard, ReportIfAllowed, SenderOrderActions } from "./OrderParts";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Notice,
  SectionTitle,
  Select,
  Spinner,
  shortHex,
  TxStatus,
} from "../ui";

const ZERO = "0x0000000000000000000000000000000000000000";

function OfferUnitForm({
  unit,
  sellers,
  onDone,
}: {
  unit: UnitView;
  sellers: PublicActor[];
  onDone: () => void;
}) {
  const tx = useTx();
  const [to, setTo] = useState("");
  const eligible = sellers.filter((s) => s.wallet_address.toLowerCase() !== unit.owner.toLowerCase());

  async function offer() {
    if (!to) return;
    const hash = await tx.send({
      functionName: "offerUnit",
      args: [unit.hash, to],
    });
    if (hash) onDone();
  }

  if (eligible.length === 0) {
    return (
      <p className="text-xs opacity-70">
        Aucun autre vendeur approuvé pour recevoir une offre.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-44 flex-1">
          <Field label="Offrir à un vendeur">
            <Select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choisir…</option>
              {eligible.map((s) => (
                <option key={s.wallet_address} value={s.wallet_address}>
                  {s.business_name}
                  {s.public_id ? ` (${s.public_id})` : ""}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button variant="secondary" disabled={!to || tx.state.status === "pending"} onClick={offer}>
          Offrir l'unité
        </Button>
      </div>
      <TxStatus state={tx.state} />
    </div>
  );
}

function UnitRow({
  unit,
  sellers,
  myAddress,
  onDone,
}: {
  unit: UnitView;
  sellers: PublicActor[];
  myAddress: string;
  onDone: () => void;
}) {
  const ownerIsMe = isSameAddress(unit.owner, myAddress);
  const offeredToMe = isSameAddress(unit.offeredTo, myAddress) && !ownerIsMe;
  const hasOffer = unit.offeredTo !== ZERO;

  return (
    <li className="space-y-2 border border-ink/15 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-xs" title={unit.hash}>
          {shortHex(unit.hash, 8)}
        </span>
        <div className="flex flex-wrap gap-1">
          {unit.sold ? <Badge tone="info">Vendue</Badge> : null}
          {hasOffer ? (
            <Badge tone="warning">
              Offre → {shortHex(unit.offeredTo)}
            </Badge>
          ) : null}
          {!unit.sold && !hasOffer ? <Badge tone="success">Disponible</Badge> : null}
        </div>
      </div>
      {ownerIsMe && !unit.sold && !hasOffer ? (
        <div className="space-y-2">
          <ActionButton
            label="Marquer vendue"
            call={{ functionName: "markSold", args: [unit.hash] }}
            onDone={onDone}
            confirmText="Marquer cette unité comme vendue ? Action irréversible."
          />
          <OfferUnitForm unit={unit} sellers={sellers} onDone={onDone} />
        </div>
      ) : null}
      {ownerIsMe && hasOffer ? (
        <ActionButton
          label="Annuler l'offre"
          variant="secondary"
          call={{ functionName: "cancelOffer", args: [unit.hash] }}
          onDone={onDone}
        />
      ) : null}
      {offeredToMe ? (
        <ActionButton
          label="Accepter l'unité"
          call={{ functionName: "acceptUnit", args: [unit.hash] }}
          onDone={onDone}
        />
      ) : null}
    </li>
  );
}

function SellerCartonCard({
  carton,
  data,
  actors,
  myAddress,
  onDone,
}: {
  carton: CartonView;
  data: ChainData;
  actors: PublicActor[];
  myAddress: string;
  onDone: () => void;
}) {
  const product = data.products[carton.productHash.toLowerCase()];
  const units = carton.unitHashes
    .map((h) => data.units[h.toLowerCase()])
    .filter((u): u is UnitView => !!u);
  const sellers = actors.filter((a) => a.role === "seller");

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">{cartonLabel(carton, data)}</h3>
          <p className="text-xs opacity-70">
            {product
              ? `${product.name} · origine ${product.origin}`
              : "Fiche produit introuvable"}
          </p>
        </div>
        <Badge
          tone={
            carton.state === 5
              ? "danger"
              : carton.state === 4
                ? "warning"
                : carton.state === 3
                  ? "info"
                  : carton.state === 0
                    ? "success"
                    : "neutral"
          }
        >
          {CARTON_STATE[carton.state]}
        </Badge>
      </div>
      <p className="text-xs opacity-70">
        {carton.unitHashes.length} unité{carton.unitHashes.length > 1 ? "s" : ""} · origine{" "}
        {actorName(actors, carton.origin)} · activé : {carton.activated ? "oui" : "non"}
      </p>
      {carton.state === 0 && carton.activated && isSameAddress(carton.owner, myAddress) ? (
        <ActionButton
          label="Ouvrir le carton"
          call={{ functionName: "openCarton", args: [carton.id] }}
          onDone={onDone}
          confirmText="Ouvrir ce carton ? Les unités deviennent disponibles à la vente."
        />
      ) : null}
      {carton.state === 3 ? (
        <div>
          <p className="mb-2 text-sm font-medium">Unités</p>
          {units.length === 0 ? (
            <EmptyState>Lecture des unités…</EmptyState>
          ) : (
            <ul className="space-y-2">
              {units.map((unit) => (
                <UnitRow
                  key={unit.hash}
                  unit={unit}
                  sellers={sellers}
                  myAddress={myAddress}
                  onDone={onDone}
                />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </Card>
  );
}

export function SellerDashboard({ me }: { me: MeResponse }) {
  const actor = me.actor!;
  const myAddress = actor.wallet_address;
  const { data, loading, error, refresh } = useChainData();
  const { actors } = useActors();
  const tx = useTx();

  const [sender, setSender] = useState("");
  const [transporter, setTransporter] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [orderError, setOrderError] = useState<string | null>(null);

  const possibleSenders = actors.filter(
    (a) =>
      (a.role === "cooperative" || a.role === "seller") &&
      a.wallet_address.toLowerCase() !== myAddress.toLowerCase(),
  );
  const transporters = actors.filter((a) => a.role === "transporter");

  async function createOrder(e: React.FormEvent) {
    e.preventDefault();
    setOrderError(null);
    const qty = Number(quantity);
    if (!sender || !transporter) {
      setOrderError("Choisissez un fournisseur et un transporteur.");
      return;
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > 10) {
      setOrderError("La quantité doit être entre 1 et 10 cartons.");
      return;
    }
    tx.reset();
    const hash = await tx.send({
      functionName: "createOrder",
      args: [sender, transporter, qty],
    });
    if (hash) {
      setQuantity("1");
      await refresh();
    }
  }

  const buyerOrders = (data?.orders ?? []).filter((o) => isSameAddress(o.buyer, myAddress));
  const senderOrders = (data?.orders ?? []).filter(
    (o) => isSameAddress(o.sender, myAddress) && o.buyer.toLowerCase() !== myAddress.toLowerCase(),
  );
  // A seller sees the cartons they own, and opened cartons that contain a unit
  // they own after a resale from another seller.
  const myCartons = (data?.cartons ?? []).filter(
    (c) =>
      isSameAddress(c.owner, myAddress) ||
      (c.state === 3 &&
        c.unitHashes.some((h) => {
          const unit = data?.units[h.toLowerCase()];
          return !!unit && isSameAddress(unit.owner, myAddress);
        })),
  );
  const offeredUnits: Array<{ unit: UnitView; carton: CartonView }> = [];
  for (const carton of data?.cartons ?? []) {
    if (carton.state !== 3) continue;
    for (const hash of carton.unitHashes) {
      const unit = data!.units[hash.toLowerCase()];
      if (unit && isSameAddress(unit.offeredTo, myAddress) && !isSameAddress(unit.owner, myAddress)) {
        offeredUnits.push({ unit, carton });
      }
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">Tableau de bord vendeur</p>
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

      <section aria-label="Aperçu des commandes et cartons">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Mes cartons" value={myCartons.length} hint="En votre possession" />
          <StatCard
            label="Commandes acheteur"
            value={buyerOrders.length}
            hint="Passées par vous"
          />
          <StatCard
            label="Commandes à expédier"
            value={senderOrders.length}
            hint="En tant que fournisseur"
          />
          <StatCard
            label="Unités offertes à vous"
            value={offeredUnits.length}
            hint="À accepter ou refuser"
          />
        </div>
        <div className="mt-3">
          <BarChart
            title="Mes commandes par état"
            data={ORDER_STATE.map((label, i) => ({
              label,
              value: [...buyerOrders, ...senderOrders].filter((o) => o.state === i).length,
            })).filter((d) => d.value > 0)}
            emptyText="Aucune commande pour le moment."
          />
        </div>
      </section>

      <section>
        <SectionTitle hint="Commandez des cartons auprès d'une coopérative ou d'un vendeur, avec un transporteur approuvé.">
          Nouvelle commande
        </SectionTitle>
        <Card>
          <form className="space-y-3" onSubmit={createOrder}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Fournisseur">
                <Select value={sender} onChange={(e) => setSender(e.target.value)}>
                  <option value="">Choisir…</option>
                  {possibleSenders.map((a) => (
                    <option key={a.wallet_address} value={a.wallet_address}>
                      {a.business_name}
                      {a.public_id ? ` (${a.public_id})` : ""} — {shortHex(a.wallet_address)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Transporteur">
                <Select value={transporter} onChange={(e) => setTransporter(e.target.value)}>
                  <option value="">Choisir…</option>
                  {transporters.map((a) => (
                    <option key={a.wallet_address} value={a.wallet_address}>
                      {a.business_name}
                      {a.public_id ? ` (${a.public_id})` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Nombre de cartons" hint="1 à 10.">
                <Input
                  type="number"
                  min={1}
                  max={10}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </Field>
            </div>
            {possibleSenders.length === 0 || transporters.length === 0 ? (
              <Notice tone="warning">
                Il faut au moins un fournisseur et un transporteur approuvés (hors vous-même).
              </Notice>
            ) : null}
            {orderError ? <Notice tone="error">{orderError}</Notice> : null}
            <Button
              type="submit"
              loading={tx.state.status === "pending"}
              disabled={possibleSenders.length === 0 || transporters.length === 0}
            >
              Créer la commande
            </Button>
            <TxStatus state={tx.state} />
          </form>
        </Card>
      </section>

      <section>
        <SectionTitle hint="Vos commandes en tant qu'acheteur : annuler une demande, confirmer la réception, signaler un problème.">
          Mes commandes (acheteur)
        </SectionTitle>
        {loading ? (
          <Spinner label="Lecture de la chaîne…" />
        ) : error ? (
          <Notice tone="error">{error}</Notice>
        ) : buyerOrders.length === 0 ? (
          <EmptyState>Aucune commande passée pour le moment.</EmptyState>
        ) : (
          <div className="space-y-4">
            {buyerOrders.map((order) => (
              <OrderCard key={order.id.toString()} order={order} actors={actors} data={data!}>
                <div className="flex flex-wrap gap-3">
                  {order.state === 0 ? (
                    <ActionButton
                      label="Annuler la demande"
                      variant="danger"
                      confirmText="Annuler cette demande de commande ?"
                      call={{ functionName: "cancelOrder", args: [order.id] }}
                      onDone={refresh}
                    />
                  ) : null}
                  {order.state === 4 ? (
                    <ActionButton
                      label="Confirmer la réception"
                      call={{ functionName: "confirmReception", args: [order.id] }}
                      onDone={refresh}
                    />
                  ) : null}
                </div>
                <ReportIfAllowed order={order} myAddress={myAddress} onDone={refresh} />
              </OrderCard>
            ))}
          </div>
        )}
      </section>

      {senderOrders.length > 0 ? (
        <section>
          <SectionTitle hint="Vos commandes en tant que fournisseur (revente à un autre vendeur).">
            Commandes à expédier
          </SectionTitle>
          <div className="space-y-4">
            {senderOrders.map((order) => (
              <OrderCard key={order.id.toString()} order={order} actors={actors} data={data!}>
                <SenderOrderActions
                  order={order}
                  data={data!}
                  myAddress={myAddress}
                  onDone={refresh}
                />
              </OrderCard>
            ))}
          </div>
        </section>
      ) : null}

      {offeredUnits.length > 0 ? (
        <section>
          <SectionTitle hint="Unités qu'un autre vendeur vous propose.">
            Unités offertes à vous
          </SectionTitle>
          <Card>
            <ul className="space-y-2">
              {offeredUnits.map(({ unit, carton }) => (
                <li
                  key={unit.hash}
                  className="flex flex-wrap items-center justify-between gap-3 border border-ink/15 p-3 text-sm"
                >
                  <span>
                    <span className="block font-mono text-xs">{shortHex(unit.hash, 8)}</span>
                    <span className="text-xs opacity-70">Carton #{carton.id.toString()}</span>
                  </span>
                  <ActionButton
                    label="Accepter l'unité"
                    call={{ functionName: "acceptUnit", args: [unit.hash] }}
                    onDone={refresh}
                  />
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}

      <section>
        <SectionTitle hint="Ouvrez un carton reçu et activé, puis vendez ou proposez les unités.">
          Mes cartons
        </SectionTitle>
        {loading ? (
          <Spinner label="Lecture de la chaîne…" />
        ) : myCartons.length === 0 ? (
          <EmptyState>Aucun carton en votre possession.</EmptyState>
        ) : (
          <div className="space-y-4">
            {myCartons.map((carton) => (
              <SellerCartonCard
                key={carton.id.toString()}
                carton={carton}
                data={data!}
                actors={actors}
                myAddress={myAddress}
                onDone={refresh}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
