import { useCallback, useEffect, useState } from "react";
import { apiRequest, describeError, formatDate, type MeResponse, type SavedProduct } from "../api";
import { Button, Card, EmptyState, Notice, SectionTitle, Spinner, shortHex } from "../ui";

export function CustomerSpace({
  me,
  onStartOnboarding,
}: {
  me: MeResponse;
  onStartOnboarding: () => void;
}) {
  const [items, setItems] = useState<SavedProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: SavedProduct[] }>("/api/customer/saved");
      setItems(res.items);
      setError(null);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="rise-in space-y-6">
      <div>
        <p className="text-sm uppercase tracking-[0.2em] opacity-60">Espace client</p>
        <h1 className="font-serif text-3xl font-semibold">
          Bonjour {me.user.name ?? me.user.email}
        </h1>
        <p className="mt-1 text-sm opacity-75">
          Retrouvez ici les produits que vous avez enregistrés après vérification.
        </p>
      </div>

      <Card className="space-y-3">
        <SectionTitle hint="La vérification publique ne demande aucun compte. Connectez-vous pour enregistrer un produit vérifié.">
          Vérifier un produit
        </SectionTitle>
        <a
          href="/verifier"
          className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[#0B1F1A] px-4 py-2 text-sm font-medium text-[#F2E9D8] hover:bg-[#14352c] dark:bg-[#D9A441] dark:text-[#0B1F1A]"
        >
          Ouvrir la page de vérification
        </a>
      </Card>

      <section>
        <SectionTitle hint="Un produit enregistré garde le hash de son code. Le code secret n'est jamais stocké.">
          Mes produits enregistrés
        </SectionTitle>
        {loading ? (
          <Spinner label="Chargement de vos produits…" />
        ) : error ? (
          <div className="space-y-2">
            <Notice tone="error">{error}</Notice>
            <Button variant="secondary" onClick={load}>
              Réessayer
            </Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState>
            Aucun produit enregistré. Vérifiez un code sur la page publique, puis cliquez sur
            « Enregistrer ce produit ».
          </EmptyState>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-[#0B1F1A]/10 bg-white/60 p-3 text-sm dark:border-[#F2E9D8]/10 dark:bg-white/5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {item.carton_id ? `Carton #${item.carton_id}` : "Produit vérifié"}
                  </span>
                  <span className="text-xs opacity-60">{formatDate(item.created_at)}</span>
                </div>
                <p className="mt-1 break-all font-mono text-[11px] opacity-70">
                  Hash du code : {shortHex(item.code_hash, 10)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Card className="space-y-3">
        <SectionTitle hint="Vous voulez gérer des produits, transporter ou vendre ?">
          Vous êtes une coopérative, un transporteur ou un vendeur ?
        </SectionTitle>
        <p className="text-sm opacity-80">
          Créez un dossier d'acteur : liez votre portefeuille MetaMask, signez le message, puis
          attendez l'approbation de l'administrateur.
        </p>
        <Button onClick={onStartOnboarding}>Inscrire mon activité</Button>
      </Card>
    </div>
  );
}
