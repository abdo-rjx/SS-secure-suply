import { useCallback, useEffect, useState } from "react";
import {
  apiRequest,
  describeError,
  formatDate,
  type MeResponse,
  type ProductSheet,
} from "../api";
import { CARTON_STATE, ROLE_LABEL, cartonLabel, isSameAddress } from "../chain";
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

  const [cartonProduct, setCartonProduct] = useState("");
  const [cartonCount, setCartonCount] = useState("10");
  const [cartonBusy, setCartonBusy] = useState(false);
  const [cartonError, setCartonError] = useState<string | null>(null);
  const [generatedCodes, setGeneratedCodes] = useState<string[] | null>(null);
  const [codesCopied, setCodesCopied] = useState(false);
  const tx = useTx();

  const loadProducts = useCallback(async () => {
    try {
      const res = await apiRequest<{ products: ProductSheet[] }>(
        `/api/products?cooperative=${myAddress}`,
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

  useEffect(() => {
    if (!cartonProduct && products.length > 0) setCartonProduct(products[0].content_hash);
  }, [products, cartonProduct]);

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
    setCodesCopied(false);
    tx.reset();
    try {
      const res = await apiRequest<{ codes: string[]; hashes: string[] }>(
        "/api/codes/generate",
        { method: "POST", body: { count } },
      );
      const hash = await tx.send({
        functionName: "createCarton",
        args: [cartonProduct, res.hashes],
      });
      if (hash) {
        setGeneratedCodes(res.codes);
        await refresh();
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

  const myCartons = (data?.cartons ?? []).filter(
    (c) => isSameAddress(c.origin, myAddress) || isSameAddress(c.owner, myAddress),
  );
  const myOrders = (data?.orders ?? []).filter(
    (o) => isSameAddress(o.sender, myAddress) || isSameAddress(o.origin, myAddress),
  );

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm uppercase tracking-[0.2em] opacity-60">Tableau de bord coopérative</p>
        <h1 className="font-serif text-3xl font-semibold">{actor.business_name}</h1>
        <p className="mt-1 text-sm opacity-75">
          {actor.public_id} · Portefeuille {shortHex(myAddress)}
        </p>
      </div>

      <Card>
        <SectionTitle hint="Le portefeuille connecté doit être celui lié à ce compte.">
          Portefeuille MetaMask
        </SectionTitle>
        <ConnectWallet expectedAddress={myAddress} />
      </Card>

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
            {products.length === 0 ? (
              <EmptyState>Aucune fiche produit pour le moment.</EmptyState>
            ) : (
              <ul className="space-y-2">
                {products.map((p) => (
                  <li
                    key={p.id}
                    className="rounded-xl border border-[#0B1F1A]/10 p-3 text-sm dark:border-[#F2E9D8]/10"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-medium">{p.name}</span>
                      <span className="text-xs opacity-60">{formatDate(p.created_at)}</span>
                    </div>
                    <p className="text-xs opacity-75">
                      Origine : {p.origin}
                      {p.description ? ` · ${p.description}` : ""}
                    </p>
                    <p className="mt-1 break-all font-mono text-[11px] opacity-60">
                      {p.content_hash}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </section>

      <section>
        <SectionTitle hint="Les codes sont générés par le backend, affichés une seule fois, jamais stockés ni journalisés. Seuls leurs hashes vont on-chain.">
          Créer un carton
        </SectionTitle>
        <Card className="space-y-3">
          {products.length === 0 ? (
            <Notice tone="warning">Créez d'abord une fiche produit.</Notice>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Fiche produit">
                  <Select
                    value={cartonProduct}
                    onChange={(e) => setCartonProduct(e.target.value)}
                  >
                    {products.map((p) => (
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
        <Modal
          title="Codes à imprimer — affichés une seule fois"
          onClose={() => {
            setGeneratedCodes(null);
            setCodesCopied(false);
          }}
        >
          <div className="space-y-3">
            <Notice tone="warning">
              Copiez ou imprimez ces codes maintenant. Ils ne sont pas enregistrés et ne seront
              plus jamais affichés. Un code perdu = annuler le carton et en créer un nouveau.
            </Notice>
            <ol className="grid gap-2 sm:grid-cols-2">
              {generatedCodes.map((code) => (
                <li
                  key={code}
                  className="rounded-lg border border-[#0B1F1A]/15 bg-white/70 px-3 py-2 font-mono text-sm tracking-wider"
                >
                  {code}
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button onClick={copyCodes}>{codesCopied ? "Copiés ✓" : "Copier tous les codes"}</Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setGeneratedCodes(null);
                  setCodesCopied(false);
                }}
              >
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
        Rôle : {ROLE_LABEL[actor.role]} · Statut : {actor.status}
      </p>
    </div>
  );
}
