# Guide de démonstration — MODE DÉMO (10 minutes)

Démonstration locale pour le professeur : comptes fictifs, données fictives, aucun compte Google,
aucun MetaMask, aucun déploiement. Toutes les données sont créées par la vraie API et par de
vraies transactions sur la chaîne locale Anvil. Le backend n'a aucune route spéciale.

> **MODE DÉMO — données fictives.** Tous les emails finissent par `@demo.test`. Les comptes
> historiques contiennent « démo » dans leur nom ; les nouveaux acteurs (Coopérative Tafdna,
> Coopérative Aït Baamrane, Atlas Fret Express, Souss Logistique, Boutique Argana, Maison des
> Épices) ont des noms qui ressemblent à de vrais noms, mais ils sont eux aussi 100 % fictifs.

## 1. Avant de commencer (30 s)

```bash
bash scripts/demo-mode.sh            # démarre tout et remplit les données (une seule fois)
bash scripts/demo-mode.sh --reset    # repart de zéro (.demo/ est effacé, .dev/ et .env intacts)
```

- Application : <http://localhost:5174>
- Comptes et liens directs (connexion en un clic + liens de vérification) : `.demo/LIENS.html`
- Codes à tester (QR + résultat attendu) : `.demo/CODES.html` (généré par le seed, ignoré par git)
- Comptes : `.demo/demo-accounts.json` (généré par le seed)
- Guide : `docs/DEMO_GUIDE.md`

> Lien de connexion directe : `http://localhost:5174/?demo=<clé>` (par exemple `?demo=coop4`)
> connecte le compte et son portefeuille Anvil, comme un clic dans le panneau « Démo ». Tous les
> liens sont listés dans `.demo/LIENS.html`.
- Arrêt : `Ctrl+C` dans le terminal du script.

Le mode démo utilise ses propres ports (web 5174, API 8081, Anvil 8546, PostgreSQL 55433) et son
propre dossier `.demo/`. Le développement normal (`scripts/dev.sh`, ports 5173/8080/8545/55432,
`.dev/`) et le fichier `.env` ne sont jamais modifiés.

Le mode démo refuse de démarrer si `APP_ENV=production` ou si l'identifiant de chaîne n'est pas
31337 (Anvil local). Le signeur de jetons de test écoute uniquement sur `127.0.0.1`.

## 2. Les comptes (panneau « Démo »)

Sur toutes les pages, en bas à droite, le bouton **Démo** ouvre la liste des comptes.
Chaque ligne montre le **nom**, le **rôle** et l'**adresse courte** du portefeuille.
Un clic vous connecte comme cette personne **et** branche le portefeuille Anvil correspondant
(plus besoin de « Connecter MetaMask »). En haut de chaque page :

**MODE DÉMO — données fictives**

Chaque compte a aussi un **vrai mot de passe** (Argon2id) : bouton **Espace acteur** →
**Se connecter** → e-mail + mot de passe. Les mêmes informations sont dans `.demo/LIENS.html`
(colonne « Mot de passe ») et `.demo/demo-accounts.json`.

| Compte (nom affiché) | Rôle | Email | Mot de passe | Identifiant | Portefeuille |
| --- | --- | --- | --- | --- | --- |
| Admin démo | Administrateur | admin@demo.test | `DemoAdmin-2026` | — | 0xf39F…2266 |
| Coopérative Argan démo | Coopérative | coop1@demo.test | `DemoCoop1-2026` | COOP-001 | 0x7099…79C8 |
| Coopérative Safran démo | Coopérative | coop2@demo.test | `DemoCoop2-2026` | COOP-002 | 0x15d3…6A65 |
| Coopérative Miel démo | Coopérative | coop3@demo.test | `DemoCoop3-2026` | COOP-003 | 0x9965…A4dc |
| Transport Atlas démo | Transporteur | trn1@demo.test | `DemoTrn1-2026` | TRN-001 | 0x3C44…93BC |
| Transport Rapide démo | Transporteur | trn2@demo.test | `DemoTrn2-2026` | TRN-002 | 0x976E…0aa9 |
| Boutique Argan démo | Vendeur | sel1@demo.test | `DemoSel1-2026` | SEL-001 | 0x90F7…b906 |
| Boutique Épices démo | Vendeur | sel2@demo.test | `DemoSel2-2026` | SEL-002 | 0x14dC…9955 |
| Boutique Miel démo | Vendeur | sel3@demo.test | `DemoSel3-2026` | SEL-003 | 0x2361…1E8f |
| Boutique suspendue démo | Vendeur (suspendu) | sel-suspendu@demo.test | `DemoSel4-2026` | SEL-004 | 0xFABB…694a |
| Client Un démo | Client | client1@demo.test | `DemoClient1-2026` | — | 0xa0Ee…9720 |
| Client Deux démo | Client | client2@demo.test | `DemoClient2-2026` | — | 0xBcd4…4096 |
| Coopérative en attente démo | Coopérative (en attente) | coop-en-attente@demo.test | `DemoCoopAttente2026` | — | 0x71bE…5788 |
| Coopérative Tafdna | Coopérative | tafdna@demo.test | `TafdnaDemo-2026` | COOP-004 | 0x1Cbd…C9Ec |
| Coopérative Aït Baamrane | Coopérative | ait-baamrane@demo.test | `BaamraneDemo-2026` | COOP-005 | 0xdF3e…7097 |
| Atlas Fret Express | Transporteur | atlas-fret@demo.test | `AtlasFret-2026` | TRN-003 | 0xcd3B…ce71 |
| Souss Logistique | Transporteur | souss-logistique@demo.test | `SoussLogi-2026` | TRN-004 | 0x2546…Ec30 |
| Boutique Argana | Vendeur | argana@demo.test | `ArganaDemo-2026` | SEL-005 | 0xbDA5…197E |
| Maison des Épices | Vendeur | maison-epices@demo.test | `EpicesDemo-2026` | SEL-006 | 0xdD2F…44C0 |

Les adresses complètes sont dans `.demo/demo-accounts.json` et dans le panneau Démo.

## 3. Le parcours (8 minutes)

### Étape 1 — Accueil et bannière (30 s)

1. Ouvrez <http://localhost:5174>.
2. **Attendu :** la bannière « MODE DÉMO — données fictives » en haut, le bouton « Démo » en bas
   à droite, la page d'accueil publique (histoire 3D, registre en direct avec les vrais chiffres
   lus sur la chaîne : 16 ordres, 21 cartons).

### Étape 2 — Administrateur : demandes en attente et suspendues (1 min)

1. Cliquez **Démo**, puis **Admin démo**.
2. **Attendu :** « Demandes et contrat », le portefeuille admin est déjà connecté, la demande
   « Coopérative en attente démo » apparaît dans « En attente ».
3. Onglet **Suspendus** : « Boutique suspendue démo » (SEL-004) apparaît.
4. Onglet **Tous** : les 14 acteurs approuvés (COOP-001 à 005, TRN-001 à 004, SEL-001 à 003,
   SEL-005, SEL-006) et l'acteur suspendu. Le graphique « Ordres par état » montre les 9 états
   d'ordre. Les nouveaux acteurs (Coopérative Tafdna, Coopérative Aït Baamrane, Atlas Fret Express,
   Souss Logistique, Boutique Argana, Maison des Épices) ont aussi produits, cartons et commandes.

### Étape 3 — Coopérative Argan démo : produits, cartons, alertes (1 min)

1. Cliquez **Démo**, puis **Coopérative Argan démo**.
2. **Attendu :** le tableau de bord s'ouvre sans clic MetaMask (portefeuille 0x7099…79C8 déjà
   branché). Fiches produits : « Huile d'argan démo », « Huile d'olive démo », « Savon noir démo »
   et « Huile de figue de barbarie démo ».
3. Cartons : argan en stock, réservé, ouvert ; savon noir en stock ; figue de barbarie bloquée
   (litige) ; compteurs et graphiques.
4. Section **Signalements et alertes** :
   - **Signalements clients (1)** : « Code vu sur deux bouteilles différentes (signalement démo). »
   - **Alertes anti-copie (1)** : « Unité vendue vérifiée trop de fois ».

### Étape 4 — Transport Atlas démo : enlèvement réel (1 min)

1. Cliquez **Démo**, puis **Transport Atlas démo** (TRN-001).
2. **Attendu :** ordres actifs #5 (Prêt pour enlèvement), #7 (En attente de réception), #9
   (Litige). Un bouton « Confirmer l'enlèvement » sur l'ordre #5.
3. Cliquez **Confirmer l'enlèvement**, puis confirmez.
4. **Attendu :** le portefeuille de démo signe la vraie transaction : « Transaction confirmée
   on-chain. » et l'ordre #5 passe **En transit**.
5. Optionnel : ajoutez une étape logistique (type « Transport », lieu « Casablanca ») → « Transaction
   confirmée on-chain. ».

### Étape 5 — Boutique Argan démo : ouvrir, vendre, revendre (1 min)

1. Cliquez **Démo**, puis **Boutique Argan démo** (SEL-001).
2. **Attendu :** cartons en votre possession : « Huile d'argan démo (carton #1) » état **Ouvert**.
   Unités : une **Vendue**, une chez un autre vendeur (revendue à Boutique Épices démo), une
   **Disponible** avec « Marquer vendue ».
3. Cliquez **Marquer vendue** sur l'unité disponible et confirmez.
4. **Attendu :** « Transaction confirmée on-chain. », l'unité devient **Vendue**. Vous voyez aussi
   les commandes #2 (Refusée), #3 (Annulée), #8 (Terminée).

### Étape 6 — Coopérative Safran démo : accepter une commande (1 min)

1. Cliquez **Démo**, puis **Coopérative Safran démo** (COOP-002).
2. **Attendu :** la commande **#1 « Demandée »** de Boutique Épices démo (carton de safran en stock).
3. Cochez le carton proposé, cliquez **Accepter l'ordre**, puis **Libérer pour l'enlèvement**.
4. **Attendu :** deux transactions confirmées on-chain ; l'ordre #1 devient **Prêt pour enlèvement**
   et le carton passe **Réservé**. Les ordres #4 (Acceptée), #7 (En attente de réception), #11 et
   #12 (Terminées, dattes et amandes) restent visibles.

### Étape 7 — Espace client (30 s)

1. Cliquez **Démo**, puis **Client Un démo**.
2. **Attendu :** « Bonjour Client Un démo », section « Mes produits enregistrés » avec
   **Carton #1** (produit vérifié enregistré par le client).

### Étape 8 — Vérification publique : tous les résultats et types de produits (2 min)

1. Ouvrez <http://localhost:5174/verifier> (la bannière démo reste visible).
2. Ouvrez `.demo/CODES.html` dans un autre onglet : chaque carte donne le code, le QR et le
   résultat attendu. Saisissez le code (ou scannez le QR) et cliquez **Vérifier** :

| Code (`.demo/CODES.html`) | Résultat attendu | Texte affiché |
| --- | --- | --- |
| Code inconnu | UNKNOWN | « Code inconnu » (contrefaçon probable) |
| Carton en stock non activé (argan) | NOT_ACTIVATED | « Non activé » (résultat suspect) |
| Unité non vendue du carton #1 ouvert (argan) | ORIGINAL | « Authentique » + historique complet |
| Unité vendue 4 fois (argan) | SOLD | « Déjà vendu » + avertissement / alerte anti-copie |
| Carton du litige (ordre #9, argan) | BLOCKED | « Bloqué » (litige) |
| Carton annulé avant vente (miel) | CANCELLED | « Annulé » |
| Savon noir en stock | NOT_ACTIVATED | « Non activé » (résultat suspect) |
| Huile de figue de barbarie, litige (ordre #10) | BLOCKED | « Bloqué » (litige) |
| Dattes Majhoul vendues | SOLD | « Déjà vendu » |
| Dattes Majhoul revendues, pas encore vendues | ORIGINAL | « Authentique » |
| Amandes grillées, carton ouvert | ORIGINAL | « Authentique » |
| Couscous d'orge annulé | CANCELLED | « Annulé » |
| Thé à la menthe en transit | NOT_ACTIVATED | « Non activé » (résultat suspect) |
| Huile d'argan cosmétique (Coopérative Tafdna), vendue | SOLD | « Déjà vendu » |
| Huile d'argan cosmétique (Coopérative Tafdna), disponible | ORIGINAL | « Authentique » |
| Huile d'olive de montagne (Coopérative Aït Baamrane), en transit | NOT_ACTIVATED | « Non activé » (résultat suspect) |

3. Sur un code **ORIGINAL**, connectez-vous d'abord comme **Client Un démo** (panneau Démo) :
   le bouton « Enregistrer ce produit » enregistre l'unité dans son espace client (ou indique
   « Ce produit est enregistré dans votre espace client. » s'il l'a déjà fait).
4. L'historique affiché ne contient que des noms d'activité publics (ex. Coopérative Argan démo,
   Boutique Argan démo, Transport Atlas démo), jamais d'email.

### Étape 9 — Comptes en attente et suspendu (30 s)

1. **Coopérative en attente démo** : page « Statut du dossier » — « en attente d'approbation par
   l'administrateur ».
2. **Boutique suspendue démo** : page « Statut du dossier » — « Votre compte est suspendu. ».

## 4. Fin — Tentatives de fraude qui doivent être refusées (1 min)

1. **Code inventé ou recopié au hasard** : `00000000000000000000000000` → **UNKNOWN**,
   « Code inconnu », aucun historique, aucune coopérative affichée.
2. **Recopier un code déjà vendu** : vérifiez plusieurs fois le code **SOLD** du fichier
   `CODES.html` (chaque vérification depuis un nouvel onglet ou un nouveau scan compte comme un
   nouveau scan). Au-delà du seuil (3 scans), l'alerte anti-copie est déclenchée. Retournez sur
   **Coopérative Argan démo** → « Alertes anti-copie » : « Unité vendue vérifiée trop de fois ».
   Le résultat reste **SOLD** : le système ne promet jamais qu'une bouteille est authentique
   simplement parce que le code existe.
3. **Code d'un carton bloqué ou annulé** : **BLOCKED** / **CANCELLED** sont refusés (croix rouge),
   même si le carton a existé : un carton en litige ou annulé ne doit plus être vendu.
4. **Code d'un carton pas encore reçu par un vendeur** : **NOT_ACTIVATED**, résultat suspect.
5. **Signaler un produit suspect** : sur la page de vérification, remplissez le message puis
   « Signaler ce produit comme suspect » → « Signalement envoyé ». Le signalement apparaît chez la
   coopérative d'origine, dans « Signalements et alertes » → « Signalements clients ».
6. **Compte non approuvé ou suspendu** : Coopérative en attente démo et Boutique suspendue démo
   n'ont accès à aucun tableau de bord d'acteur (page de statut uniquement).
7. **Mauvais portefeuille / rôle** : chaque action on-chain est vérifiée par le contrat
   (`Unauthorized`, `NotOrderSender`, `NotOrderBuyer`, …). Dans le panneau Démo, le portefeuille
   branché correspond toujours au compte choisi ; le refus d'un mauvais portefeuille est couvert
   par les tests automatisés (`frontend/e2e/flow.spec.ts`, « wrong wallet ») et
   `scripts/e2e-anvil.sh`.

## 5. Ce qui est vrai dans cette démo

- Les comptes sont créés par `POST /api/auth/google` avec un jeton signé par la clé de test
  Playwright, acceptée par le JWKS de test local (127.0.0.1). Aucune route de contournement.
- Les liaisons de portefeuille utilisent la vraie signature EIP-4361 et `POST /api/wallet/verify`.
- Les approbations/suspensions passent par de vraies transactions admin (`setActor`,
  `removeActor`) puis par `POST /api/admin/requests/{id}/approve|suspend`, qui vérifie la
  transaction sur la chaîne.
- Produits, cartons, commandes, étapes logistiques, revente entre vendeurs, litige, ventes,
  vérifications, signalements et produits enregistrés sont créés par l'API réelle et par des
  transactions Anvil réelles (clés de test Anvil publiques, locales uniquement).
- Seule la base PostgreSQL de démo `.demo/` et l'état Anvil `.demo/anvil-state.json` sont
  utilisés. Le fichier `.env`, la base `.dev/` et la chaîne de développement normale ne sont pas
  touchés.
