# Guide professeur — site normal (sans mode démo)

Ce guide montre, avec des clics précis, les fonctions demandées sur le site normal :
gestion des produits d'une coopérative, création d'un carton, choix du transporteur et du
fournisseur, refus d'un transporteur, revente entre vendeurs, approbation et suspension
d'un acteur. L'interface est en français.

## 1. Préparer le site

Dans un premier terminal :

```bash
bash scripts/dev.sh
```

Dans un second terminal, quand le site est prêt :

```bash
bash scripts/seed-real.sh
```

Ouvrir <http://localhost:5173>. Il n'y a **aucun bandeau ni panneau démo** : c'est le site
normal.

Les mots de passe sont aléatoires et écrits dans `.dev/ACCOUNTS.md` (fichier ignoré par git),
avec les clés privées des comptes Anvil à importer dans MetaMask.

| Rôle | Nom affiché | E-mail | Identifiant | Compte MetaMask (Anvil) |
| --- | --- | --- | --- | --- |
| Administrateur | Administrateur | `ADMIN_EMAIL` du fichier `.env` | — | Compte 0 |
| Coopérative | Coopérative Tafdna | `tafdna@example.com` | COOP-001 | Compte 1 |
| Coopérative | Coopérative Aït Baamrane | `ait-baamrane@example.com` | COOP-002 | Compte 2 |
| Transporteur | Atlas Fret Express | `atlas-fret@example.com` | TRN-001 | Compte 3 |
| Transporteur | Souss Logistique | `souss-logistique@example.com` | TRN-002 | Compte 4 |
| Vendeur | Boutique Argana | `boutique-argana@example.com` | SEL-001 | Compte 5 |
| Vendeur | Maison des Épices | `maison-epices@example.com` | SEL-002 | Compte 6 |

**Se connecter :** ouvrir <http://localhost:5173>, cliquer **Espace acteur**, onglet
**Se connecter**, saisir l'e-mail et le mot de passe, cliquer **Se connecter**.

**MetaMask :** pour chaque rôle, importer le compte Anvil indiqué (`Compte 0` à `Compte 8`,
clé privée dans `.dev/ACCOUNTS.md`), puis, dans le tableau de bord, cliquer
**Connecter MetaMask**. Le portefeuille connecté doit être celui du compte.

## 2. Coopérative : ajouter, modifier, supprimer et archiver un produit

Compte : **Coopérative Tafdna** (`tafdna@example.com`, Compte MetaMask 1).

1. Se connecter, puis cliquer **Connecter MetaMask** (Compte 1).
2. Section **Fiches produits**, formulaire **Nouvelle fiche produit** :
   - **Nom du produit** : `Produit test Tafdna`
   - **Description** : `Produit créé pendant la démonstration`
   - **Origine** : `Essaouira`
   - Cliquer **Enregistrer la fiche**.
   - Résultat : le message « Fiche enregistrée : Produit test Tafdna (hash …) » s'affiche et
     la fiche apparaît dans **Mes fiches**.
3. **Modifier** : dans **Mes fiches**, sur la fiche `Produit test Tafdna`, cliquer **Modifier**.
   Remplacer **Nom du produit** par `Produit test Tafdna modifié`, puis cliquer
   **Enregistrer les modifications**.
   - Résultat : « Fiche modifiée : Produit test Tafdna modifié. »
4. **Supprimer** (produit jamais utilisé par un carton) : sur la fiche
   `Produit test Tafdna modifié`, cliquer **Supprimer**. Le message « Supprimer définitivement
   la fiche … ? » s'affiche. Cliquer **Confirmer la suppression**.
   - Résultat : « Fiche supprimée : Produit test Tafdna modifié. » La fiche disparaît de la
     liste. La suppression est réelle.
5. **Archiver** (produit déjà utilisé par un carton) : sur la fiche `Huile d'argan démo`, le
   badge **Utilisé par un carton** est affiché et le bouton **Supprimer** n'existe pas (le
   serveur refuse aussi cette suppression). Cliquer **Archiver**.
   - Résultat : « Produit archivé : Huile d'argan démo. Il est masqué pour les nouveaux
     cartons, mais reste visible dans la vérification et l'historique. »
   - La fiche passe dans **Fiches archivées (1)** et disparaît de la liste **Fiche produit**
     du formulaire **Créer un carton**.
   - Ouvrir <http://localhost:5173/verifier> et vérifier un code de ce produit : le nom
     `Huile d'argan démo` est toujours affiché (vérification et historique).
6. **Restaurer** : dans **Fiches archivées**, sur `Huile d'argan démo`, cliquer **Restaurer**.
   - Résultat : « Produit restauré : Huile d'argan démo. » La fiche revient dans **Mes fiches**
     et dans la liste **Fiche produit**.

## 3. Créer un carton pour un nouveau produit

Compte : **Coopérative Tafdna** (Compte MetaMask 1, déjà connecté).

1. Dans **Nouvelle fiche produit**, créer :
   - **Nom du produit** : `Carton test Tafdna`
   - **Description** : `Lot de démonstration`
   - **Origine** : `Essaouira`
   - Cliquer **Enregistrer la fiche**.
2. Section **Créer un carton** :
   - **Fiche produit** : choisir `Carton test Tafdna`.
   - **Nombre d'unités** : `1`.
   - Cliquer **Générer les codes et créer le carton**.
   - Confirmer la transaction dans MetaMask.
   - Résultat : la fenêtre « Codes et QR à imprimer — affichés une seule fois » s'ouvre avec
     le code et son QR code.
3. Cliquer **J'ai imprimé les codes**.
   - Résultat : dans **Mes cartons**, un nouveau carton `Carton test Tafdna (carton #N)` est en
     état **En stock**.
   - Dans **Mes fiches**, `Carton test Tafdna` porte maintenant le badge
     **Utilisé par un carton** et le bouton **Archiver** (plus de **Supprimer**).

## 4. Choisir un autre transporteur ou fournisseur dans une nouvelle commande

Compte : **Boutique Argana** (`boutique-argana@example.com`, Compte MetaMask 5).

1. Se connecter, puis cliquer **Connecter MetaMask** (Compte 5).
2. Section **Nouvelle commande** :
   - **Fournisseur** : `Coopérative Aït Baamrane (COOP-002)`.
   - **Transporteur** : `Souss Logistique (TRN-002)`.
   - **Nombre de cartons** : `1`.
   - Cliquer **Créer la commande**, puis confirmer dans MetaMask.
   - Résultat : dans **Mes commandes (acheteur)**, la nouvelle commande (`Ordre #N`) est en
     état **Demandée**, avec Fournisseur `Coopérative Aït Baamrane` et Transporteur
     `Souss Logistique`.
3. Le fournisseur accepte : se déconnecter (**Se déconnecter**), se connecter comme
   **Coopérative Aït Baamrane** (`ait-baamrane@example.com`, Compte MetaMask 2), cliquer
   **Connecter MetaMask** (Compte 2).
4. Section **Commandes et litiges**, sur `Ordre #N` : cocher le carton `Safran démo`, cliquer
   **Accepter l'ordre**, puis **Libérer pour l'enlèvement** (confirmer chaque transaction dans
   MetaMask). Résultat : l'ordre passe en état **Prêt pour enlèvement**.

## 5. Le transporteur refuse, puis nouvelle commande avec un autre transporteur

Compte : **Souss Logistique** (`souss-logistique@example.com`, Compte MetaMask 4).

1. Se déconnecter, se connecter comme **Souss Logistique**, puis cliquer **Connecter MetaMask**
   (Compte 4).
2. Section **Courses à effectuer**, sur `Ordre #N` : cliquer **Refuser le transport**, puis
   confirmer (« Refuser ce transport ? … »).
   - Résultat : l'ordre passe en état **Annulée** et les cartons retournent en stock.
3. Se déconnecter, se connecter comme **Boutique Argana** (Compte MetaMask 5) et connecter
   MetaMask.
4. Section **Nouvelle commande** :
   - **Fournisseur** : `Coopérative Aït Baamrane (COOP-002)`.
   - **Transporteur** : `Atlas Fret Express (TRN-001)`.
   - **Nombre de cartons** : `1`.
   - Cliquer **Créer la commande** et confirmer dans MetaMask.
   - Résultat : un nouvel ordre (`Ordre #N+1`) est en état **Demandée** avec le transporteur
     `Atlas Fret Express`.

## 6. Un vendeur revend à un autre vendeur

Compte : **Boutique Argana** (`boutique-argana@example.com`, Compte MetaMask 5).

1. Section **Mes cartons** : ouvrir le carton `Huile d'argan démo (carton #1)` (état
   **Ouvert**). Sur une unité **Disponible** :
   - **Offrir à un vendeur** : choisir `Maison des Épices (SEL-002)`.
   - Cliquer **Offrir l'unité** et confirmer dans MetaMask.
   - Résultat : l'unité porte le badge **Offre → …**.
2. Se déconnecter, se connecter comme **Maison des Épices**
   (`maison-epices@example.com`, Compte MetaMask 6) et connecter MetaMask.
3. Section **Unités offertes à vous** : cliquer **Accepter l'unité** et confirmer dans
   MetaMask.
   - Résultat : l'unité n'est plus dans les offres ; elle apparaît dans **Mes cartons**
     (`Huile d'argan démo (carton #1)`) avec le bouton **Marquer vendue**. Le vendeur peut
     maintenant la vendre ou la proposer à son tour.

## 7. Admin : approuver un nouvel acteur et suspendre un acteur

### 7.1 Créer la demande d'un nouvel acteur

Compte : nouveau compte, portefeuille **Compte Anvil 9**
(adresse `0xa0Ee7A142d267C1f36714E4a8F75612F20a79720`, clé privée dans le tableau ci-dessous).

| Compte MetaMask | Adresse | Clé privée (chaîne locale Anvil uniquement) |
| --- | --- | --- |
| Compte 9 | `0xa0Ee7A142d267C1f36714E4a8F75612F20a79720` | `0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6` |

1. Ouvrir <http://localhost:5173>, cliquer **Espace acteur**, onglet **Créer un compte**.
2. Renseigner :
   - **Nom** : `Coopérative Test Guide`
   - E-mail : `coop-test@example.com`
   - **Mot de passe** : `GuideTest-2026!`
   - Cliquer **Créer mon compte**.
   - Résultat : l'**Espace client** s'ouvre avec « Bonjour Coopérative Test Guide ».
3. Cliquer **S'identifier comme coopérative, transporteur ou vendeur**.
4. Choisir **Coopérative**, **Nom de l'activité** : `Coopérative Test Guide`.
5. Cliquer **Connecter MetaMask** avec le Compte Anvil 9, puis **Signer et lier mon
   portefeuille**, attendre « Portefeuille lié : … ».
6. Cliquer **Envoyer ma demande**.
   - Résultat : « Statut du dossier » indique « en attente d'approbation par
     l'administrateur ».

### 7.2 L'admin approuve la demande

1. Cliquer **Se déconnecter**, puis **Espace acteur** → **Se connecter** avec l'e-mail admin
   (`ADMIN_EMAIL` du fichier `.env`) et son mot de passe (`.dev/ACCOUNTS.md`).
2. Cliquer **Connecter MetaMask** avec le **Compte 0** (propriétaire du contrat).
3. Dans **Demandes d'acteurs**, onglet **En attente**, la fiche `Coopérative Test Guide` est
   affichée. Cliquer **Approuver (setActor)** et confirmer dans MetaMask.
   - Résultat : « Action enregistrée et transaction vérifiée on-chain. » La demande quitte
     **En attente** ; onglet **Approuvés**, elle porte l'identifiant `COOP-003`.

### 7.3 L'admin suspend un acteur

1. Onglet **Approuvés**, fiche `Maison des Épices` (SEL-002) : cliquer
   **Suspendre (removeActor)** et confirmer dans MetaMask.
   - Résultat : la fiche porte le badge **Suspendu** et passe dans l'onglet **Suspendus**.
