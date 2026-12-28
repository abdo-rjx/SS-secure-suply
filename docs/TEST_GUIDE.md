# Guide de test manuel

Ce guide décrit chaque test à faire à la main : le compte à utiliser, ce qu'il faut
cliquer et le résultat attendu. L'interface est en français.

## Connexion par mot de passe (nouveau)

Depuis la page « Espace acteur » : onglet « Se connecter » (e-mail + mot de passe) ou
« Créer un compte » (nom, e-mail, mot de passe d'au moins 10 caractères). Un nouveau
compte est un client simple ; le bouton « S'identifier comme coopérative, transporteur ou
vendeur » ouvre le dossier d'acteur (rôle et nom d'activité, MetaMask, signature, puis
approbation admin). Google reste une seconde option, masquée si `GOOGLE_CLIENT_ID` est vide.

- `bash scripts/dev.sh` puis, dans un autre terminal, `bash scripts/seed-real.sh` : remplit
  la base normale avec 2 coopératives, 2 transporteurs, 2 vendeurs, 2 clients, 4 produits,
  10 cartons, 9 ordres (tous les états), 2 unités vendues et un litige. Les comptes, mots de
  passe aléatoires, comptes Anvil et codes attendus sont dans `.dev/ACCOUNTS.md`.
- L'admin est créé par `bash scripts/create-admin.sh` (mot de passe saisi masqué). La page
  d'inscription refuse `ADMIN_EMAIL`. `bash scripts/reset-password.sh email@example.com`
  change un mot de passe et déconnecte les sessions.
- La page `/verifier` accepte les codes du tableau « Codes à tester » de `.dev/ACCOUNTS.md`.

Le reste du guide décrit le parcours avec Google et MetaMask.

## 1. Préparation

### 1.1 Outils

Il faut : Foundry (`forge`, `anvil`, `cast`), Rust (`cargo`), Node.js 22 (`npm`),
PostgreSQL (`psql`, `initdb`, `pg_ctl`, `createdb`), `curl` et un navigateur avec
l'extension MetaMask.

`scripts/dev.sh` vérifie les outils et affiche un message clair pour chaque outil
manquant.

### 1.2 Comptes Google (4 comptes)

Il faut 4 comptes Google différents :

| Rôle | Compte Google | Rôle dans l'application |
|---|---|---|
| Administrateur | `ADMIN_EMAIL` | `Administrateur` (propriétaire du contrat) |
| Coopérative | votre 2e compte Google | `Coopérative` |
| Transporteur | votre 3e compte Google | `Transporteur` |
| Vendeur | votre 4e compte Google | `Vendeur` |

Un 5e compte Google (sans dossier acteur) sert à tester l'« Espace client ». Vous pouvez
aussi tester le client avec le compte vendeur après le parcours principal.

### 1.3 Client Google OAuth

1. Dans Google Cloud Console, créez un identifiant client OAuth de type « Application
   Web ».
2. Ajoutez l'origine JavaScript autorisée : `http://localhost:5173`.
3. Si l'application OAuth est en mode « Test », ajoutez vos 4 comptes Google comme
   utilisateurs de test.
4. Copiez l'identifiant client (il finit par `.apps.googleusercontent.com`).

### 1.4 MetaMask

Ajoutez le réseau local Anvil dans MetaMask :

- Nom : `Anvil`
- URL RPC : `http://127.0.0.1:8545`
- Identifiant de chaîne : `31337`
- Symbole : `ETH`

Le bouton « Passer sur Anvil (31337) » de l'application ajoute aussi le réseau.

Importez les 4 comptes de test Anvil (clés publiques de test, à ne jamais utiliser sur
un vrai réseau) :

| Compte MetaMask | Adresse | Clé privée | Usage |
|---|---|---|---|
| Compte 0 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80` | Administrateur |
| Compte 1 | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d` | Coopérative |
| Compte 2 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a` | Transporteur |
| Compte 3 | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | `0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6` | Vendeur |

### 1.5 Fichier `.env`

```bash
cp .env.example .env
```

Ouvrez `.env` et remplissez seulement :

```
GOOGLE_CLIENT_ID=votre-identifiant.apps.googleusercontent.com
ADMIN_EMAIL=votre-adresse-admin@gmail.com
```

Ne commitez jamais `.env`. `scripts/dev.sh` remplit tout le reste (base de données,
adresse du contrat, ports, URL).

## 2. Démarrer, arrêter, réinitialiser

```bash
bash scripts/dev.sh
```

Le script vérifie les outils et `.env`, crée la base locale (`.dev/pgdata`), démarre
PostgreSQL, démarre Anvil (état dans `.dev/anvil-state.json`), déploie le contrat au
premier démarrage (adresse dans `.dev/contract-address`, réutilisée ensuite), puis
démarre le backend et le frontend.

Résultat attendu :

```
App ready:
  Frontend : http://localhost:5173
  Backend  : http://localhost:8080
  Chain    : http://127.0.0.1:8545 (chain id 31337)
  ...
```

- `Ctrl+C` arrête tout proprement (frontend, backend, Anvil, PostgreSQL).
- Au démarrage suivant, les données sont conservées : même contrat, même base, même
  historique. La ligne « Reusing deployed contract 0x... » le confirme.
- Pour repartir de zéro : `bash scripts/reset.sh`, puis tapez `yes` pour confirmer.

En cas de problème, regardez les journaux dans `.dev/logs/` (`backend.log`,
`frontend.log`, `anvil.log`, `postgres.log`).

## 3. Parcours principal

### Étape 1 — Vérification publique sans compte

- **Compte** : visiteur, aucun compte.
- **Action** : ouvrez `http://localhost:5173/verifier`. Dans le champ « Ou saisissez le
  code à la main », tapez `00000000000000000000000000`, puis cliquez « Vérifier ».
- **Résultat attendu** : sceau rouge « Code inconnu » et message « Ce code n'existe pas
  dans le registre. Contrefaçon probable. ».

Test caméra : cliquez « Ouvrir la caméra ». Si la caméra est absente ou refusée, un
message français apparaît et la saisie manuelle reste disponible. Si vous acceptez, la
caméra s'ouvre et « Arrêter la caméra » la ferme.

### Étape 2 — Connexion administrateur

- **Compte** : compte Google `ADMIN_EMAIL`, MetaMask Compte 0.
- **Action** : ouvrez `http://localhost:5173`, cliquez « Espace acteur », connectez-vous
  avec le compte Google admin. Sur le tableau de bord, cliquez « Connecter MetaMask » et
  choisissez le Compte 0. Si MetaMask affiche un mauvais réseau, cliquez « Passer sur
  Anvil (31337) ».
- **Résultat attendu** : page « Demandes et contrat » avec le titre « Administration »,
  les onglets En attente / Approuvés / Suspendus / Refusés / Tous, et le portefeuille
  `0xf39F…2266` affiché. L'en-tête indique « Administrateur » (sur écran large).

### Étape 3 — Demande d'acteur (3 fois)

À faire pour chaque acteur (coopérative avec le Compte 1, transporteur avec le Compte 2,
vendeur avec le Compte 3).

- **Compte** : le compte Google de l'acteur.
- **Action** :
  1. Cliquez « Se déconnecter » (ou ouvrez une fenêtre privée), puis « Espace acteur » et
     connectez-vous avec le compte Google de l'acteur.
  2. Vous arrivez dans « Espace client ». Cliquez « Inscrire mon activité ».
  3. Page « Lier votre portefeuille » : cliquez « Connecter MetaMask », choisissez le
     bon compte Anvil, puis « Signer et lier mon portefeuille » et signez dans MetaMask.
  4. Page « S'identifier comme » : choisissez la carte du rôle (Coopérative,
     Transporteur ou Vendeur), entrez le « Nom de l'activité » (ex. Coopérative Atlas),
     puis cliquez « Envoyer ma demande ».
- **Résultat attendu** : page « Statut du dossier » avec le nom de l'activité, le rôle en
  français, le statut « En attente », l'identifiant public « — » et le portefeuille lié.

### Étape 4 — L'admin approuve les demandes

- **Compte** : admin (`ADMIN_EMAIL`), MetaMask Compte 0 connecté.
- **Action** : onglet « En attente ». Pour chaque demande, cliquez « Approuver
  (setActor) » et confirmez la transaction dans MetaMask (frais symboliques sur Anvil).
- **Résultat attendu** : message « Action enregistrée et transaction vérifiée
  on-chain. ». La demande passe dans l'onglet « Approuvés » avec l'identifiant public
  `COOP-001`, `TRN-001` ou `SEL-001`.
- Ensuite, chaque acteur clique « Actualiser mon statut » sur sa page (ou se reconnecte) :
  il arrive sur son tableau de bord (coopérative, transporteur ou vendeur).

Test optionnel du refus : sur une demande en attente, cliquez « Refuser », entrez un
motif, « Confirmer le refus ». L'acteur voit « Votre dossier a été refusé. » avec le
motif. (Utilisez un compte Google supplémentaire pour ce test, un compte refusé ne peut
plus refaire de demande.)

### Étape 5 — La coopérative crée une fiche produit et un carton

- **Compte** : coopérative (`COOP-001`), MetaMask Compte 1 connecté.
- **Action** :
  1. Section « Fiches produits » → « Nouvelle fiche produit » : Nom du produit
     `Huile d'argan`, Description `Huile d'argan bio`, Origine `Essaouira`, puis
     « Enregistrer la fiche ». Elle apparaît dans « Mes fiches ».
  2. Section « Créer un carton » : choisissez la fiche, « Nombre d'unités » = `2`, puis
     « Générer les codes et créer le carton » et signez dans MetaMask.
  3. La fenêtre affiche 2 QR codes et 2 codes (carton #1). Cliquez « Copier tous les
     codes » et notez les deux codes (code A et code B). Ils ne sont affichés qu'une
     seule fois. Puis « J'ai imprimé les codes ».
- **Résultat attendu** : « Mes cartons » montre Carton #1, état « En stock », « Activé :
  Non ». « Copier tous les codes » affiche « Copiés ✓ ». « Imprimer la planche » ouvre
  l'aperçu d'impression de la planche QR.

### Étape 6 — Vérification d'un code non activé

- **Compte** : visiteur (ou n'importe qui), page `/verifier`.
- **Action** : saisissez le code A et cliquez « Vérifier ».
- **Résultat attendu** : sceau orange « Non activé » avec « Le code existe, mais le
  carton n'a pas encore été reçu par un vendeur. Résultat suspect. ».

### Étape 7 — Le vendeur passe commande

- **Compte** : vendeur (`SEL-001`), MetaMask Compte 3 connecté.
- **Action** : section « Nouvelle commande » : Fournisseur = la coopérative,
  Transporteur = le transporteur, Nombre de cartons = `1`, puis « Créer la commande » et
  signez.
- **Résultat attendu** : la commande #1 apparaît dans « Mes commandes (acheteur) » avec
  le stepper sur « Demandée / En attente du vendeur (acheteur) ou du fournisseur ».

### Étape 8 — La coopérative accepte et libère le carton

- **Compte** : coopérative, MetaMask Compte 1 connecté.
- **Action** : section « Commandes et litiges », commande #1 : cochez le Carton #1, cliquez
  « Accepter l'ordre » et signez. Puis cliquez « Libérer pour l'enlèvement » et signez.
- **Résultat attendu** : état « Acceptée » puis « Prêt pour enlèvement » ; le carton
  passe « En stock » → « Réservé ».

### Étape 9 — Le transporteur enlève, ajoute une étape, livre

- **Compte** : transporteur (`TRN-001`), MetaMask Compte 2 connecté.
- **Action** :
  1. Sur la course de la commande #1 : « Confirmer l'enlèvement », signez.
  2. Formulaire « Ajouter une étape logistique » : Type d'étape `Transport`, Lieu
     `Port de Casablanca`, cliquez « Ajouter l'étape », signez.
  3. Cliquez « Confirmer la livraison », signez.
- **Résultat attendu** : commande « En transit » puis « En attente de réception » ; le
  carton passe « En transit ». Les trois transactions sont confirmées on-chain.

### Étape 10 — Le vendeur reçoit, ouvre le carton et vend une unité

- **Compte** : vendeur, MetaMask Compte 3 connecté.
- **Action** :
  1. « Mes commandes (acheteur) » → commande #1 → « Confirmer la réception », signez.
  2. Section « Mes cartons » → Carton #1 → « Ouvrir le carton », confirmez puis signez.
  3. Dans la liste des unités du carton, cliquez « Marquer vendue » sur une unité,
     signez.
- **Résultat attendu** : commande « Terminée », carton « En stock » et « Activé : Oui »,
  puis carton « Ouvert » avec les 2 unités ; l'unité vendue porte le badge « Vendue ».

### Étape 11 — Vérification publique finale

- **Compte** : visiteur, page `/verifier`.
- **Action** : vérifiez le code A (unité vendue), puis le code B (unité non vendue).
- **Résultat attendu** :
  - Code A : sceau orange « Déjà vendu », message d'avertissement sur la copie possible,
    « Coopérative d'origine » = Coopérative Atlas (`COOP-001`), « Détenteur actuel » =
    Boutique Medina (`SEL-001`), et l'historique : `CARTON_CREATED`, `ORDER_CREATED`,
    `CARTON_RESERVED`, `ORDER_ACCEPTED`, `ORDER_READY_FOR_PICKUP`, `CARTON_IN_TRANSIT`,
    `ORDER_IN_TRANSIT`, `STEP_ADDED`, `ORDER_AWAITING_RECEPTION`, `ORDER_COMPLETED`,
    `CARTON_OPENED`, `UNIT_SOLD`, avec les acteurs et les dates.
  - Code B : sceau vert « Authentique ».
  - Un rafraîchissement de la page ne compte pas comme une nouvelle vérification.

### Étape 12 — Espace client : enregistrer un produit et signaler

- **Compte** : un compte Google sans dossier acteur (client).
- **Action** :
  1. Sur `/verifier`, vérifiez le code B. Sous « Enregistrer ce produit », connectez-vous
     avec Google (ou connectez-vous avant), puis cliquez « Enregistrer ce produit ».
  2. Section « Signaler un produit suspect » : entrez un message (ex. `Emballage
     recollé`), cliquez « Signaler ce produit comme suspect ».
  3. Rechargez la page d'accueil : vous êtes dans « Espace client » ; le produit est
     listé sous « Mes produits ».
- **Résultat attendu** : message « Ce produit est enregistré dans votre espace client. »
  puis « Signalement envoyé. Merci. La coopérative peut maintenant le voir dans son
  tableau de bord. ».

### Étape 13 — La coopérative voit le signalement et l'alerte anti-copie

- **Compte** : coopérative.
- **Action** :
  1. Section « Signalements et alertes » : le signalement de l'étape 12 apparaît.
  2. Alerte anti-copie : sur `/verifier`, vérifiez le code A vendu 4 fois au total. Entre
     chaque essai, cliquez « Nouvelle vérification » puis « Vérifier » (chaque essai
     crée un nouveau scan). L'étape 11 compte comme premier scan ; faites 3 essais de
     plus.
  3. Revenez sur le tableau de bord coopérative et cliquez « Actualiser les
     signalements ».
- **Résultat attendu** : à partir du 4e scan du code A, la vérification affiche
  l'avertissement anti-copie ; une alerte apparaît dans « Signalements et alertes »
  (seuil `VERIFY_SOLD_THRESHOLD`, 3 par défaut). Un simple rafraîchissement ne
  déclenche rien.

## 4. Refus et cas d'erreur

### 4.1 Code falsifié

Voir étape 1 : code inconnu → « Code inconnu », sceau rouge. Un code annulé (voir 4.4)
donne « Annulé ».

### 4.2 Mauvais portefeuille

- **Compte** : connecté comme coopérative, mais MetaMask utilise le Compte 0 (admin).
- **Action** : le tableau de bord affiche un message rouge : « Le portefeuille connecté
  (0xf39F…) n'est pas le portefeuille lié à ce compte (0x7099…). Choisissez le bon
  compte dans MetaMask. ». Si vous envoyez quand même une transaction, le contrat la
  refuse (commande non conforme / compte non autorisé) et l'état ne change pas.
- **Résultat attendu** : aucun changement d'état ; message d'erreur en français.

### 4.3 Transaction rejetée dans MetaMask

- **Compte** : n'importe quel acteur approuvé avec une action disponible.
- **Action** : cliquez une action (ex. « Marquer vendue »), puis dans MetaMask cliquez
  « Rejeter ».
- **Résultat attendu** : message français indiquant que la transaction a été rejetée ;
  aucune donnée ne change.

### 4.4 Étape sautée

- **Compte** : transporteur sur une commande « Prêt pour enlèvement ».
- **Action** : avant « Confirmer l'enlèvement », le bouton « Confirmer la livraison »
  n'est pas proposé. Si la transaction est forcée (script), le contrat la refuse avec
  l'erreur d'état.
- **Résultat attendu** : aucune livraison possible avant l'enlèvement ; commande
  inchangée.

### 4.5 Carton annulé

- **Compte** : coopérative.
- **Action** : « Créer un carton » avec 1 unité, notez le code, puis dans « Mes cartons »
  cliquez « Annuler le carton », confirmez et signez. Vérifiez le code sur `/verifier`.
- **Résultat attendu** : carton « Annulé » ; le code affiche le sceau rouge « Annulé »
  avec « Ce carton a été annulé. Le code ne doit plus être utilisé. ».

### 4.6 Suspendre et réactiver un acteur

- **Compte** : admin (Compte 0).
- **Action** : onglet « Approuvés » → « Suspendre (removeActor) » et signez ; l'acteur
  voit « Votre compte est suspendu ». Onglet « Suspendus » → « Réactiver avec le même
  rôle (setActor) » et signez.
- **Résultat attendu** : l'acteur redevient « Approuvé » avec le même identifiant public
  et le même rôle. Une autre opération qui exige sa participation échoue pendant la
  suspension (partie retirée).

### 4.7 Annulation d'urgence par l'admin

- **Compte** : admin (Compte 0).
- **Action** : « Afficher les ordres » dans la section « Ordres sur la chaîne —
  annulation d'urgence ». Le bouton « Annuler l'ordre #N (forceCancelOrder) » n'existe
  que si une partie de l'ordre a été suspendue ou retirée.
- **Résultat attendu** : l'ordre passe « Annulée » et les cartons sont annulés ou
  remis « En stock » selon l'état.

## 5. Persistance et remise à zéro

1. `Ctrl+C` dans le terminal de `scripts/dev.sh` : le script affiche « Stopping local
   services... » puis « Stopped. Your data is kept in .dev/... ».
2. Relancez `bash scripts/dev.sh` : « Reusing deployed contract 0x... (kept from the
   previous start) ». Vos comptes, produits, cartons, ordres et l'historique sont
   toujours là.
3. Pour tout effacer : `bash scripts/reset.sh`. Sans réponse `yes`, rien n'est supprimé
   (« Cancelled. Nothing was deleted. »). Avec `yes`, le dossier `.dev/` est supprimé ;
   le démarrage suivant recrée une base vide, une nouvelle chaîne et un nouveau contrat.
