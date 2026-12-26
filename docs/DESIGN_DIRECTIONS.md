# Refonte visuelle — diagnostic, références et deux directions

Date : 26 décembre 2026. Étape 1 (regard + recherche) et étape 2 (propositions) de la refonte.
Aucune modification de logique, d'API, de contrat ou de sécurité. Aucun déploiement.

## Étape 1 — Ce qui fait « générique / fait par IA » dans l'existant

Regardé dans `docs/screenshots/` (72 captures) et dans `frontend/src`.

| # | Ce que je vois | Pourquoi ça sonne générique |
|---|---|---|
| 1 | Halo lumineux flou derrière le hero (`glow-drift`, dégradés radiaux dorés et verts) | Effet décoratif vu partout, sans lien avec le sujet |
| 2 | Carton SVG isométrique qui flotte en boucle dans le hero | Illustration d'icône standard, impersonnelle |
| 3 | Quatre cartes statistiques identiques (`rounded-2xl`, `bg-white/70`) | Rangée de 4 blocs égaux, zéro hiérarchie |
| 4 | Quatre étapes du parcours = quatre cartes identiques avec icône dans un carré arrondi | « Rangée de 3 (ou 4) cartes identiques » à éviter |
| 5 | Encadré CTA centré, doré, arrondi en bas de page | Bloc marketing standard |
| 6 | Sceau de résultat rond, centré, avec coche / croix emoji et ombre | Semble généré, pas imprimé ; le résultat est joli mais peu « papier » |
| 7 | Bleu-sarcelle + sable + or + coins arrondis partout (cartes, boutons, champs) | Palette et formes « premium SaaS » par défaut |
| 8 | Fraunces + Inter, labels en petites majuscules espacées (« REGISTRE VIVANT », « VÉRIFICATION PUBLIQUE ») | Combinaison devenue un cliché de landing page IA |
| 9 | Scroll fluide Lenis + apparitions `Reveal` sur presque tout | Animation sur tout, sans nécessité |
| 10 | Titres à slogans (« De la coopérative au client, chaque carton laisse une trace ») | Phrase de plaquette, pas une phrase que quelqu'un dit |
| 11 | Aucune histoire concrète : ni produit, ni personne, ni lieu, ni photo | On ne voit pas l'huile d'argan, ni la coopérative, ni le carton |
| 12 | Tableaux de bord : mêmes cartes arrondies, badges pastel, graphiques à barres propres mais neutres | Fonctionnels, mais visuellement interchangeables avec un autre SaaS |

Ce qui marche et qu'il faut garder : la hiérarchie est claire, les états (vide, chargement, erreur) existent,
le résultat de vérification est immédiatement lisible, le mobile 360 px tient, le clair/sombre est lisible.

## Références étudiées (liens utilisés)

Idées prises, aucune mise en page, image ou logo copié.

| Lien | Ce que j'en retiens |
|---|---|
| https://www.sakdim.com/work/argana | Identité d'huile d'argan marocaine : la palette peut venir du paysage (terre, safran, olive), pas d'un dégradé tech. |
| https://miravisions.com/en/work/quedebio | Étiquette d'huile d'argan : un seul flacon, un texte court, des rubriques nettes (origine, volume, usage). |
| https://www.umriden.com/ | Récit « du champ au flacon » : nommer la coopérative, la récolte, la bouteille numérotée ; le QR comme passeport. |
| https://atipus.com/en/projects/editorial-design-art-direction-el-safra | Magazine sur le safran : papiers différents, illustrations commandées, mise en page de lecture. |
| https://packagingoftheworld.com/2021/07/saffos-saffron.html | Étiquette minimaliste safran : pictogramme, typographie forte, beaucoup de vide. |
| https://www.creativeboom.com/inspiration/stamps-by-lennard-makosch | Timbres typographiques : grands caractères, bords perforés, deux encres maximum. |
| https://letterformarchive.org/news/hotel-retro | Étiquettes de bagages anciennes : cadre, petit texte dense, tampon, numéro. |
| https://www.creativeboom.com/news/letterform-archive-has-turned-a-century-of-vintage-hotel-luggage-labels-into-330-gorgeous-stickers | Variantes de couleurs et de lettrages sur une même structure d'étiquette. |
| https://www.girl.studio/work/passport | Langage « document de voyage » : cases à remplir, tampons, perforations, papiers neutres. |
| https://www.attlasdesign.com/articles/passport-design | Passeports : l'illustration fait partie de la page, pas un décor posé dessus ; pages calmes pour recevoir le tampon. |
| https://mindsparklemag.com/designs/passport | Documents anciens : cases, tampons caoutchouc, accents rouges rares. |
| https://www.creativebloq.com/inspiration/editorial-design-inspiration | Grille asymétrique, grands titres, illustrations et photos qui se répondent. |
| https://commons.wikimedia.org/wiki/File:Argan_Oil_Cooperative_01.jpg et `_02.jpg` | Photos réelles de femmes dans une coopérative d'argan (licence vérifiée, voir ci-dessous). |
| https://commons.wikimedia.org/wiki/File:Saffron_threads_in_a_glass_jar_(Viora_Saffron_packaging).jpg | Photo réelle de safran en bocal (CC0), pour un second exemple éventuel. |

Licences vérifiées mais photos non retenues pour les maquettes :
- https://unsplash.com/license — photo Unsplash « Argan oil product display » (Ela De Pure) : marque visible sur l'étiquette.
- https://www.pexels.com/photo/boxes-of-argan-oil-17312557 — Pexels License, marque « Arganim » visible.
Les deux montrent une marque commerciale : je ne les utilise pas pour ne pas mélanger une marque réelle avec un exemple fictif.

## Photos réelles retenues (licence vérifiée)

| Fichier | Sujet | Auteur | Licence | Source |
|---|---|---|---|---|
| `docs/mockups/assets/coop-women-bw.jpg` | Deux femmes d'une coopérative d'argan concassent des amandes (noir et blanc) | Catalin Dordea | CC BY-SA 4.0 | https://commons.wikimedia.org/wiki/File:Argan_Oil_Cooperative_01.jpg |
| `docs/mockups/assets/coop-woman-color.jpg` | Une femme d'une coopérative d'argan, panier d'amandes (couleur) | Catalin Dordea | CC BY-SA 4.0 | https://commons.wikimedia.org/wiki/File:Argan_Oil_Cooperative_02.jpg |
| `docs/mockups/assets/saffron-jar.jpg` | Fils de safran dans un bocal (réserve pour un second exemple) | ulleo | CC0 | https://commons.wikimedia.org/wiki/File:Saffron_threads_in_a_glass_jar_(Viora_Saffron_packaging).jpg |

La licence CC BY-SA 4.0 demande le crédit et le partage dans les mêmes conditions : les photos seront
créditées à l'écran et dans `docs/CREDITS.md`, et l'image redimensionnée / recadrée est publiée sous CC BY-SA 4.0.
Aucune personne générée par IA n'est utilisée.

## Étape 2 — Deux directions

Les deux respectent le brief : fond papier clair, texte encre, un seul accent fort, étiquette et tampon,
mise en page éditoriale asymétrique, histoire d'une bouteille d'huile d'argan de la coopérative à la boutique,
clairement marquée **Exemple** (données fictives), illustrations SVG faites à la main pour ce projet,
phrases courtes et concrètes. Pas de dégradé sombre, pas de halo, pas de carte en verre, pas de rangée de
cartes identiques, pas d'icônes au hasard, pas de statistiques ni de témoignages inventés.

### Direction A — « Le carnet »
> Le carnet de la coopérative : un registre de papier, écrit à la main, avec photos et étiquettes collées.

- **Fond** : papier crème `#F4EEE1` avec un grain fin. **Texte** : encre brune `#1F1C18`.
- **Accent unique** : rouge safran `#B03A1E` (tampons, numéros, soulignés). Vert `#24553F` seulement pour un résultat « authentique ».
- **Typo** : Newsreader (titres, serif éditorial, italique pour l'accent), Work Sans (texte), IBM Plex Mono (codes, dates), Caveat (annotations à la main).
- **Mise en page** : grille 12 colonnes asymétrique ; en-tête de journal avec double filet et numéro de carnet ; photo encadrée comme une photo collée avec du ruban adhésif et une légende manuscrite ; tampon rond « EXEMPLE » ; étiquette produit dessinée comme la vraie étiquette de la bouteille (champs, QR, tampon « Contrôlé »).
- **Histoire** : Amina, coopérative Amal à Taroudant → transporteur Youssef → boutique Atlas à Casablanca → vous. Quatre entrées de carnet numérotées 01–04 avec dates et heures.
- **Honnêteté** : bloc « Ce que le registre sait. Et ce qu'il ne sait pas. »
- **Vérification** : grand tampon rond encreur « DÉJÀ VENDU » (lisible en une seconde), phrase simple, fiche origine / détenteur, historique en lignes datées.
- **Illustration** : bouteille d'huile dessinée au trait (SVG maison, filtre de tremblé), flèche griffonnée, logo noix d'argan.

Maquettes : `docs/mockups/a-landing.png` · `docs/mockups/a-verify.png`
(HTML source : `docs/mockups/a-landing.html`, `docs/mockups/a-verify.html`, `docs/mockups/a.css`)

### Direction B — « Le bordereau »
> Le bordereau de transport : une étiquette de colis, un manifeste, un tampon bleu.

- **Fond** : papier gris chaud `#E8E4DB`. **Texte** : noir encre `#101010`.
- **Accent unique** : bleu de compagnie `#1B3FD0` (tampon, numéros, blocs).
- **Typo** : Archivo (grotesque large, capitales très grasses, condensées), Space Mono (données, dates, codes).
- **Mise en page** : grandes capitales qui débordent, un mot en contour ; photo en bichromie bleue avec bord net ;
  étiquette de colis suspendue par une ficelle (trou, fente, QR, code-barres, bord perforé) ; bande noire de
  quatre étapes 01–04 avec flèches ; fiche produit façon autocollant collé de travers.
- **Histoire** : un carton, dix bouteilles, un seul chemin. Six jours, quatre étapes, mêmes noms fictifs.
- **Honnêteté** : encadré bleu « Ce que ça ne prouve pas ».
- **Vérification** : bandeau tampon bleu à double cadre, « DÉJÀ VENDU » en caractères de 158 px, puis le trajet
  en tableau de manifeste (date, étape, lieu, preuve).
- **Illustration** : carton et flèche dessinés au trait bleu/encre (SVG maison, filtre de tremblé), ligne de trajet griffonnée.

Maquettes : `docs/mockups/b-landing.png` · `docs/mockups/b-verify.png`
(HTML source : `docs/mockups/b-landing.html`, `docs/mockups/b-verify.html`, `docs/mockups/b.css`)

### Comparaison rapide

| | A — Le carnet | B — Le bordereau |
|---|---|---|
| Sensation | chaleureuse, humaine, éditoriale | nette, utilitaire, graphique |
| Accent | rouge safran | bleu de compagnie |
| Titres | serif Newsreader, phrase en minuscules | Archivo capitales condenses, très gros |
| Photo | encadrée, collée, noir et blanc | bichromie bleue, plein cadre |
| Vérification | tampon rond encreur | bandeau tampon + tableau manifeste |
| Risque | moins « produit tech », plus artisanal | plus froid, plus proche d'un document |

## Décision

**Direction A « Le carnet » est choisie et appliquée à toute l'application** (étape 4 de la refonte).
Raison : c'est la direction qui raconte le mieux une coopérative humaine, elle marque fortement le résultat
de vérification (tampon rond lisible en une seconde) et elle tient sur 360 px sans surcharge.

- Jetons Tailwind v4 (`@theme inline`) dans `frontend/src/index.css` : `paper`, `paper2`, `card`, `ink`,
  `soft`, `accent`, `ok`, `warn`, avec un mode sombre (`html.dark`) par variables CSS.
- Polices chargées dans `frontend/index.html` : Newsreader, Work Sans, IBM Plex Mono, Caveat (Google Fonts, OFL).
  Fraunces et Inter ne sont plus chargées.
- `Landing.tsx` : en-tête de carnet, histoire d'une bouteille d'huile d'argan marquée **Exemple**, photo réelle
  encadrée et créditée, tampon « Exemple », bouteille et flèche dessinées (SVG maison), bande « Le registre en
  direct » (vrais chiffres), parcours 01–04, étiquette produit avec QR d'exemple, note honnête, CTA.
  Lenis, le carton animé, le halo et les apparitions `Reveal` ne sont plus utilisés sur la page d'accueil.
- `VerificationPage.tsx` : grand tampon rond `role="img"` (aria-label « Résultat : … »), libellés français
  inchangés, historique en frise, enregistrement et signalement conservés.
- `ui.tsx`, `Charts.tsx`, `App.tsx`, `Auth.tsx`, tableaux de bord, `OrderParts.tsx`, `CustomerSpace.tsx`,
  `wallet-ui.tsx`, `action.tsx` : couleurs en jetons (plus de valeurs hexadécimales en dur), coins carrés,
  en-tête à double filet, titres Newsreader.
- Photos : `frontend/public/photos/coop-women-bw.jpg` et `qr-exemple.png` (copiées depuis `docs/mockups/assets/`),
  créditées à l'écran et dans `docs/CREDITS.md`.
- Contrôle : 72 captures régénérées (360/1440, clair/sombre) et regardées ; deux défauts corrigés :
  la bouteille dessinée recouvrait la légende de la photo (légende décalée) et la frise des étapes de commande
  débordait sur 360 px (grille 2 colonnes sur mobile). `scripts/e2e-ui.sh` : 9 tests réussis, aucune alerte de
  débordement.
