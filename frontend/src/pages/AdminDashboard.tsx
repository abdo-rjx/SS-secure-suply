import { useCallback, useEffect, useState } from "react";
import {
  apiRequest,
  describeError,
  formatDate,
  shortAddress,
  type AdminActorView,
  type MeResponse,
} from "../api";
import { ORDER_STATE, ROLE_ENUM, ROLE_LABEL } from "../chain";
import { BarChart, StatCard } from "../components/Charts";
import { useChainData } from "../useChainData";
import { useTx } from "../wallet-ui";
import { ConnectWallet } from "../wallet-ui";
import { ActionButton } from "../action";
import { OrderCard } from "./OrderParts";
import { Badge, Button, Card, EmptyState, Field, Input, Notice, SectionTitle, Spinner, Tabs, TxStatus } from "../ui";

const STATUS_TABS: Array<{ value: string; label: string }> = [
  { value: "pending", label: "En attente" },
  { value: "approved", label: "Approuvés" },
  { value: "suspended", label: "Suspendus" },
  { value: "rejected", label: "Refusés" },
  { value: "all", label: "Tous" },
];

const STATUS_LABEL: Record<string, string> = {
  pending: "En attente",
  approved: "Approuvé",
  rejected: "Refusé",
  suspended: "Suspendu",
};

const STATUS_TONE: Record<string, "neutral" | "success" | "warning" | "danger"> = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
  suspended: "neutral",
};

function AdminRequestCard({
  request,
  onChanged,
  onNotice,
}: {
  request: AdminActorView;
  onChanged: () => void;
  onNotice?: (message: string) => void;
}) {
  const tx = useTx();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showReject, setShowReject] = useState(false);
  const [reason, setReason] = useState("");

  async function chainThenBackend(
    action: "approve" | "suspend" | "reactivate",
    functionName: string,
    args: readonly unknown[],
  ) {
    setBusy(action);
    setError(null);
    setSuccess(null);
    try {
      const hash = await tx.send({ functionName, args });
      if (!hash) return;
      await apiRequest(`/api/admin/requests/${request.id}/${action}`, {
        method: "POST",
        body: { tx_hash: hash },
      });
      setSuccess("Action enregistrée et transaction vérifiée on-chain.");
      onNotice?.("Action enregistrée et transaction vérifiée on-chain.");
      onChanged();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    setBusy("reject");
    setError(null);
    setSuccess(null);
    try {
      await apiRequest(`/api/admin/requests/${request.id}/reject`, {
        method: "POST",
        body: { reason: reason.trim() || null },
      });
      setSuccess("Demande refusée.");
      setShowReject(false);
      setReason("");
      onChanged();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(null);
    }
  }

  const roleEnum = ROLE_ENUM[request.role] ?? 0;

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-serif text-lg font-semibold">{request.business_name}</h3>
          <p className="text-xs opacity-70">
            {ROLE_LABEL[request.role] ?? request.role}
            {request.public_id ? ` · ${request.public_id}` : ""} · dossier #{request.id}
          </p>
        </div>
        <Badge tone={STATUS_TONE[request.status] ?? "neutral"}>
          {STATUS_LABEL[request.status] ?? request.status}
        </Badge>
      </div>
      <dl className="grid gap-1 text-xs sm:grid-cols-2">
        <div>
          <dt className="inline opacity-60">Email : </dt>
          <dd className="inline">{request.email}</dd>
        </div>
        <div>
          <dt className="inline opacity-60">Date : </dt>
          <dd className="inline">{formatDate(request.created_at)}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="inline opacity-60">Portefeuille : </dt>
          <dd className="inline break-all font-mono">{request.wallet_address}</dd>
        </div>
        {request.tx_hash ? (
          <div className="sm:col-span-2">
            <dt className="inline opacity-60">Dernière transaction : </dt>
            <dd className="inline break-all font-mono">{request.tx_hash}</dd>
          </div>
        ) : null}
        {request.reject_reason ? (
          <div className="sm:col-span-2">
            <dt className="inline opacity-60">Motif du refus : </dt>
            <dd className="inline">{request.reject_reason}</dd>
          </div>
        ) : null}
      </dl>

      <div className="flex flex-wrap gap-3">
        {request.status === "pending" ? (
          <>
            <Button
              loading={busy === "approve"}
              onClick={() =>
                chainThenBackend("approve", "setActor", [request.wallet_address, roleEnum])
              }
            >
              Approuver (setActor)
            </Button>
            <Button variant="danger" onClick={() => setShowReject((v) => !v)}>
              Refuser
            </Button>
          </>
        ) : null}
        {request.status === "approved" ? (
          <Button
            variant="danger"
            loading={busy === "suspend"}
            onClick={() =>
              chainThenBackend("suspend", "removeActor", [request.wallet_address])
            }
          >
            Suspendre (removeActor)
          </Button>
        ) : null}
        {request.status === "suspended" ? (
          <Button
            loading={busy === "reactivate"}
            onClick={() =>
              chainThenBackend("reactivate", "setActor", [request.wallet_address, roleEnum])
            }
          >
            Réactiver avec le même rôle (setActor)
          </Button>
        ) : null}
      </div>

      {showReject ? (
        <div className="space-y-2 border border-ink/20 p-3">
          <Field label="Motif du refus (optionnel)">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              placeholder="Ex. documents manquants"
            />
          </Field>
          <div className="flex gap-2">
            <Button variant="danger" loading={busy === "reject"} onClick={reject}>
              Confirmer le refus
            </Button>
            <Button variant="ghost" onClick={() => setShowReject(false)}>
              Annuler
            </Button>
          </div>
          <p className="text-xs opacity-70">
            Le refus ne demande pas de transaction on-chain : un candidat en attente n'a pas
            encore de rôle.
          </p>
        </div>
      ) : null}

      <TxStatus state={tx.state} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {success ? <Notice tone="success">{success}</Notice> : null}
    </Card>
  );
}

export function AdminDashboard({ me }: { me: MeResponse }) {
  const [status, setStatus] = useState("pending");
  const [requests, setRequests] = useState<AdminActorView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { data, loading: chainLoading, error: chainError, refresh } = useChainData();
  const [showForceCancel, setShowForceCancel] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<{ requests: AdminActorView[] }>(
        `/api/admin/requests?status=${status}`,
      );
      setRequests(res.requests);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  const activeOrders =
    data?.orders.filter((o) => ![5, 6, 7].includes(o.state)) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">Administration</p>
        <h1 className="mt-1 font-serif text-[2.1rem] font-semibold leading-tight tracking-[-0.015em] sm:text-4xl">Demandes et contrat</h1>
        <p className="mt-1 text-sm text-soft">
          Connecté comme {me.user.email}. L'approbation, la suspension et la réactivation
          exigent une transaction signée dans votre MetaMask (propriétaire du contrat).
        </p>
      </div>

      <Card>
        <SectionTitle hint="Le backend vérifie chaque hash de transaction sur la chaîne avant d'enregistrer le statut.">
          Portefeuille administrateur
        </SectionTitle>
        <ConnectWallet ownerOnly />
        {error ? <div className="mt-3"><Notice tone="error">{error}</Notice></div> : null}
      </Card>

      <section aria-label="Aperçu de la chaîne">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Ordres sur la chaîne" value={data?.orders.length ?? "—"} hint="Total indexé" />
          <StatCard label="Ordres actifs" value={activeOrders.length} hint="Non terminés" />
          <StatCard label="Litiges ouverts" value={(data?.orders ?? []).filter((o) => o.state === 8).length} hint="À résoudre" />
          <StatCard label="Cartons sur la chaîne" value={data?.cartons.length ?? "—"} hint="Tous états" />
        </div>
        <div className="mt-3">
          <BarChart
            title="Ordres par état"
            data={ORDER_STATE.map((label, i) => ({
              label,
              value: (data?.orders ?? []).filter((o) => o.state === i).length,
            })).filter((d) => d.value > 0)}
            emptyText="Aucun ordre sur la chaîne."
          />
        </div>
      </section>

      <section>
        <SectionTitle>Demandes d'acteurs</SectionTitle>
        <div className="mb-3">
          <Tabs
            ariaLabel="Filtrer les demandes par statut"
            tabs={STATUS_TABS}
            active={status}
            onChange={(next) => {
              setNotice(null);
              setStatus(next);
            }}
          />
        </div>
        {notice ? <div className="mb-3"><Notice tone="success">{notice}</Notice></div> : null}
        {loading ? (
          <Spinner label="Chargement des demandes…" />
        ) : requests.length === 0 ? (
          <EmptyState>Aucune demande pour ce filtre.</EmptyState>
        ) : (
          <div className="space-y-3">
            {requests.map((request) => (
              <AdminRequestCard
                key={request.id}
                request={request}
                onChanged={load}
                onNotice={setNotice}
              />
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <SectionTitle hint="Force l'annulation d'un ordre bloqué quand une partie a été suspendue ou retirée.">
            Ordres sur la chaîne — annulation d'urgence
          </SectionTitle>
          <Button variant="secondary" onClick={() => setShowForceCancel((v) => !v)}>
            {showForceCancel ? "Masquer les ordres" : "Afficher les ordres"}
          </Button>
        </div>
        {showForceCancel ? (
          <div className="space-y-4">
            {chainLoading ? <Spinner /> : null}
            {chainError ? <Notice tone="error">{chainError}</Notice> : null}
            {!chainLoading && !chainError && activeOrders.length === 0 ? (
              <EmptyState>Aucun ordre actif sur la chaîne.</EmptyState>
            ) : null}
            {activeOrders.map((order) => (
              <OrderCard key={order.id.toString()} order={order} actors={[]} data={data!}>
                <ActionButton
                  label={`Annuler l'ordre #${order.id} (forceCancelOrder)`}
                  variant="danger"
                  confirmText={`Annuler de force l'ordre #${order.id} ?`}
                  call={{ functionName: "forceCancelOrder", args: [order.id] }}
                  onDone={refresh}
                />
                <p className="text-xs opacity-70">
                  Refusé si aucune partie n'a été retirée, ou si l'ordre est terminé, refusé ou
                  déjà annulé.
                </p>
              </OrderCard>
            ))}
          </div>
        ) : null}
      </section>
    </div>
  );
}
