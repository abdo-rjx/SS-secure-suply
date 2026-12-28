import { useCallback, useEffect, useRef, useState } from "react";
import * as QRCode from "qrcode";
import {
  apiRequest,
  describeError,
  formatDate,
  type CooperativeAlert,
  type CooperativeReport,
  type MeResponse,
  type ProductSheet,
} from "../api";
import { verifierUrl } from "../config";
import { CARTON_STATE, ORDER_STATE, ROLE_LABEL, cartonLabel, isSameAddress } from "../chain";
import { BarChart, StatCard } from "../components/Charts";
import { useActors, useChainData, actorName } from "../useChainData";
import { useTx } from "../wallet-ui";
import { ConnectWallet } from "../wallet-ui";
import { ActionButton } from "../action";
import { OrderCard, SenderOrderActions } from "./OrderParts";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  Notice,
  SectionTitle,
  Select,
  Spinner,
  Textarea,
  shortHex,
  TxStatus,
} from "../ui";

const ALERT_KIND_LABEL: Record<string, string> = {
  sold_threshold: "Unité vendue vérifiée trop de fois",
  any_threshold: "Code vérifié trop de fois",
};

export function CooperativeDashboard({ me }: { me: MeResponse }) {
  const actor = me.actor!;
  const myAddress = actor.wallet_address;
  const { data, loading, error, refresh } = useChainData();
  const { actors } = useActors();

  const [products, setProducts] = useState<ProductSheet[]>([]);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [productForm, setProductForm] = useState({
    name: "",
    description: "",
    origin: "",
  });
  const [productBusy, setProductBusy] = useState(false);
  const [productMessage, setProductMessage] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [listMessage, setListMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({ name: "", description: "", origin: "" });
  const [editBusy, setEditBusy] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const [cartonProduct, setCartonProduct] = useState("");
  const [cartonCount, setCartonCount] = useState("10");
  const [cartonBusy, setCartonBusy] = useState(false);
  const [cartonError, setCartonError] = useState<string | null>(null);
  const [generatedCodes, setGeneratedCodes] = useState<string[] | null>(null);
  const [qrImages, setQrImages] = useState<string[]>([]);
  const [generatedCartonId, setGeneratedCartonId] = useState<number | null>(null);
  const [generatedProductName, setGeneratedProductName] = useState("");
  const [codesCopied, setCodesCopied] = useState(false);
  const beforeCartonIdsRef = useRef<Set<string>>(new Set());
  const [reports, setReports] = useState<CooperativeReport[]>([]);
  const [alerts, setAlerts] = useState<CooperativeAlert[]>([]);
  const [feedbackLoading, setFeedbackLoading] = useState(true);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const tx = useTx();

  const loadProducts = useCallback(async () => {
    try {
      const res = await apiRequest<{ products: ProductSheet[] }>(
        `/api/products?cooperative=${myAddress}&include_archived=1`,
      );
      setProducts(res.products);
      setProductsError(null);
    } catch (err) {
      setProductsError(describeError(err));
    }
  }, [myAddress]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const loadFeedback = useCallback(async () => {
    setFeedbackLoading(true);
    try {
      const [reportsRes, alertsRes] = await Promise.all([
        apiRequest<{ reports: CooperativeReport[] }>("/api/cooperative/reports"),
        apiRequest<{ alerts: CooperativeAlert[] }>("/api/cooperative/alerts"),
      ]);
      setReports(reportsRes.reports);
      setAlerts(alertsRes.alerts);
      setFeedbackError(null);
    } catch (err) {
      setFeedbackError(describeError(err));
    } finally {
      setFeedbackLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFeedback();
  }, [loadFeedback]);

  // Resolve the carton id of the carton that was just created (for the print sheet).
  useEffect(() => {
    if (!generatedCodes || generatedCartonId !== null || !data) return;
    const fresh = data.cartons.filter(
      (c) => isSameAddress(c.origin, myAddress) && !beforeCartonIdsRef.current.has(c.id.toString()),
    );
    if (fresh.length > 0) {
      const newest = fresh.reduce((a, b) => (a.id > b.id ? a : b));
      setGeneratedCartonId(Number(newest.id));
    }
  }, [generatedCodes, generatedCartonId, data, myAddress]);

  // Warn before leaving or reloading the page while the one-time codes are shown.
  useEffect(() => {
    if (!generatedCodes) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [generatedCodes]);

  const activeProducts = products.filter((p) => !p.archived_at);
  const archivedProducts = products.filter((p) => Boolean(p.archived_at));

  // Only an active (non-archived) sheet can be used for a new carton.
  useEffect(() => {
    if (activeProducts.length === 0) {
      if (cartonProduct) setCartonProduct("");
      return;
    }
    if (!activeProducts.some((p) => p.content_hash === cartonProduct)) {
      setCartonProduct(activeProducts[0].content_hash);
    }
  }, [activeProducts, cartonProduct]);

  async function createProduct(e: React.FormEvent) {
    e.preventDefault();
    setProductBusy(true);
    setProductErrorNull();
    try {
      const sheet = await apiRequest<ProductSheet>("/api/products", {
        method: "POST",
        body: {
          name: productForm.name,
          description: productForm.description,
          origin: productForm.origin,
        },
      });
      setProductForm({ name: "", description: "", origin: "" });
      setProductMessage(`Fiche enregistrée : ${sheet.name} (hash ${shortHex(sheet.content_hash)})`);
      await loadProducts();
      setCartonProduct(sheet.content_hash);
    } catch (err) {
      setProductsError(describeError(err));
    } finally {
      setProductBusy(false);
    }
  }

  function setProductErrorNull() {
    setProductsError(null);
    setProductMessage(null);
  }

  function startEdit(p: ProductSheet) {
    setListError(null);
    setListMessage(null);
    setDeleteTargetId(null);
    setEditingId(p.id);
    setEditForm({ name: p.name, description: p.description, origin: p.origin });
  }

  async function saveEdit(p: ProductSheet) {
    setEditBusy(true);
    setListError(null);
    setListMessage(null);
    try {
      const updated = await apiRequest<ProductSheet>(`/api/products/${p.id}`, {
        method: "PUT",
        body: editForm,
      });
      setEditingId(null);
      if (updated.id !== p.id) {
        setListMessage(
          `Produit utilisé par un carton : une nouvelle version « ${updated.name} » est créée. L'ancienne version est archivée et reste visible dans la vérification et l'historique.`,
        );
      } else {
        setListMessage(`Fiche modifiée : ${updated.name}.`);
      }
      await loadProducts();
    } catch (err) {
      setListError(describeError(err));
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmDelete(p: ProductSheet) {
    setActionBusy("delete");
    setListError(null);
    setListMessage(null);
    try {
      await apiRequest(`/api/products/${p.id}`, { method: "DELETE" });
      setDeleteTargetId(null);
      setListMessage(`Fiche supprimée : ${p.name}.`);
      await loadProducts();
    } catch (err) {
      setDeleteTargetId(null);
      setListError(describeError(err));
      await loadProducts();
    } finally {
      setActionBusy(null);
    }
  }

  async function archiveProduct(p: ProductSheet) {
    setActionBusy("archive");
    setListError(null);
    setListMessage(null);
    try {
      await apiRequest(`/api/products/${p.id}/archive`, { method: "POST", body: {} });
      setListMessage(
        `Produit archivé : ${p.name}. Il est masqué pour les nouveaux cartons, mais reste visible dans la vérification et l'historique.`,
      );
      await loadProducts();
    } catch (err) {
      setListError(describeError(err));
    } finally {
      setActionBusy(null);
    }
  }

  async function restoreProduct(p: ProductSheet) {
    setActionBusy("restore");
    setListError(null);
    setListMessage(null);
    try {
      await apiRequest(`/api/products/${p.id}/restore`, { method: "POST", body: {} });
      setListMessage(`Produit restauré : ${p.name}. Il peut de nouveau servir à créer un carton.`);
      await loadProducts();
    } catch (err) {
      setListError(describeError(err));
    } finally {
      setActionBusy(null);
    }
  }

  async function createCarton() {
    const count = Number(cartonCount);
    if (!cartonProduct) {
      setCartonError("Choisissez d'abord une fiche produit.");
      return;
    }
    if (!Number.isInteger(count) || count < 1 || count > 10) {
      setCartonError("Le nombre d'unités doit être entre 1 et 10.");
      return;
    }
    setCartonBusy(true);
    setCartonError(null);
    setGeneratedCodes(null);
    setQrImages([]);
    setGeneratedCartonId(null);
    setGeneratedProductName("");
    setCodesCopied(false);
    beforeCartonIdsRef.current = new Set((data?.cartons ?? []).map((c) => c.id.toString()));
    tx.reset();
    try {
      const res = await apiRequest<{ codes: string[]; hashes: string[] }>(
        "/api/codes/generate",
        { method: "POST", body: { count, product_hash: cartonProduct } },
      );
      const hash = await tx.send({
        functionName: "createCarton",
        args: [cartonProduct, res.hashes],
      });
      if (hash) {
        let urls: string[] = [];
        try {
          urls = await Promise.all(
            res.codes.map((code) =>
              QRCode.toDataURL(verifierUrl(code), {
                width: 260,
                margin: 1,
                errorCorrectionLevel: "M",
              }),
            ),
          );
        } catch {
          urls = [];
        }
        setQrImages(urls);
        setGeneratedProductName(
          activeProducts.find((p) => p.content_hash.toLowerCase() === cartonProduct.toLowerCase())?.name ?? "",
        );
        setGeneratedCodes(res.codes);
        await refresh();
        // The product is now used by a carton: refresh the used/archive state.
        await loadProducts();
      } else {
        // The transaction was not confirmed: discard these codes. Generate new ones.
        setCartonError(
          "Le carton n'a pas été créé. Les codes générés ne sont pas valides : recommencez.",
        );
      }
    } catch (err) {
      setCartonError(describeError(err));
    } finally {
      setCartonBusy(false);
    }
  }

  async function copyCodes() {
    if (!generatedCodes) return;
    try {
      await navigator.clipboard.writeText(generatedCodes.join("\n"));
      setCodesCopied(true);
    } catch {
      setCodesCopied(false);
    }
  }

  function clearGeneratedCodes() {
    setGeneratedCodes(null);
    setQrImages([]);
    setGeneratedCartonId(null);
    setGeneratedProductName("");
    setCodesCopied(false);
  }

  function closeCodes() {
    if (
      !window.confirm(
        "Avez-vous bien imprimé ou copié les codes ? Ils ne seront plus jamais affichés.",
      )
    ) {
      return;
    }
    clearGeneratedCodes();
  }

  const myCartons = (data?.cartons ?? []).filter(
    (c) => isSameAddress(c.origin, myAddress) || isSameAddress(c.owner, myAddress),
  );
  const myOrders = (data?.orders ?? []).filter(
    (o) => isSameAddress(o.sender, myAddress) || isSameAddress(o.origin, myAddress),
  );

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">Tableau de bord coopérative</p>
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

      <section aria-label="Aperçu des cartons et commandes">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Mes cartons" value={myCartons.length} hint="Créés ou détenus par vous" />
          <StatCard
            label="En stock"
            value={myCartons.filter((c) => c.state === 0).length}
            hint="Disponibles à la commande"
          />
          <StatCard
            label="En transit"
            value={myCartons.filter((c) => c.state === 2).length}
            hint="Chez le transporteur"
          />
          <StatCard
            label="Commandes actives"
            value={myOrders.filter((o) => ![5, 6, 7].includes(o.state)).length}
            hint="En cours ou en litige"
          />
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <BarChart
            title="Mes cartons par état"
            data={CARTON_STATE.map((label, i) => ({
              label,
              value: myCartons.filter((c) => c.state === i).length,
            })).filter((d) => d.value > 0)}
            emptyText="Aucun carton pour le moment."
          />
          <BarChart
            title="Mes commandes par état"
            data={ORDER_STATE.map((label, i) => ({
              label,
              value: myOrders.filter((o) => o.state === i).length,
            })).filter((d) => d.value > 0)}
            emptyText="Aucune commande pour le moment."
          />
        </div>
      </section>

      <section>
        <SectionTitle hint="Une fiche est liée à son hash. Modifier un champ crée une nouvelle version (nouveau hash) ; l'ancienne reste intacte.">
          Fiches produits
        </SectionTitle>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h3 className="mb-3 font-serif text-lg font-semibold">Nouvelle fiche produit</h3>
            <form className="space-y-3" onSubmit={createProduct}>
              <Field label="Nom du produit">
                <Input
                  value={productForm.name}
                  onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                  maxLength={120}
                  required
                  placeholder="Ex. Huile d'argan"
                />
              </Field>
              <Field label="Description">
                <Textarea
                  value={productForm.description}
                  onChange={(e) =>
                    setProductForm({ ...productForm, description: e.target.value })
                  }
                  maxLength={2000}
                  placeholder="Description du produit"
                />
              </Field>
              <Field label="Origine">
                <Input
                  value={productForm.origin}
                  onChange={(e) => setProductForm({ ...productForm, origin: e.target.value })}
                  maxLength={120}
                  required
                  placeholder="Ex. Essaouira"
                />
              </Field>
              {productsError ? <Notice tone="error">{productsError}</Notice> : null}
              {productMessage ? <Notice tone="success">{productMessage}</Notice> : null}
              <Button type="submit" loading={productBusy}>
                Enregistrer la fiche
              </Button>
            </form>
          </Card>

          <Card>
            <h3 className="mb-3 font-serif text-lg font-semibold">Mes fiches</h3>
            {listError ? <Notice tone="error">{listError}</Notice> : null}
            {listMessage ? <Notice tone="success">{listMessage}</Notice> : null}
            {products.length === 0 ? (
              <EmptyState>Aucune fiche produit pour le moment.</EmptyState>
            ) : (
              <ul className="space-y-2">
                {activeProducts.map((p) => (
                  <li
                    key={p.id}
                    data-product-id={p.id}
                    className="border border-ink/15 p-3 text-sm"
                  >
                    {editingId === p.id ? (
                      <form
                        className="space-y-3"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void saveEdit(p);
                        }}
                      >
                        <p className="font-medium">Modifier « {p.name} »</p>
                        <Field label="Nom du produit">
                          <Input
                            value={editForm.name}
                            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                            maxLength={120}
                            required
                          />
                        </Field>
                        <Field label="Description">
                          <Textarea
                            value={editForm.description}
                            onChange={(e) =>
                              setEditForm({ ...editForm, description: e.target.value })
                            }
                            maxLength={2000}
                          />
                        </Field>
                        <Field label="Origine">
                          <Input
                            value={editForm.origin}
                            onChange={(e) => setEditForm({ ...editForm, origin: e.target.value })}
                            maxLength={120}
                            required
                          />
                        </Field>
                        <div className="flex flex-wrap gap-2">
                          <Button type="submit" loading={editBusy}>
                            Enregistrer les modifications
                          </Button>
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setEditingId(null);
                              setListError(null);
                            }}
                          >
                            Annuler
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="flex flex-wrap items-center gap-2 font-medium">
                            {p.name}
                            {p.used ? <Badge tone="info">Utilisé par un carton</Badge> : null}
                          </span>
                          <span className="text-xs opacity-60">{formatDate(p.created_at)}</span>
                        </div>
                        <p className="text-xs opacity-75">
                          Origine : {p.origin}
                          {p.description ? ` · ${p.description}` : ""}
                        </p>
                        <p className="mt-1 break-all font-mono text-[11px] opacity-60">
                          {p.content_hash}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button variant="secondary" onClick={() => startEdit(p)}>
                            Modifier
                          </Button>
                          {p.used ? (
                            <Button
                              variant="secondary"
                              loading={actionBusy === "archive"}
                              onClick={() => archiveProduct(p)}
                            >
                              Archiver
                            </Button>
                          ) : (
                            <Button
                              variant="danger"
                              onClick={() => {
                                setListError(null);
                                setListMessage(null);
                                setDeleteTargetId(p.id);
                              }}
                            >
                              Supprimer
                            </Button>
                          )}
                        </div>
                        {deleteTargetId === p.id ? (
                          <div className="mt-2 space-y-2 border border-accent/60 bg-accent/10 p-3">
                            <p className="text-sm">
                              Supprimer définitivement la fiche « {p.name} » ? Un produit jamais
                              utilisé par un carton est effacé pour de bon.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                variant="danger"
                                loading={actionBusy === "delete"}
                                onClick={() => confirmDelete(p)}
                              >
                                Confirmer la suppression
                              </Button>
                              <Button variant="ghost" onClick={() => setDeleteTargetId(null)}>
                                Annuler
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {archivedProducts.length > 0 ? (
              <div className="mt-4 space-y-2">
                <h4 className="font-serif text-base font-semibold">
                  Fiches archivées ({archivedProducts.length})
                </h4>
                <p className="text-xs opacity-70">
                  Masquées pour les nouveaux cartons. Elles restent visibles dans la vérification
                  et l'historique.
                </p>
                <ul className="space-y-2">
                  {archivedProducts.map((p) => (
                    <li
                      key={p.id}
                      data-product-id={p.id}
                      className="border border-dashed border-ink/30 bg-paper2/40 p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{p.name}</span>
                        <Badge tone="neutral">Archivé</Badge>
                      </div>
                      <p className="text-xs opacity-75">
                        Origine : {p.origin}
                        {p.description ? ` · ${p.description}` : ""}
                      </p>
                      <p className="mt-1 break-all font-mono text-[11px] opacity-60">
                        {p.content_hash}
                      </p>
                      <div className="mt-2">
                        <Button
                          variant="secondary"
                          loading={actionBusy === "restore"}
                          onClick={() => restoreProduct(p)}
                        >
                          Restaurer
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>
        </div>
      </section>

      <section>
        <SectionTitle hint="Les codes sont générés par le backend, affichés une seule fois, jamais stockés ni journalisés. Seuls leurs hashes vont on-chain.">
          Créer un carton
        </SectionTitle>
        <Card className="space-y-3">
          {activeProducts.length === 0 ? (
            <Notice tone="warning">
              Créez d'abord une fiche produit (ou restaurez une fiche archivée).
            </Notice>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fiche produit">
                  <Select
                    value={cartonProduct}
                    onChange={(e) => setCartonProduct(e.target.value)}
                  >
                    {activeProducts.map((p) => (
                      <option key={p.content_hash} value={p.content_hash}>
                        {p.name} — {shortHex(p.content_hash)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Nombre d'unités" hint="1 à 10 (10 par défaut).">
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={cartonCount}
                    onChange={(e) => setCartonCount(e.target.value)}
                  />
                </Field>
              </div>
              <Button loading={cartonBusy} onClick={createCarton}>
                Générer les codes et créer le carton
              </Button>
              {cartonError ? <Notice tone="error">{cartonError}</Notice> : null}
              <TxStatus state={tx.state} />
            </>
          )}
        </Card>
      </section>

      {generatedCodes ? (
        <Modal title="Codes et QR à imprimer — affichés une seule fois" onClose={closeCodes} wide>
          <div className="space-y-3">
            <div className="no-print">
              <Notice tone="warning" role="alert">
                Copiez ou imprimez ces codes maintenant. Ils ne sont pas enregistrés et ne seront
                plus jamais affichés. Un code perdu = annuler le carton et en créer un nouveau.
                Les QR codes ne sont générés que sur cet écran.
              </Notice>
            </div>
            <div className="print-sheet space-y-3">
              <div className="text-center">
                <h3 className="font-serif text-lg font-semibold">
                  {generatedProductName || "Produit"}
                  {generatedCartonId !== null ? ` — Carton #${generatedCartonId}` : ""}
                </h3>
                <p className="text-xs opacity-70">
                  Planche d'étiquettes QR · {generatedCodes.length} unité
                  {generatedCodes.length > 1 ? "s" : ""}
                </p>
              </div>
              <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {generatedCodes.map((code, index) => (
                  <li
                    key={code}
                    className="print-label border border-ink/20 bg-card p-3 text-center"
                  >
                    {qrImages[index] ? (
                      <img
                        src={qrImages[index]}
                        alt={`QR code de l'unité ${code}`}
                        className="mx-auto h-36 w-36"
                      />
                    ) : (
                      <p className="py-10 text-xs opacity-70">QR indisponible</p>
                    )}
                    <p className="mt-2 break-all font-mono text-xs tracking-wider">{code}</p>
                    <p className="mt-1 text-[10px] opacity-70">
                      {generatedProductName || "Produit"}
                      {generatedCartonId !== null ? ` · Carton #${generatedCartonId}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
            <div className="no-print flex flex-wrap gap-2">
              <Button onClick={copyCodes}>{codesCopied ? "Copiés ✓" : "Copier tous les codes"}</Button>
              <Button variant="secondary" onClick={() => window.print()}>
                Imprimer la planche
              </Button>
              <Button variant="secondary" onClick={clearGeneratedCodes}>
                J'ai imprimé les codes
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}

      <section>
        <SectionTitle>Mes cartons</SectionTitle>
        {loading ? (
          <Spinner label="Lecture de la chaîne…" />
        ) : error ? (
          <Notice tone="error">{error}</Notice>
        ) : myCartons.length === 0 ? (
          <EmptyState>Aucun carton créé pour le moment.</EmptyState>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {myCartons.map((c) => (
              <Card key={c.id.toString()} className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-medium">{cartonLabel(c, data!)}</h3>
                    <p className="text-xs opacity-70">
                      {data!.products[c.productHash.toLowerCase()]?.name ?? "Produit inconnu"}
                    </p>
                  </div>
                  <Badge
                    tone={
                      c.state === 5
                        ? "danger"
                        : c.state === 4
                          ? "warning"
                          : c.state === 3
                            ? "info"
                            : c.state === 0
                              ? "success"
                              : "neutral"
                    }
                  >
                    {CARTON_STATE[c.state]}
                  </Badge>
                </div>
                <dl className="space-y-1 text-xs">
                  <div>
                    <dt className="inline opacity-60">Propriétaire : </dt>
                    <dd className="inline">{actorName(actors, c.owner)}</dd>
                  </div>
                  <div>
                    <dt className="inline opacity-60">Unités : </dt>
                    <dd className="inline">{c.unitHashes.length}</dd>
                  </div>
                  <div>
                    <dt className="inline opacity-60">Origine : </dt>
                    <dd className="inline">{actorName(actors, c.origin)}</dd>
                  </div>
                  <div>
                    <dt className="inline opacity-60">Activé : </dt>
                    <dd className="inline">{c.activated ? "oui" : "non"}</dd>
                  </div>
                </dl>
                {isSameAddress(c.origin, myAddress) &&
                isSameAddress(c.owner, myAddress) &&
                c.state === 0 ? (
                  <ActionButton
                    label="Annuler le carton"
                    variant="danger"
                    confirmText={`Annuler le carton #${c.id} ? Les codes deviennent invalides.`}
                    call={{ functionName: "cancelCarton", args: [c.id] }}
                    onDone={refresh}
                  />
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle hint="Signalements envoyés par les clients et alertes anti-copie pour vos cartons.">
          Signalements et alertes
        </SectionTitle>
        <div className="mb-3">
          <Button variant="secondary" loading={feedbackLoading} onClick={loadFeedback}>
            Actualiser les signalements
          </Button>
        </div>
        {feedbackError ? <Notice tone="error">{feedbackError}</Notice> : null}
        {feedbackLoading && reports.length === 0 && alerts.length === 0 ? (
          <Spinner label="Chargement des signalements…" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h3 className="mb-3 font-serif text-lg font-semibold">
                Signalements clients ({reports.length})
              </h3>
              {reports.length === 0 ? (
                <EmptyState>Aucun signalement pour le moment.</EmptyState>
              ) : (
                <ul className="space-y-2 text-sm">
                  {reports.map((r) => (
                    <li
                      key={r.id}
                      className="border border-accent/50 bg-accent/10 p-3"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium">
                          {r.carton_id ? `Carton #${r.carton_id}` : "Code hors registre"}
                        </span>
                        <span className="text-xs opacity-60">{formatDate(r.created_at)}</span>
                      </div>
                      <p className="mt-1 text-sm">
                        {r.message ? r.message : "Aucun message (signalement direct)."}
                      </p>
                      <p className="mt-1 break-all font-mono text-[10px] opacity-60">
                        Hash : {r.code_hash}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <h3 className="mb-3 font-serif text-lg font-semibold">
                Alertes anti-copie ({alerts.length})
              </h3>
              {alerts.length === 0 ? (
                <EmptyState>Aucune alerte anti-copie pour le moment.</EmptyState>
              ) : (
                <ul className="space-y-2 text-sm">
                  {alerts.map((a) => (
                    <li
                      key={a.id}
                      className="border border-accent/50 bg-accent/10 p-3"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium">
                          {ALERT_KIND_LABEL[a.kind] ?? a.kind}
                        </span>
                        <span className="text-xs opacity-60">{formatDate(a.created_at)}</span>
                      </div>
                      <p className="mt-1 text-xs opacity-75">
                        {a.carton_id ? `Carton #${a.carton_id}` : "Carton inconnu"} · Hash{" "}
                        <span className="font-mono">{shortHex(a.code_hash, 6)}</span>
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </section>

      <section>
        <SectionTitle hint="Vous voyez les ordres dont vous êtes le fournisseur, et les litiges dont vous êtes la coopérative d'origine.">
          Commandes et litiges
        </SectionTitle>
        {loading ? (
          <Spinner label="Lecture de la chaîne…" />
        ) : myOrders.length === 0 ? (
          <EmptyState>Aucune commande pour le moment.</EmptyState>
        ) : (
          <div className="space-y-4">
            {myOrders.map((order) => (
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
        )}
      </section>

      <p className="text-xs opacity-60">
        Rôle : {ROLE_LABEL[actor.role] ?? actor.role} · Statut :{" "}
        {{ pending: "en attente", approved: "approuvé", rejected: "refusé", suspended: "suspendu" }[actor.status] ?? actor.status}
      </p>
    </div>
  );
}
