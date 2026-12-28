<img src="frontend/public/logo.svg" alt="Logo Traçabilité : une noix d'argan au trait" width="72" height="72" align="right" />

# Traçabilité — du carnet de la coopérative à la boutique

Plateforme de traçabilité d'une chaîne d'approvisionnement. Une coopérative enregistre ses
produits et ses cartons. Un transporteur fait voyager les cartons jusqu'à un vendeur. Un
vendeur reçoit, ouvre et vend les unités. Chaque visiteur peut vérifier une unité par QR
code ou en tapant son code, sans compte.

Contrat intelligent Solidity (Foundry), backend Rust (Axum, SQLx, PostgreSQL, Alloy) et
frontend React (TypeScript, Vite, Tailwind CSS, wagmi + viem, Motion). Interface en français.
Les acteurs signent eux-mêmes leurs transactions dans MetaMask : le backend ne détient aucune
clé privée.

Le rendu suit la direction « Le carnet » : papier clair, encre brune, un seul accent rouge
safran, histoire d'une bouteille d'huile d'argan marquée **Exemple** (données fictives).

Documents utiles : `docs/SPEC.md` (cahier des charges), `docs/DECISIONS.md` (choix et versions),
`docs/PROGRESS.md` (état d'avancement), `docs/SECURITY.md` (revue de sécurité),
`docs/CREDITS.md` (crédits et licences des images et composants),
`docs/DESIGN_DIRECTIONS.md` (diagnostic et directions visuelles),
`docs/TEST_GUIDE.md` (test manuel pas à pas), `docs/RESULTS.md` (preuves automatisées),
`docs/DEPLOY_SEPOLIA.md` (étapes Sepolia, non exécutées).

## Comment ça marche

```mermaid
flowchart LR
    subgraph Navigateur
        UI["Frontend React (Vite)<br/>/ , /verifier , espaces acteurs"]
        MM["MetaMask<br/>(signe les transactions)"]
    end
    subgraph Serveur["Backend Rust (Axum)"]
        API["API HTTP<br/>auth Google, portefeuille,<br/>produits, vérification, admin"]
        IDX["Indexeur<br/>lit les événements History"]
        VM["POST /api/verify<br/>(60 s par IP)"]
    end
    subgraph Donnees["PostgreSQL"]
        PG[("users, sessions,<br/>actor_requests, chain_events,<br/>alerts, reports, ...")]
    end
    subgraph Chaine["Anvil (chain id 31337)"]
        TC["Contrat Traceability<br/>état, rôles, événements"]
    end
    GOOG["Google Identity Services<br/>(jeton ID RS256)"]

    UI -->|"HTTPS/JSON, cookie sid + X-CSRF-Token"| API
    UI -->|"lectures viem"| TC
    UI -->|"transactions signées"| MM
    MM -->|"eth_sendRawTransaction"| TC
    UI -->|"jeton ID Google"| API
    API -->|"vérifie le jeton"| GOOG
    API -->|"lit units() et cartons()"| TC
    API --> PG
    IDX -->|"eth_getLogs History"| TC
    IDX -->|"INSERT ... ON CONFLICT DO NOTHING"| PG
    VM -->|"lit l'état courant"| TC
    VM --> PG
```

Le contrat est la source de vérité. Le backend lit toujours l'état courant (`units`,
`cartons`) sur la chaîne pour vérifier une unité ; l'historique vient des événements `History`
indexés dans PostgreSQL. L'indexeur reprend après un redémarrage et ignore les doublons
(`UNIQUE (tx_hash, log_index)`).

## Le parcours d'un carton

```mermaid
sequenceDiagram
    autonumber
    participant C as Coopérative
    participant S as Vendeur (acheteur)
    participant T as Transporteur
    participant B as Backend
    participant Ch as Contrat Traceability
    participant V as Visiteur

    C->>B: POST /api/codes/generate {count}
    B-->>C: codes en clair (une fois) + hashes
    C->>Ch: createCarton(productHash, unitHashes)
    Note over Ch: états : carton InStock, unités exists=true
    S->>Ch: createOrder(sender, transporter, quantity)
    C->>Ch: acceptOrder(orderId, cartonIds)
    Note over Ch: cartons Reserved, ordre Accepted
    C->>Ch: releaseToTransporter(orderId)
    Note over Ch: ordre ReadyForPickup
    T->>Ch: confirmPickup(orderId)
    Note over Ch: ordre et cartons InTransit
    T->>Ch: addStep(orderId, stepType, place)
    T->>Ch: confirmDelivery(orderId)
    Note over Ch: ordre AwaitingReception
    S->>Ch: confirmReception(orderId)
    Note over Ch: cartons InStock, activated=true,<br/>propriétaire = acheteur
    S->>Ch: openCarton(cartonId)
    Note over Ch: carton Opened, unités au vendeur
    S->>Ch: markSold(codeHash)
    V->>B: POST /api/verify {code, scan_id}
    B->>Ch: units(keccak256(code)) puis cartons(id)
    B-->>V: résultat + historique indexé
```

Un litige (`reportProblem` par le vendeur, le transporteur ou le fournisseur) met l'ordre en
`Disputed` et les cartons en `Blocked`. La coopérative d'origine le résout avec
`resolveProblem(orderId, resume)`. Si une partie est retirée, l'administrateur peut annuler
l'ordre bloqué avec `forceCancelOrder(orderId)`.

## États

```mermaid
stateDiagram-v2
    direction LR
    state "Ordre" as O {
        Requested --> Accepted: acceptOrder
        Requested --> Rejected: rejectOrder
        Requested --> Cancelled: cancelOrder
        Accepted --> ReadyForPickup: releaseToTransporter
        Accepted --> Cancelled: declineTransport
        ReadyForPickup --> Cancelled: declineTransport
        ReadyForPickup --> InTransit: confirmPickup
        InTransit --> AwaitingReception: confirmDelivery
        ReadyForPickup --> Disputed: reportProblem
        InTransit --> Disputed: reportProblem
        AwaitingReception --> Disputed: reportProblem
        Disputed --> ReadyForPickup: resolveProblem(resume)
        Disputed --> InTransit: resolveProblem(resume)
        Disputed --> AwaitingReception: resolveProblem(resume)
        Disputed --> Cancelled: resolveProblem(false)
        Requested --> Cancelled: forceCancelOrder
        Accepted --> Cancelled: forceCancelOrder
        ReadyForPickup --> Cancelled: forceCancelOrder
        InTransit --> Cancelled: forceCancelOrder
        AwaitingReception --> Cancelled: forceCancelOrder
        Disputed --> Cancelled: forceCancelOrder
        AwaitingReception --> Completed: confirmReception
    }
```

États d'un carton : `InStock`, `Reserved`, `InTransit`, `Opened`, `Blocked`, `Cancelled`.
États d'une unité après ouverture du carton : offerte (`offeredTo`), acceptée
(`acceptUnit`), vendue (`markSold`, irréversible). Le contrat ne supprime jamais rien.

## Base de données

Le schéma réel (migrations `backend/migrations/`) :

```mermaid
erDiagram
    users {
        uuid id PK
        text google_sub UK
        text email UK
        text name
        text wallet_address UK
        timestamptz created_at
        timestamptz updated_at
    }
    sessions {
        bytea token_hash PK
        uuid user_id FK
        text csrf_token
        timestamptz expires_at
    }
    wallet_nonces {
        bigint id PK
        uuid user_id FK
        text address
        text nonce UK
        text message
        timestamptz expires_at
        timestamptz used_at
    }
    actor_requests {
        bigint id PK
        uuid user_id FK,UK
        text role
        text business_name
        text wallet_address
        text status
        text public_id UK
        text tx_hash
    }
    public_id_counters {
        text prefix PK
        int last_value
    }
    indexer_state {
        int id PK
        bigint last_block
    }
    chain_events {
        bigint id PK
        bigint block_number
        text tx_hash
        int log_index
        text carton_id
        text order_id
        text code_hash
        text action
        text actor
        bigint event_timestamp
        text data
    }
    used_tx_hashes {
        text tx_hash PK
        bigint actor_request_id FK
        text action
    }
    unit_verifications {
        text code_hash PK
        bigint count
    }
    verification_scans {
        text code_hash PK
        text scan_id PK
    }
    alerts {
        bigint id PK
        text code_hash
        bigint carton_id
        text cooperative_address
        text kind
    }
    product_sheets {
        bigint id PK
        text cooperative_address
        text name
        text description
        text origin
        text content_hash
    }
    saved_products {
        bigint id PK
        uuid user_id FK
        text code_hash
        bigint carton_id
    }
    reports {
        bigint id PK
        uuid user_id FK
        text code_hash
        bigint carton_id
        text cooperative_address
        text message
    }
    users ||--o{ sessions : "user_id"
    users ||--o{ wallet_nonces : "user_id"
    users ||--o| actor_requests : "user_id"
    users ||--o{ saved_products : "user_id"
    users |o--o{ reports : "user_id"
    actor_requests ||--o{ used_tx_hashes : "actor_request_id"
```

Points à retenir : un portefeuille n'est lié qu'à un compte (`users.wallet_address UNIQUE`) ;
un portefeuille n'a qu'un seul rôle actif (index unique partiel
`actor_requests(wallet_address) WHERE status <> 'rejected'`) ; les codes des unités ne sont
jamais stockés, seuls leurs hashes `keccak256` le sont ; `scan_id` est stocké haché en
SHA-256.

## Prérequis

- Foundry (forge, anvil, cast) 1.11.0 — `export PATH="$HOME/.foundry/bin:$PATH"`
- Rust / cargo 1.97.1
- Node 22 et npm 10
- PostgreSQL 18

## 1. Démarrage rapide (développement local)

```bash
cp .env.example .env   # remplit seulement GOOGLE_CLIENT_ID et ADMIN_EMAIL
bash scripts/dev.sh
```

`scripts/dev.sh` vérifie les outils et `.env`, démarre PostgreSQL (grappe locale dans
`.dev/pgdata`), démarre Anvil (état dans `.dev/anvil-state.json`), déploie le contrat au
premier lancement, transmet l'adresse du contrat au backend et au frontend, démarre les deux,
et arrête tout proprement sur `Ctrl+C`. Les données (base, chaîne, contrat) sont conservées
entre deux lancements. `bash scripts/reset.sh` repart de zéro après confirmation (`yes`).

Ouvrir http://localhost:5173. `/` affiche la page d'accueil, `/verifier` la vérification
publique, « Espace acteur » ouvre la connexion Google.

Les étapes du test manuel (comptes, clics, résultats attendus) sont dans
`docs/TEST_GUIDE.md` (français).

Lancement manuel (sans `dev.sh`) : `cd contracts && forge build`, `cd backend && cargo build`,
`cd frontend && npm ci`. Le backend lit `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAIL`,
`APP_ENV`, `RPC_URL`, `CHAIN_ID`, `CONTRACT_ADDRESS`, `SITE_URL`, `PORT`, `COOKIE_SECURE`,
`GOOGLE_JWKS_URL`, `VERIFY_SOLD_THRESHOLD`, `VERIFY_ANY_THRESHOLD`, `VERIFY_RATE_LIMIT`,
`INDEXER_*`. Le frontend lit `VITE_API_URL`, `VITE_RPC_URL`, `VITE_CHAIN_ID`,
`VITE_CONTRACT_ADDRESS`, `VITE_GOOGLE_CLIENT_ID`, `VITE_SITE_URL`. La liste complète pour la
production est dans `docs/DEPLOY_SEPOLIA.md`.

Le mode production est le défaut (échec fermé) : si `APP_ENV` est absent ou vide, le backend
refuse toute `GOOGLE_JWKS_URL` autre que l'URL Google officielle. En local, `.env.example`
définit `APP_ENV=development`.

## 2. Comptes de test et scripts

### Connexion par mot de passe (hors mode démo)

- La page « Espace acteur » propose « Se connecter » et « Créer un compte » (nom, e-mail,
  mot de passe d'au moins 10 caractères). Les mots de passe sont hachés avec Argon2id ; les
  sessions et le CSRF sont les mêmes que pour Google. Un compte créé est un client simple.
- `GOOGLE_CLIENT_ID` est optionnel : vide, le bouton Google est masqué et tout fonctionne
  avec les mots de passe. Un compte mot de passe et un compte Google ne sont jamais fusionnés
  automatiquement (message clair dans les deux sens).
- L'administrateur n'est jamais créé par la page d'inscription (`ADMIN_EMAIL` y est refusé).
  Depuis le terminal : `bash scripts/create-admin.sh` (mot de passe saisi masqué, ou
  `--password-stdin` pour un script). Pour changer un mot de passe :
  `bash scripts/reset-password.sh email@example.com` (déconnecte toutes les sessions).
- `bash scripts/seed-real.sh` remplit la base normale (aucun bandeau ni panneau démo) :
  crée l'admin avec `create-admin.sh`, 2 coopératives, 2 transporteurs, 2 vendeurs et
  2 clients avec des e-mails `@example.com`, 4 produits (huile d'argan, safran, miel, huile
  d'olive), des cartons et des ordres dans tous les états, 2 unités vendues, un litige, et
  vérifie les codes. Tout passe par la vraie API et de vraies transactions Anvil. Il écrit
  `.dev/ACCOUNTS.md` (ignoré par git) : e-mails, mots de passe aléatoires, rôles, comptes
  Anvil à importer dans MetaMask et codes avec résultat attendu.

Comptes Anvil par défaut (clés publiques locales, jamais pour Sepolia) :

| Rôle | Compte Anvil | Adresse | Email de démo |
|---|---|---|---|
| Admin / propriétaire du contrat | 0 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | `ADMIN_EMAIL` |
| Coopérative (COOP-001) | 1 | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `coop@trace.local` |
| Transporteur (TRN-001) | 2 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `transporter@trace.local` |
| Vendeur (SEL-001) | 3 | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | `seller@trace.local` |

- `scripts/seed.sh` attribue les rôles sur la chaîne depuis la clé admin et insère les acteurs
  approuvés et une fiche produit dans PostgreSQL. Surcharger les emails avec
  `DEMO_COOP_EMAIL`, `DEMO_TRANSPORTER_EMAIL`, `DEMO_SELLER_EMAIL`.
- `scripts/demo.sh` déroule le parcours complet sur la chaîne (carton de 2 unités, commande,
  acceptation, libération, enlèvement, étape logistique, livraison, réception, ouverture,
  vente) et affiche chaque hash de transaction ; avec `BACKEND_URL`, il vérifie aussi le code
  vendu par `POST /api/verify` et attend `SOLD`.
- `scripts/e2e-anvil.sh` part d'une chaîne neuve sur des ports temporaires : déploiement,
  backend avec indexeur rapide, seed, démo, refus (mauvais portefeuille, étape sautée, faux
  code, carton annulé) et comparaison indexeur / chaîne. Il faut une base vide :

```bash
createdb -h 127.0.0.1 -p 55432 -U postgres trace_e2e
DATABASE_URL=postgres://postgres@127.0.0.1:55432/trace_e2e RPC_PORT=18545 API_PORT=18080 \
  bash scripts/e2e-anvil.sh
```

- `scripts/e2e-ui.sh` lance les tests navigateur Playwright sur une chaîne Anvil neuve, une
  base de test, le vrai backend et le serveur Vite. Un portefeuille local simulé (injecté
  comme `window.ethereum`) remplace MetaMask et un JWKS local signe les jetons Google de test
  (aucun contournement de connexion dans le code de production). Il couvre inscription des
  trois rôles, approbation admin, produit, carton, commande, transport, réception, vente et
  vérification publique, plus faux code, mauvais portefeuille, transaction refusée et caméra
  refusée. Il faut une base VIDE :

```bash
cd frontend && npx playwright install chromium && cd ..
createdb -h 127.0.0.1 -p 55432 -U postgres trace_ui
DATABASE_URL=postgres://postgres@127.0.0.1:55432/trace_ui bash scripts/e2e-ui.sh
```

  Les captures (360 px et bureau, clair et sombre) sont écrites dans `docs/screenshots/`
  (ignoré par git). Les captures de référence sont dans `docs/images/`.

- `scripts/demo-mode.sh` lance un **MODE DÉMO** local complet, sans Google Client ID et sans
  MetaMask : base PostgreSQL, Anvil, contrat, JWKS de test, signeur de jetons local
  (127.0.0.1 seulement), backend inchangé et frontend avec panneau « Démo ». Tout est stocké
  dans `.demo/` (ports 5174, 8081, 8546, 55433) ; `.dev/` et `.env` ne sont pas touchés.
  Le seed crée 13 comptes `@demo.test` et des données fictives par la vraie API et de vraies
  transactions, puis écrit `.demo/CODES.html` (codes, QR, résultat attendu).
  Refus si `APP_ENV=production` ou si l'identifiant de chaîne n'est pas 31337.

```bash
bash scripts/demo-mode.sh            # démarre et remplit les données
bash scripts/demo-mode.sh --reset    # repart de zéro
```

  Guide pas à pas (10 minutes, en français) : [`docs/DEMO_GUIDE.md`](docs/DEMO_GUIDE.md).
  Parcours guidé automatisé (optionnel, sur un mode démo frais) :

```bash
cd frontend && E2E_DEMO_URL=http://localhost:5174 npx playwright test demo.spec.ts
```

  Le test `e2e/prod-build.spec.ts` reconstruit le frontend sans mode démo et vérifie que
  `dist/` ne contient ni panneau Démo, ni clé de test, ni portefeuille de test.

## 3. Tests

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cd contracts && forge test
cd ../backend && DATABASE_URL=postgres://postgres@127.0.0.1:55432/traceability cargo test
cd ../frontend && npm run build
```

Attendu : 195 tests Foundry, 64 tests backend (17 unitaires + 17 api + 10 passwords + 10 phase3
+ 4 phase4 + 6 phase5), build frontend sans erreur (avertissement de taille de chunk Vite
seulement), et 10 tests Playwright avec `scripts/e2e-ui.sh` (dont le test du build de production ;
les 5 tests du mode démo sont ignorés sans `E2E_DEMO_URL`). Les tests `password-login.spec.ts`
se lancent avec `E2E_REAL_ACCOUNTS=.dev/seed-real-accounts.json` après `bash scripts/seed-real.sh`.
Le guide professeur `docs/GUIDE_PROF.md` est vérifié de bout en bout par `scripts/e2e-guide.sh`
(site normal isolé, base vide, seed réel, Playwright `frontend/e2e/prof-guide.spec.ts`).

## 4. Structure

```text
contracts/  Traceability.sol, tests Foundry, vecteur de hash partagé
backend/    API Axum, migrations SQLx, auth Google, liaison de portefeuille, indexeur, vérifieur
frontend/   React : accueil, vérifieur, connexion/inscription, admin et tableaux de bord
frontend/e2e/  tests Playwright, faux portefeuille, faux script Google, serveur JWKS de test
frontend/public/  logo.svg (création du projet) et photos réelles créditées
docs/       SPEC, PROGRESS, DECISIONS, SECURITY, CREDITS, DESIGN_DIRECTIONS, DEPLOY_SEPOLIA,
            TEST_GUIDE, DEMO_GUIDE, RESULTS, images/, mockups/, screenshots/
scripts/    dev.sh, reset.sh, seed.sh, demo.sh, e2e-anvil.sh, e2e-ui.sh, demo-mode.sh, demo/
```

## 5. Sécurité et limites

- Le backend ne détient aucune clé privée. Les acteurs signent dans MetaMask ; l'admin aussi
  (approbation, suspension, réactivation, annulation forcée).
- Les jetons Google sont vérifiés côté serveur (RS256, aud, iss, exp, email vérifié). Les
  sessions sont des jetons aléatoires stockés hachés, en cookie HttpOnly, SameSite=Lax,
  Secure par défaut. CSRF par en-tête `X-CSRF-Token`.
- Les codes d'unité sont 16 octets aléatoires en Crockford Base32 (26 caractères), affichés
  une seule fois, jamais stockés ni journalisés ; seuls leurs hashes `keccak256` vont sur la
  chaîne et en base.
- La chaîne ne prouve pas que le produit physique est authentique : un code prouve qu'une
  unité a été enregistrée et son parcours, pas le contenu de la bouteille.
- Détail complet des règles, des findings et des limites : `docs/SECURITY.md`.

## 6. Crédits

- Logo : création originale du projet (`frontend/public/logo.svg`).
- Photos réelles : Wikimedia Commons, licence CC BY-SA 4.0, auteur Catalin Dordea
  (« Argan Oil Cooperative 01 » et « 02 »). Crédits visibles sur la page d'accueil et dans
  `docs/CREDITS.md`.
- Polices : Newsreader, Work Sans, IBM Plex Mono et Caveat (Google Fonts, SIL OFL 1.1).
- Composant modal : transitions.dev, licence MIT (`docs/CREDITS.md`).
