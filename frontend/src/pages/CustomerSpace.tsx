import { useCallback, useEffect, useState } from "react";
import { apiRequest, describeError, formatDate, type MeResponse, type SavedProduct } from "../api";
import { motion, useReducedMotion } from "motion/react";
import { Button, Card, EmptyState, Notice, SectionTitle, Spinner, shortHex } from "../ui";
import { MotionLink } from "../components/Motion";

export function CustomerSpace({
  me,
  onStartOnboarding,
}: {
  me: MeResponse;
  onStartOnboarding: () => void;
}) {
  const reduce = useReducedMotion();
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
        <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">Espace client</p>
        <h1 className="mt-1 font-serif text-[2.1rem] font-semibold leading-tight tracking-[-0.015em] sm:text-4xl">
          Bonjour {me.user.name ?? me.user.email}
        </h1>
        <p className="mt-1 text-sm text-soft">
          Retrouvez ici les produits que vous avez enregistrés après vérification.
        </p>
      </div>

      <Card className="space-y-3">
        <SectionTitle hint="La vérification publique ne demande aucun compte. Connectez-vous pour enregistrer un produit vérifié.">
          Vérifier un produit
        </SectionTitle>
        <MotionLink
          href="/verifier"
          className="btn-primary inline-flex min-h-11 items-center justify-center border-2 border-ink bg-ink px-5 py-2 text-sm font-medium text-paper"
        >
          Ouvrir la page de vérification
        </MotionLink>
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
            {items.map((item, index) => (
              <motion.li
                key={item.id}
                initial={reduce ? undefined : { opacity: 0, y: 12 }}
                animate={reduce ? undefined : { opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: Math.min(index, 8) * 0.06, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-2xl border border-ink/15 bg-card p-3 text-sm shadow-[0_12px_26px_-22px_rgba(31,28,24,0.5)]"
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
              </motion.li>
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
        <Button onClick={onStartOnboarding}>
          S'identifier comme coopérative, transporteur ou vendeur
        </Button>
      </Card>
    </div>
  );
}
