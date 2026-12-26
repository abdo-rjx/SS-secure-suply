# Résultats des tests automatisés

Date : 26 décembre 2026. Projet : plateforme de traçabilité (voir `docs/SPEC.md`).

## État de la configuration

- `GOOGLE_CLIENT_ID` est vide dans `.env`. Aucune valeur n'a été inventée et aucun
  contournement de connexion n'a été ajouté au code de production.
- `ADMIN_EMAIL` est rempli dans `.env`. Le fichier `.env` est ignoré par git.
- L'application n'a donc pas été lancée avec une vraie connexion Google dans ce cadre.

## Résultats des tests

Toutes les commandes ont été lancées dans le dossier du projet, avec une base
PostgreSQL temporaire vide pour les tests.

| Test | Commande | Résultat |
|---|---|---|
| Contrat (Foundry) | `cd contracts && forge test` | **193 tests réussis, 0 échec** |
| Backend (Rust) | `DATABASE_URL=... cargo test` | **46 tests réussis, 0 échec** (11 unitaires + 17 api + 9 phase3 + 4 phase4 + 5 phase5) |
| Build frontend | `cd frontend && npm run build` | **réussi** (seul un avertissement de taille de chunk Vite) |
| E2E chaîne + backend | `scripts/e2e-anvil.sh` | **E2E PASSED** : parcours complet, 4 refus (mauvais portefeuille, étape sautée, faux code `UNKNOWN`, carton annulé `CANCELLED`), indexeur = chaîne : 18 événements = 18 lignes |
| E2E navigateur (Playwright) | `scripts/e2e-ui.sh` | **9 tests réussis sur 9** (1,1 min), 72 captures d'écran générées |

Détail des 9 tests Playwright (`frontend/e2e/flow.spec.ts`) :

1. Page d'accueil visiteur.
2. Page de connexion ouverte depuis l'accueil.
3. Connexion Google client (simulée) vers l'espace client.
4. Inscription : liaison de portefeuille, demande de rôle, statut en attente.
5. Admin approuve les trois demandes via MetaMask (simulé).
6. Coopérative crée un produit et un carton ; mauvais portefeuille et transaction rejetée refusés.
7. Le vendeur commande, la coopérative accepte et libère, le transporteur enlève, ajoute une étape et livre.
8. Le vendeur confirme la réception, ouvre le carton et vend une unité.
9. Vérification publique : faux code, unité vendue, fragment QR et caméra refusée.

## Les 5 fonctionnalités demandées et leurs preuves

Les fonctionnalités demandées par `docs/SPEC.md` : enregistrement de produit, changement
de propriétaire, étapes logistiques, historique complet, vérification publique.

### 1. Enregistrement de produit

- Contrat : test `createCarton` (1 à 10 unités, hashs uniques) dans `contracts/test/ActorCarton.t.sol`.
- Backend : `POST /api/products` crée une fiche avec hash de contenu et version
  (`backend/tests/phase4.rs`), codes générés et renvoyés une seule fois (`backend/tests/phase3.rs`).
- Interface : test Playwright n° 6 (« cooperative creates a product and a carton ») ;
  captures `docs/images/carton-codes-modal-1440-light.png`.
- Préuve en ligne de commande (e2e-anvil) : 18 événements de chaîne indexés, dont la création
  du carton.

### 2. Changement de propriétaire

- Contrat : `confirmReception` (le vendeur devient propriétaire du carton) et
  `offerUnit` / `cancelOffer` / `acceptUnit` (cession d'unité en deux étapes), testés dans
  `contracts/test/Order.t.sol` et `contracts/test/Unit.t.sol`.
- Le propriétaire ne change que lorsque le receveur confirme (revue `docs/SECURITY.md`).
- Interface : tests Playwright n° 7 et 8 (réception puis ouverture et vente d'unité) ;
  capture `docs/images/seller-dashboard-open-1440-light.png`.
- E2E chaîne : la vérification de l'unité vendue montre le détenteur `SEL-001`
  (`scripts/e2e-anvil.sh`, « result SOLD with unit history »).

### 3. Étapes logistiques

- Contrat : `releaseToTransporter`, `confirmPickup`, `addStep` (lieu max 64 octets),
  `confirmDelivery`, testés dans `contracts/test/Order.t.sol`.
- Refus d'étape sautée : `confirmDelivery` avant enlèvement est refusé par le contrat
  (test Foundry + `scripts/e2e-anvil.sh` « skipped step refused »).
- Interface : test Playwright n° 7 (enlèvement, étape `Transport` / `Port de Casablanca`,
  livraison) ; captures `docs/images/transporter-dashboard-1440-light.png` et
  `docs/images/cooperative-with-order-1440-light.png`.

### 4. Historique complet

- Contrat : chaque changement d'état émet un événement `History` ; indexeur idempotent et
  reprise après redémarrage (`backend/tests/phase3.rs`).
- E2E chaîne : 18 événements sur la chaîne = 18 lignes dans `chain_events`.
- Interface : test Playwright n° 9 et étape 11 du guide ; la page `/verifier` affiche la
  chronologie verticale complète (création, réservation, transit, étape, réception, vente).
  Capture `docs/images/verifier-sold-1440-light.png`.

### 5. Vérification publique

- Backend : `POST /api/verify` sans connexion, ordre des résultats `UNKNOWN`, `CANCELLED`,
  `BLOCKED`, `NOT_ACTIVATED`, `SOLD`, `ORIGINAL`, limitation de débit 429, alerte
  anti-copie (`backend/tests/phase3.rs`, `backend/tests/phase5.rs`).
- Refus : faux code → `UNKNOWN` et carton annulé → `CANCELLED` (`scripts/e2e-anvil.sh`).
- Interface : test Playwright n° 9 (faux code, unité vendue, code retiré de la barre
  d'adresse, caméra refusée avec saisie manuelle) ; captures
  `docs/images/verifier-unknown-1440-light.png`, `docs/images/verifier-sold-1440-light.png`,
  `docs/images/verifier-camera-refused-1440-light.png`.

## Captures d'écran

Captures régénérées après la refonte visuelle (Direction A « Le carnet »). Les 24 captures principales sont dans `docs/images/`, en thème clair et sombre, en 1440 px
et 360 px de large : accueil, connexion, espace client, liaison de portefeuille,
inscription, statut en attente, administration, tableau de bord coopérative, fenêtre des
codes QR d'un carton, commande en cours, transporteur, vendeur (avant et après ouverture
du carton), vérification (vide, inconnue, vendue, caméra refusée).

## Ce qui n'a pas été testé à la main

- **Connexion Google réelle** : non testée ici. Les tests Playwright remplacent Google par
  un jeton signé localement et une clé de test ; la connexion avec un vrai compte Google
  et un vrai identifiant client reste à faire par vous.
- **MetaMask réel** : non testé ici. Les tests Playwright simulent le portefeuille et
  signent avec les clés de test Anvil ; l'extension MetaMask réelle (réseau Anvil,
  comptes importés, signature des transactions) reste à faire par vous.
- **Caméra réelle** : non testée ici. Seul le cas « caméra refusée » est testé ; le scan
  d'un vrai QR code avec une vraie caméra reste à faire par vous.
- **Parcours manuel complet** : décrit dans `docs/TEST_GUIDE.md`, à faire avec un
  `GOOGLE_CLIENT_ID` réel.

Tant que ces trois points ne sont pas faits à la main, la validation finale de
`docs/SPEC.md` section 9 n'est pas démontrée dans un vrai navigateur avec Google et
MetaMask réels.
