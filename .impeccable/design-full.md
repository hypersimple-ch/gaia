# Design System: Gaia

*Le guide complet du design de Gaia. [`DESIGN.md`](../DESIGN.md) fait foi : valeurs, fiches, règles.
Ce guide ajoute l’intention, le vocabulaire et ce qui n’est pas encore codé. Aligné le 23.12.2026
sur `DESIGN.md` et sur les décisions de design prises jusqu’à cette date.*

*Les titres de section restent en anglais : l’outil Impeccable les lit tels quels.*

*Ordre d’autorité, du plus fort au plus faible :*

1. *les tickets, pour ce que fait un écran, et leur note « Interface », pour un écran pas encore codé ;*
2. *`DESIGN.md` ;*
3. *ce guide ;*
4. *les maquettes du tour 10, qui illustrent. Ce qu’elles ne montrent plus est listé dans
   [leur note de livraison](../docs/design/gaia-2026-11-25/README.md#ce-que-les-maquettes-ne-montrent-plus).*

*Ce fichier va avec le [`PRODUCT.md`](../PRODUCT.md) de la racine, qui dit pour qui et pour quoi Gaia est
faite. Il est accompagné de `.impeccable/design.json`, que l’outil lit avec lui.*

*Il décrit le thème par défaut de l’espace d’entreprise (`apps/web`). La
[section Console fournisseur](#console-fournisseur) dit ce qui est propre à `apps/provider`.*

*Pour coder un écran : (1) lire la note « Interface » du ticket, (2) prendre les valeurs dans l’en-tête de
`DESIGN.md`, (3) reprendre les composants de `@gaia/ui`, (4) appliquer « Règles d’affichage », (5) vérifier
avec une autre couleur que celle de Gaia, à 390 et à 1366 px. Les maquettes sont des pages fixes à contenu
fictif : ne pas copier leur CSS, il porte l’historique de dix tours. Une valeur marquée « ??? » dans une
maquette n’est pas décidée : ne pas l’inventer.*

## Overview

**Creative North Star: "La page de travail"**

L’écran se lit comme une page de document posée sur un bureau rangé : du texte noir sur du blanc, des
filets fins, presque pas de boîtes. La réponse de Gaia vient d’abord, sans bulle ni avatar ; ce que Gaia a
fait pour l’obtenir et ses sources viennent dessous. Les outils (modèle, mémoire, crédits) restent à portée,
jamais devant la conversation.

Une seule couleur primaire marque l’action principale et la sélection, et donne leur teinte aux nuances de
marque de l’espace. Le rouge signale une erreur, ou une commande qui supprime ou qui coupe. Le public mêle
des habitués des assistants et des débutants : l’écran doit rester évident pour un débutant sans freiner un
habitué. Il ne doit être ni technique (jargon, panneaux, réglages partout), ni grand public (gadget), ni
chargé.

**L’interface prend l’apparence de l’entreprise cliente.** Chaque espace porte le nom, le logo et la couleur
primaire de l’entreprise qui l’utilise. Ce sont des paramètres, réglés par l’équipe Gaia pour chaque client :
aucun n’est écrit en dur dans un composant. Ce guide donne les valeurs de la marque Gaia, qui sert de thème
par défaut. Ce qui ne change pas d’un client à l’autre : l’assistant s’appelle Gaia, la typographie, les gris
du texte, les rouges, les arrondis et la mise en page.

L’application ne reprend pas les effets du site web de Gaia : pas de titres brouillés, de boutons aimantés ni
de flous.

**Key Characteristics:**
- La conversation occupe une colonne de lecture étroite, au milieu d’une zone blanche.
- Noir sur blanc ; la couleur primaire marque l’action principale et la sélection, et teinte les nuances de marque.
- Le rouge est réservé aux erreurs et aux commandes qui suppriment ou qui coupent.
- Des angles continus partout : des rectangles aux coins doux pour ce qu’on touche, de grands rayons pour les surfaces ; seul ce qui est un cercle reste un cercle.
- Des filets de 1 px plutôt que des cartes ; les ombres sont réservées à ce qui flotte.
- Les mêmes informations à l’ordinateur et au téléphone : seule la mise en page s’adapte.
- Le nom, le logo et la couleur sont ceux du client : trois paramètres par espace.

## Colors

Noir et blanc, une couleur primaire propre à l’espace, et des rouges pour ce qui ne va pas ou ce qui supprime.
Les valeurs sont dans l’en-tête de `DESIGN.md`.

### Primary
- **Nuit** (`nuit`, `#263E6C`) : la couleur primaire de Gaia, celle de la console et d’un espace sans couleur
  enregistrée. Dans un espace, les fiches qui disent `nuit` prennent la couleur primaire de l’entreprise,
  corrigée si elle se verrait mal. Elle va au bouton principal de la vue, à « Envoyer » et aux marques de
  sélection (onglet choisi, case cochée, interrupteur).
- **Nuit doux** (`nuit-doux`, `#E5E8ED`) : le fond d’un numéro de source, du mot cherché dans les résultats et
  des boutons à pictogramme du chat au survol. C’est une nuance de marque : elle garde sa clarté et prend la
  teinte de l’entreprise.
- **Survols** (`survol-principal`, `survol-secondaire`, `survol-barre`) : le fond d’un bouton principal, d’un
  bouton secondaire et d’un lien de la barre latérale sous la souris.

### Secondary
- **Rouge** (`rouge`, `#D4574E`) : un trait ou un pictogramme, jamais un texte (3,98:1 sur blanc, calculé). Il
  dessine le contour d’un bouton destructif, le pictogramme d’une entrée de menu qui supprime, le cadre et le
  pictogramme de l’alerte de crédits du chat, et le pictogramme d’un statut en problème de la console.
- **Rouge texte** (`rouge-texte`, `#B9453B`) : le seul rouge de texte. Message sous un champ, libellé d’un champ
  invalide, bouton et entrée de menu qui suppriment ou qui coupent, problème à corriger dans la console. Une
  erreur écrite en rouge le garde pour son cadre et son pictogramme.
- **Rouge fond** (`rouge-fond`, `#FDF5F4`) : le fond d’une erreur, et celui d’un bouton destructif survolé.
- **Rouge bouton fond** (`rouge-bouton-fond`, `#FAEBEA`) : le fond d’un bouton destructif au repos.

### Neutral
- **Obsidienne** (`obsidienne`) : tout le texte, les bulles d’aide, la jauge à partir de 80 %, le voile des
  dialogues (à 32 %).
- **Blanc** (`blanc`) : la zone de travail, les cartes, les dialogues, les menus, la ligne en cours d’une barre
  latérale.
- **Gris texte** (`gris-texte`) : texte secondaire (6,13:1 sur blanc, calculé), pictogrammes discrets, bordure
  des boutons secondaires, bord d’un champ survolé, remplissage des jauges.
- **Gris champ** (`gris-champ`, `#757D89`) : bordure des champs, de la zone de saisie du chat, des cases et des
  boutons radio, interrupteur éteint, cadre d’une information (4,16:1 sur blanc, calculé). Dans un espace, il
  prend la teinte de l’entreprise et garde au moins 3:1.
- **Gris clair** (`gris-clair`) : bordure des étiquettes de droit.
- **Gris contour** (`gris-contour`) : contour de la ligne en cours d’une barre latérale, des suggestions, de la
  recherche de l’historique au repos, de « Revenir en bas », de la plaque d’un logo ; curseur de défilement.
- **Gris filet** (`gris-filet`) : filets de séparation, bordure des dialogues et des menus, piste des jauges,
  squelettes.
- **Fond neutre** (`fond-neutre`) : bandeau des en-têtes de tableau, champ non modifiable, champ survolé, choix en
  cours dans un menu, note de la console.
- **Bulle de l’utilisateur** (`bulle-utilisateur`) : le fond de sa demande et celui des initiales du compte.
- **Barre latérale** : un dégradé vertical de `barre-haut` à `barre-bas` (atteint à 60 % de la hauteur), séparé de
  la zone blanche par un filet `barre-filet`.
- **Page de connexion** : voir le dégradé à deux arrêts dans « Personnalisation par client ».

### Variables de thème Gaia

Le thème partagé [`@gaia/ui/styles.css`](../packages/ui/src/styles.css) définit les surfaces et les contrôles des
deux applications. Les couleurs dérivées de l’espace sont aussi transmises aux dialogues et aux menus ouverts
dans un portail.

| Variable Gaia | Jeton |
|---|---|
| `--surface` | `blanc` |
| `--foreground` | `obsidienne` |
| `--muted` | `gris-texte`, aussi pour le texte indicatif des champs |
| `--border` | `gris-filet` |
| `--accent` | La couleur primaire de l’espace, corrigée |
| `--focus` | La couleur primaire foncée vers `obsidienne` : l’anneau de focus |
| `--accent-foreground` | Le texte posé sur la couleur primaire |
| `--rouge`, `--rouge-texte`, `--rouge-fond` | Les jetons du même nom |
| `--field-border` (1 px) | `gris-champ` |
| `--radius` | `rounded.surface` (16 px sans angles continus) |
| `--field-radius` | `rounded.controle` (10 px sans angles continus) |

Un contrôle rempli de la couleur du client (bouton principal, « Envoyer », case cochée) n’a pas de bordure d’une
autre teinte : c’est la couleur elle-même qui est corrigée. Trop pâle, elle est assombrie jusqu’à 1,30:1 de
contraste avec le blanc, teinte et saturation gardées ; grise (moins de 16 % de saturation) et plus claire que
`#404040`, elle est amenée à cette clarté, avec un texte blanc. Les écrans peignent cette couleur primaire
corrigée ; la couleur enregistrée ne change pas.

### Named Rules
**La règle « une seule couleur ».** La couleur primaire sert au bouton principal de la vue, à « Envoyer » et aux marques de sélection. Dans l’espace, les nuances de marque reçoivent aussi sa teinte, à clarté fixe : le haut du dégradé de la page de connexion, l’ombre de sa carte, la barre latérale, la bulle du message envoyé, les bords des champs, les survols et la pastille d’initiales. Garder les titres, le texte et ses gris, les filets et les panneaux blancs hors de la teinte.

**La règle « le rouge veut dire erreur ou suppression ».** Tout texte rouge est en `rouge-texte` : le message sous un champ, un libellé invalide, une commande qui supprime ou qui coupe, un problème à corriger dans la console. `rouge` ne colore qu’un trait ou un pictogramme. Dans un encadré d’erreur, le texte reste en obsidienne, accompagné d’un pictogramme. Jamais la couleur seule.

**La règle « pas de vert, pas d’orange ».** Ni couleur de succès ni couleur d’avertissement. Un fait accompli est une coche.

**La règle « une exception s’écrit dans DESIGN.md ».** Une valeur hors des jetons, admise pour une bonne raison (les couleurs de marque du logo Google), s’inscrit dans la liste `exceptions` de l’en-tête de `DESIGN.md`, avec sa raison. Aucun autre moyen ne tait un écart, et une exception qui ne couvre plus rien est signalée. Seul le responsable du design en ajoute une.

## Typography

**Display Font:** Outfit (repli : system-ui, sans-serif), graisse 600
**Body Font:** Geist (repli : system-ui, sans-serif), graisses 400, 500 et 600
**Code Font:** Geist Mono (repli : ui-monospace, monospace), graisse 400

**Character:** Outfit donne aux titres la voix de la marque, ronde et posée ; Geist porte tout le reste, neutre
et très lisible en petit. Geist Mono sert au seul code : celui des réponses du chat (#318) et, dans la console, les
identifiants de modèle. Licence SIL OFL 1.1 pour les trois. La typographie reste celle de Gaia dans l’espace de tous
les clients. Si ces polices arrivent après le premier affichage, l’écran garde les polices de repli jusqu’à la
navigation suivante.

### Hierarchy
- **Display** (Outfit 600, 30 px au plus, 1,15) : la phrase d’accueil de la conversation vide. Un seul par écran ;
  24 px sur téléphone.
- **Headline** (Outfit 600, 26 px, 1,15) : le titre de la carte de connexion, et le nom de l’entreprise quand il
  s’affiche.
- **Title** (Outfit 600, 20 px, 1,2) : le titre de l’écran dans l’en-tête, le titre d’un dialogue, une partie de
  l’administration.
- **Subtitle** (Outfit 600, 19 px, 1,3) : un titre de partie à l’intérieur d’une page (« Connexions » dans les
  réglages, les parties de « Nouvel espace »).
- **Figure** (Outfit 600, 22 px, chiffres tabulaires) : les grands nombres de la bande des crédits.
- **Body** (Geist 400, 15 px, 1,55) : la conversation et tout le texte courant. Texte d’explication : 66 caractères
  par ligne au plus.
- **Body tactile** (Geist 400, 16 px) : le texte des champs sur un écran tactile. En dessous de 16 px, Safari sur
  iPhone agrandit la page.
- **Body strong** (Geist 500, 15 px) : un mot important, la conversation ouverte, le titre d’un état vide.
- **Body small** (Geist 400, 13,5 px) : informations secondaires, sources, ligne sous une réponse.
- **Label** (Geist 500, 14 px) : étiquette d’un champ, texte d’un bouton, onglet.
- **Table header** (Geist 600, 13 px, gris texte) : les en-têtes de tableau. Sans capitales ni interlettrage.
- **Code** (Geist Mono 400, 13,5 px, 1,5) : les blocs de code des réponses du chat. Un bout de code dans une phrase
  prend 0,875 fois la taille de sa phrase. Une citation se signale par un trait de 1 px en gris champ à sa gauche ;
  son texte est en gris texte et en italique.

### Named Rules
**La règle « tout en rem ».** Les tailles sont données en `rem` : elles doivent suivre le réglage « taille du texte » de l’utilisateur. Les pixels ci-dessus valent pour 1 rem = 16 px.

**La règle « le souligné mène ailleurs ou agit dans la ligne ».** Le soulignement signale un lien dans un texte, quelle que soit sa balise, et une action présentée comme du texte (bouton tertiaire, action d’un tableau). Au survol d’une action, le trait passe à 2 px et le texte s’épaissit, sans changer la largeur. Les autres boutons, les entrées de navigation et de menu et les onglets ne sont jamais soulignés, même au survol.

**La règle « un titre, une police ».** Outfit pour les titres et les grands nombres, jamais pour un bouton, un champ ou un texte courant.

## Layout

Deux colonnes : une barre latérale de 280 px et la zone de travail, qui prend le reste. Sur ordinateur, la barre se
replie en une bande de 64 px. Au téléphone (sous `48rem` dans l’application, `60rem` dans la console), elle devient
un tiroir, derrière un bouton placé dans une bande en haut de la page. Un écran montre les mêmes informations à
toutes les largeurs.

- **En-tête** de la zone de travail : 56 px de haut au moins, filet dessous ; le titre à gauche, le menu des autres
  actions à droite.
- **Chat :** les échanges dans une colonne de 720 px au plus, centrée, espacés de 18 px. La zone de saisie flotte
  sous le fil, dans la même colonne, à 26 px du bas ; le fil s’efface sur ses 32 derniers pixels au-dessus d’elle.
  Conversation vide : la phrase d’accueil, la zone de saisie et les suggestions au milieu de l’écran.
- **Administration :** une rangée d’onglets de 47 px sous l’en-tête, puis le contenu avec 40 px de marge (24 px sous
  1100 px de large, 16 px sous 600 px), sur toute la largeur à côté de la barre latérale, sans plafond. Rien n’y est
  étiré : seuls les tableaux et les filets vont jusqu’au bord ; les paragraphes, les formulaires et les champs
  gardent leur propre largeur ; un encadré posé dans la page a la largeur de son texte.
- **Réglages et recherche :** une seule colonne de 760 px au plus, alignée à gauche de la zone de travail, sans
  onglets.
- **Mémoire** (#46, #47, pas encore codée) : deux onglets, « Ma mémoire » et « Mémoire de l’entreprise » ;
  l’interrupteur « Mémoire personnelle », avec sa portée écrite dessous, à droite du texte d’introduction ; puis la
  recherche et le filtre ; puis les souvenirs dans un tableau.
- **Sections :** « Administration », « Réglages », « Mémoire » et la recherche remplacent le chat dans la zone de
  travail ; la barre latérale reste en place. Un second appui sur la commande qui a ouvert la section ramène là où
  l’on était.
- **Connexion :** une carte de 420 px au milieu de l’écran, la marque au-dessus. Deux pages : l’adresse, puis le mot
  de passe, avec l’adresse rappelée et « Modifier ».
- **Barre latérale :** de haut en bas, la marque de l’espace (132 px de large au plus) et le bouton qui replie la
  barre, « Rechercher », « Nouvelle conversation », les conversations groupées par date dans une zone qui défile
  seule, « Supprimer toutes les conversations » (dans le chat seulement), puis la ligne du compte, qui ouvre le menu du
  compte. « Réglages » et « Administration » sont dans ce menu ; « Mémoire » y viendra aussi (#47). Hors du chat,
  « Espace de travail » ramène à la conversation.
- **Tableaux dans une zone étroite :** un tableau ne perd jamais sa colonne principale. De 900 à 1100 px, une colonne
  secondaire se replie sous une autre (la date d’un lien d’invitation sous l’adresse, l’adresse concernée sous le
  changement du journal) ou s’efface (la barre d’une jauge, son pourcentage reste). Quand le tableau a moins de
  36 rem de large (46 rem dans la console), ses lignes s’empilent, chaque valeur précédée de son titre.
- **Densité :** lignes de liste de 34 px (44 px au téléphone) ; lignes de tableau à la hauteur de leur contenu ;
  boutons à texte de 36 px (40 px au téléphone, 44 px à la connexion) ; boutons à pictogramme de 32 px ; champs de
  44 px, 36 px pour la recherche et le filtre d’une liste. Au toucher, chaque commande atteint 44 px par elle-même ou
  par une zone invisible.

Les espacements qui reviennent sont ceux de l’en-tête de `DESIGN.md` (`spacing`).

### Named Rules
**La règle « ça passe à la ligne ».** Un libellé de bouton, une entrée de menu, un message et le titre d’une conversation dans la barre reviennent à la ligne : ils ne sont ni coupés ni abrégés. Un texte sans espace (adresse web, adresse e-mail) peut se couper n’importe où. « … » termine un texte seulement là où une seule ligne tient (le titre dans l’en-tête du chat, l’adresse de la ligne du compte, le nom d’une source), et la valeur entière se lit ailleurs. Les commandes d’une ligne ne sortent jamais de l’écran.

## Elevation & Depth

À plat par défaut. La profondeur vient des filets et de deux fonds (la barre latérale, la zone blanche). L’ombre est
réservée à ce qui flotte au-dessus de la page, avec trois exceptions : la ligne en cours d’une barre latérale et la
plaque blanche d’un logo, en relief, et la carte de connexion, seule sur sa page.

### Shadow Vocabulary
- **Flottant** (`box-shadow: 0 14px 34px rgba(15,17,21,.11), 0 2px 6px rgba(15,17,21,.05)`) : la zone de saisie du
  chat, « Revenir en bas », les menus, les listes, les explications ⓘ et les notifications.
- **Posé au premier plan** (`box-shadow: 0 18px 44px rgba(15,17,21,.10), 0 2px 6px rgba(15,17,21,.04)`) : les
  dialogues, au-dessus d’un voile obsidienne à 32 %.
- **Ligne choisie** (`box-shadow: 0 1px 2px rgba(15,17,21,.20), 0 3px 8px rgba(15,17,21,.14)`) : la ligne en cours
  d’une barre latérale (conversation ouverte, page ouverte), pastille blanche au contour `gris-contour`, dans
  l’application et dans la console ; et la plaque blanche d’un logo trop clair.
- **Carte de connexion** (`box-shadow: 0 0.75rem 2rem #182B4412`) : une ombre large et légère, teintée à la couleur
  de l’espace. Les cartes de connexion et d’invitation la partagent.

### Named Rules
**La règle « l’ombre veut dire que ça flotte ».** Pas d’ombre sur un tableau, un encadré, un bouton ou une carte posée parmi d’autres contenus. Dans une barre latérale, une seule ligne en porte une : celle qui est en cours.

## Shapes

Tous les angles sont **continus** (G2) : la courbe commence plus tôt qu’un arc de cercle et rejoint le bord en
douceur, comme sur les appareils d’Apple. En CSS : `corner-shape: squircle`, en plus de `border-radius`.

À rayon égal, un angle continu paraît plus carré qu’un arc de cercle : il a à peu près la rondeur d’un arc de cercle
d’un rayon moitié moindre (0,54 fois, calculé). La dernière colonne donne le rayon à employer quand le navigateur ne
dessine pas les angles continus. Ces rayons de repli sont des jetons de `rounded` (suffixe `-repli`) dans l’en-tête
de `DESIGN.md`.

| Quoi | Rayon, angle continu | Repli, arc de cercle |
|---|---|---|
| Contrôles sur une ligne : boutons à texte, champs, recherche, lignes de la barre latérale, ligne du compte, suggestions | la moitié de la hauteur (`rounded.controle`) | 10 ou 12 px selon le contrôle (`rounded.controle-repli`, `rounded.controle-haut-repli`) |
| Boutons à pictogramme seul : envoyer, arrêter, revenir en bas, trois points, effacer une recherche | la moitié de la hauteur (`rounded.controle`) : un carré aux coins doux | 10 px (`rounded.controle-repli`) |
| Petites étiquettes : étiquette de droit, « Par défaut », statut de la console | la moitié de la hauteur (`rounded.controle`) | 7 px (`rounded.etiquette-repli`) |
| La zone de saisie du chat | 34 px (`rounded.saisie`) | 22 px (`rounded.saisie-repli`) |
| Surfaces : carte de connexion, dialogues, menus, carte de confirmation, bande des crédits, zones de texte de plusieurs lignes | 26 px (`rounded.surface`) | 16 px (`rounded.surface-repli`) |
| Petits encadrés : signalements, notifications, détails dépliés | 19 px (`rounded.encadre`) | 12 px (`rounded.encadre-repli`) |
| Éléments de menu, bulle d’aide, carte d’un service IA, plaque d’un logo | 16 px (`rounded.element-de-menu`) | 10 px (`rounded.element-de-menu-repli`) |
| Bulle de l’utilisateur | 28 px (`rounded.bulle`), 6 px en bas à droite (`rounded.bulle-coin`) | 18 px (`rounded.bulle-repli`), 6 px en bas à droite (`rounded.bulle-coin`) |
| Ce qui est un cercle sans être un bouton : initiales, interrupteur, bouton radio, numéro de source, jauge, indicateur de travail, pictogramme d’une connexion | cercle (`rounded.cercle`), en arc de cercle | cercle |

**Les contrôles ne sont pas des pastilles.** Avec un rayon égal à la moitié de la hauteur, un arc de cercle donne une
pastille aux bouts ronds ; un angle continu donne un rectangle aux coins doux. C’est la forme voulue pour les boutons
à texte et les champs. Un bouton qui n’a qu’un pictogramme suit la même règle : c’est un carré aux coins doux. Le
repli garde ces formes : un rectangle ou un carré arrondi, pas une pastille ni un rond.

**Dans le code.** Poser les rayons de repli, puis les remplacer là où le navigateur sait faire :

```css
:root { --radius: 16px; --field-radius: 10px; }
@supports (corner-shape: squircle) {
  :root { --radius: 26px; --field-radius: 999px; }
  .surface, .controle { corner-shape: squircle; }   /* pas sur les initiales, l’interrupteur, le numéro de source */
}
```

Prise en charge relevée le 25.11.2026 : Chrome et Edge depuis la version 139 ; pas Safari jusqu’à la version 26.6, ni
Firefox (à revérifier avant le pilote). L’ombre et l’anneau de focus suivent la forme du coin.

Un mot surligné et une case à cocher ont 4 px (`rounded.case`). Une jauge fait 6 px de haut, bouts ronds. Les filets
font 1 px. Les pictogrammes sont au trait de 1,5 px sur une grille de 24 px, affichés à 18 px, plus rarement 14, 15,
16 ou 20 px, bouts et angles arrondis. Ils viennent d’un seul
[sprite](../packages/ui/public/icons.svg), servi depuis la même origine (`/icons.svg#oeil`, par exemple) ; la prop
`name` de `Pictogram` n’accepte que ses identifiants. Le trait suit la couleur du texte.

### Named Rules
**La règle « mêmes arrondis pour tous ».** Le thème Gaia fixe les arrondis. Le fournisseur n’en règle aucun par espace ([#29](https://github.com/hypersimple-ch/gaia/issues/29)).

**La règle « ce qui est rond reste rond ».** L’angle continu ne s’applique pas à ce qui est un cercle sans être un bouton : des initiales, un interrupteur, un bouton radio, un numéro de source, le pictogramme d’une connexion gardent leur arc de cercle. Un bouton suit la règle des contrôles, même s’il n’a qu’un pictogramme.

## Components

Utiliser React Aria Components (RAC) pour les contrôles interactifs, importés depuis `@gaia/ui`. Gaia possède les
styles, y compris le survol, l’appui, le focus visible et les états de validation. Garder les ancres et `Link` de
Next.js pour les destinations, les éléments HTML de structure et les champs cachés natifs (`csrf`, `action`). Les
menus et dialogues ouverts dans un portail reprennent le thème de l’espace affiché.

Les valeurs exactes sont dans les fiches de `DESIGN.md` ; cette section dit à quoi sert chaque pièce.

**La règle « une fiche, ses sélecteurs ».** Chaque fiche de `components` est reliée à l’écran par la clé `selecteurs`
de l’en-tête de `DESIGN.md` : la liste des sélecteurs CSS des éléments qui la portent, ou `prevue` tant qu’aucun écran
ne la montre. `pnpm check:design:screen` compare chaque élément ainsi désigné à sa fiche ; il signale aussi une fiche
que ses sélecteurs ne désignent sur aucun écran, et un élément interactif qu’aucun sélecteur ni aucune exception ne
désigne. Une fiche `-survol` ou `-telephone` remplace la fiche de base sous la souris ou au téléphone.

**Éviter les sauts de mise en page.** Réserver l’espace d’un élément qui apparaît, ou animer tout changement de hauteur
à l’ouverture comme à la fermeture. Sous un champ, une seule ligne est réservée ; un message plus long revient à la
ligne. Dans un dialogue, rien n’est réservé avant les actions : un message qui ne vise pas un champ apparaît quand il
existe. Un changement d’étape, une navigation ou un filtre peuvent changer la hauteur.

**Onglets à contenu asynchrone.** Changer de panneau sans recharger la page : garder le cadre, la barre, les liens
directs et l’historique. Marquer la sélection dès l’activation et faire glisser le soulignement. Au premier chargement,
montrer le titre du panneau et un squelette de même forme ; dès que les données arrivent, les révéler par un fondu de
150 ms. Au retour sur un onglet, garder ses données visibles pendant leur actualisation. Une actualisation n’écrase
jamais un brouillon. Si l’accès est retiré, retirer les données au lieu de les réafficher ; si la session a expiré, la
page part sur l’écran de connexion.

`GaiaScreen` reçoit le nom, le logo et la couleur déjà validés par l’application. `GaiaPanel` structure la page. Les
applications gardent les requêtes, les redirections et les règles d’accès.

### Buttons
Francs et calmes : un rectangle plein aux coins doux pour l’action principale, un contour pour le reste.
- **Shape :** rectangle aux coins doux (rayon de contrôle, angle continu) ; 36 px de haut sur ordinateur, 40 px au
  téléphone, 44 px et toute la largeur sur les cartes de connexion et d’invitation. Libellé en Geist 500.
- **Principal (`primary`) :** fond en couleur primaire. Un seul par vue.
- **Secondaire (`secondary`) :** fond blanc, bordure de 1 px en gris texte, texte obsidienne.
- **Tertiaire (`ghost`) :** du texte obsidienne souligné, sans fond ni bordure, dans tous ses états. Pour une action
  dans une phrase ou dans une ligne de tableau (« Modifier les droits », « Annuler l’invitation »). Il reste un bouton
  HTML ; pour mener à une page, utiliser un lien.
- **Destructif (`destructive`) :** fond `rouge-bouton-fond`, texte `rouge-texte`, contour `rouge`, les mêmes dans tous
  les espaces. Pour le bouton qui supprime ou qui coupe pour de bon, le plus souvent dans le dialogue de confirmation
  (« Supprimer », « Déconnecter »). La commande qui ouvre ce dialogue peut rester discrète : un bouton secondaire, du
  texte souligné ou du texte gris.
- **À pictogramme seul** : un nom accessible, une cible carrée de 32 px, le pictogramme en gris texte, sans fond au
  repos. Le pictogramme ne grandit pas au survol. Exceptions de taille : « Envoyer » et « Revenir en
  bas » (36 px), les commandes de la barre repliée (40 px), le bouton du tiroir (44 px).
- **Actualisation manuelle :** un bouton discret avec le pictogramme `refaire`, en obsidienne, sans texte visible, un
  seul par page quand il relit toute la page. En attente, l’anneau de chargement remplace le pictogramme sans changer
  ni les dimensions ni le nom. Après un échec en arrière-plan, garder les dernières données et le même bouton, nommé
  « Réessayer » ; si le premier chargement échoue, un bouton avec le libellé visible « Réessayer ». Dans l’édition des
  limites, « Actualiser les limites » réinitialise le brouillon ; le réessai de lecture, à côté de son message, le garde.
- **Envoyer :** un carré de 36 px en couleur primaire. Tant qu’il n’y a rien à envoyer, il garde sa couleur, estompé.
  Pendant une réponse, il devient « Arrêter » : le même bouton, avec un carré à la place de la flèche.
- **Désactivé :** estompé à 50 %. **En attente :** le bouton reste en place, plus pâle, garde le focus et ne
  peut pas être pressé deux fois ; la place de l’anneau est réservée.
- **Appui :** le bouton rétrécit de 3 %, sauf en mouvement réduit.
- **Focus :** anneau de 2 px, décalé de 2 px, dans une teinte foncée de la couleur primaire.

### Chips
- **Source** (#41, pas encore codée) : une pastille par source, avec son numéro dans un petit cercle nuit doux. Un nom
  trop long finit par « … » et se lit en entier dans l’infobulle.
- **Suggestion** (conversation vide) : 34 px de haut, bordure gris contour.
- **Étiquette de droit** (« Administrateur », « Designer ») : 24 px de haut, bordure gris clair, Geist 500 de 13 px.
- **« Par défaut »**, dans la liste des modèles : bordure gris contour, Geist 500 de 13 px, gris texte.
- **Initiales :** un cercle de 28 px, deux lettres en Geist 600 obsidienne, fond `bulle-utilisateur`, sans bordure.

### Cards / Containers
- **Carte de confirmation** (avant toute action qui crée ou modifie) : bordure de 1 px en gris texte, rayon de surface,
  un titre avec son pictogramme, texte limité à huit lignes avec « Tout afficher », pied avec le bouton principal,
  « Annuler » et un rappel en gris texte. Sans bande d’en-tête, sans étiquette, sans ombre. La carte reste entière une
  fois l’action faite. Bordure rouge si l’action a échoué, même en partie, ou si son résultat est incertain. Pas encore
  codée (#48).
- **Dialogue :** 520 px, bordure gris filet, ombre « posé au premier plan », boutons en bas à droite. Au téléphone,
  posé au bas de l’écran, sur la largeur moins ses marges. Si la hauteur manque, il défile d’un seul tenant.
- **Carte de connexion :** 420 px, même bordure, son ombre propre, marges intérieures de 32 px (20 px au téléphone).
- **Menu :** bordure gris filet, ombre « flottant », éléments au rayon `element-de-menu`.
- **Bande des crédits :** un seul cadre gris filet au rayon de surface, et ses nombres séparés par des filets.

### Inputs / Fields
- **Style :** fond blanc, bordure de 1 px en gris champ, rayon de contrôle, 44 px de haut, dans un dialogue aussi ; 36 px
  pour chercher dans une liste. Étiquette au-dessus en 14 px, aide dessous en gris texte.
- **Plusieurs lignes :** rayon de surface au lieu du rayon de contrôle.
- **Survol :** bord gris texte et fond neutre, sauf la zone de saisie du chat et la recherche de l’historique.
- **Erreur :** bordure en `rouge-texte` ; dessous, à la place de l’aide, une phrase courte dans la même couleur, sans
  pictogramme obligatoire. Le libellé invalide peut aussi la prendre. `FieldFeedback` réserve une ligne. Un refus qui
  vaut pour plusieurs champs s’écrit une fois, sous le groupe (`GaiaFieldGroup`).
- **Bouton intégré à un champ :** transparent au repos, au survol, au focus et à l’appui. L’œil du mot de passe garde sa
  position, son nom et son état.
- **Adresse e-mail en lecture seule :** fond neutre, texte gris texte. On peut la sélectionner pour la copier ; elle
  n’est pas un arrêt du clavier, et le survol l’affiche en entier. À la connexion, elle est réunie avec « Modifier »
  dans une même bordure ; quand « Modifier » reçoit le focus au clavier, l’anneau entoure l’ensemble. Dans une
  invitation, elle porte un cadenas et n’a pas de bordure.
- **Valeur à copier** (`CopyableField`) : fond neutre, bouton `copier` à droite ; après la copie, une coche et « Copié »
  pendant deux secondes.
- **Case et bouton radio :** 18 px, bordure gris champ ; cochés, ils prennent la couleur primaire. L’aide d’une case suit
  son libellé.
- **Interrupteur :** 28 × 16 px, couleur primaire allumé, gris champ éteint. En attente, il garde l’état confirmé et
  l’anneau suit son libellé.

### Navigation
- **Marque de l’espace :** en haut de la barre latérale et au-dessus de la carte de connexion. Le logo du client, seul
  ; son nom ne s’affiche que s’il n’a pas de logo, si le logo ne se charge pas, ou si la console a coché « Afficher
  aussi le nom de l’entreprise ». Le logo tient dans sa place sans être déformé, quelles que soient ses proportions.
  Un logo trop clair est remplacé, recoloré ou posé sur une plaque blanche : voir « Marque de l’espace » dans
  `DESIGN.md`.
- **Barre latérale :** lignes de 34 px au rayon de contrôle ; la ligne en cours est blanche, en relief, en graisse
  500, avec un contour `gris-contour` et l’ombre « ligne choisie ». « Nouvelle conversation » est un bouton secondaire
  ; « Rechercher », un champ de 36 px. « Mémoire » est dans le menu du compte, plus dans la barre (#47, pas encore
  codée).
- **Barre repliée :** une bande de 64 px avec les mêmes commandes, dans le même ordre, en boutons de 40 px à infobulle.
- **Tiroir :** au téléphone, la barre entre par la gauche et pousse la page, dont un bout reste visible sous un voile.
- **Ligne du compte :** en bas de la barre, sous un filet : les initiales, l’adresse, une ligne de détail (les crédits
  dans le chat, « Super administrateur » dans la console) et le pictogramme `chevrons`. Elle ouvre le menu du compte
  au-dessus d’elle.
- **Onglets** (administration, fiche d’un espace) : texte en Geist 500 de 14 px, gris texte ; l’onglet choisi est en
  obsidienne, avec un trait de 2 px en couleur primaire. Le libellé n’est pas souligné. Au téléphone, la rangée défile.

### Saisie du chat
La pièce maîtresse : une boîte blanche flottante, bordure gris champ, rayon `saisie`, ombre « flottant » ; en couleur
primaire quand on y écrit. Le texte en haut ; dessous, une ligne discrète : « + » pour joindre (#41), le choix du modèle,
l’interrupteur « Mémoire personnelle pour cette conversation », seulement avant le premier message (#47), puis le bouton
d’envoi à droite. Sur ordinateur, Entrée envoie et Maj + Entrée va à la ligne ; sur un écran tactile, Entrée va à la
ligne et seul le bouton envoie. Limites atteintes : un encadré d’erreur au-dessus le dit, le texte reste lisible mais ne
se modifie plus, et « Envoyer » est désactivé.

### Échanges
- **Demande de l’utilisateur :** bulle à droite, 520 px au plus.
- **Réponse de Gaia :** du texte, sans bulle, sans avatar, sans logo. Chaque fait tiré d’un document portera le numéro de
  sa source (#41).
- **Pendant que Gaia travaille :** l’indicateur de travail (`GaiaWorkIndicator`, l’anneau de Gaia) et une ligne au
  présent, « Gaia réfléchit… ». Au premier mot de la réponse, la ligne disparaît ; un curseur en couleur primaire suit
  le texte.
- **Sources** (#41, pas encore codées) : repliées. À la fin de la réponse, un bouton « 3 sources » les déplie dessous,
  avec une phrase au passé qui dit ce que Gaia a consulté. Ce qui n’a pas pu être lu est toujours visible, dans un
  encadré.
- **Sous une réponse :** une ligne discrète en gris texte : copier, refaire, « 3 sources », « Mémoire ». Les deux
  derniers ne sont pas encore codés (#41, #47). Les versions d’une réponse se parcourent par deux flèches et un
  compteur (« 1 / 2 »), après « Régénérer ». Le modèle qui a répondu n’est pas écrit.
- **Modifier une demande :** elle est entourée d’un anneau en couleur primaire, et les messages qui la suivent sont
  estompés : l’envoi refait la suite.
- **Contexte résumé :** « Début de la conversation résumé », dans un petit encadré gris filet qui se déplie.
- **Revenir en bas :** un bouton blanc de 36 px au-dessus de la zone de saisie, dès qu’on est remonté dans la
  conversation.

### Signalements
| Niveau | Fiche | Aspect |
|---|---|---|
| Il manque quelque chose, mais on peut continuer | `alert` | cadre `rouge` de 1 px, fond blanc, pictogramme `rouge`, texte obsidienne (alerte de crédits du chat) |
| Une erreur, un blocage, une perte définitive | `alert-grave` | cadre `rouge-texte` de 1 px, fond `rouge-fond`, pictogramme `rouge-texte`, texte obsidienne |
| Une information, un fait accompli | `alert-info` | cadre `gris-champ` de 1 px, fond blanc, pictogramme (« i » ou coche) |
| Une information de second plan (console) | `alert-note` | cadre `gris-filet` de 1 px, fond neutre |

Le rouge est réservé à ce qui demande une action ou empêche d’avancer. Un état voulu par l’utilisateur (mémoire éteinte,
compte non connecté) n’est pas une erreur : niveau « information » ou simple texte gris. Un état de la conversation
(« Génération arrêtée. ») est une ligne de texte, sans cadre.

### Confirmation d’une action réussie
Hors du chat, une action réussie se confirme toujours de la même façon : une notification (`ActionToast`) avec une coche,
un titre court et un détail facultatif. Elle descend du haut, centrée sur la zone de travail, avec l’ombre « flottant »,
et part après un délai, suspendu tant qu’elle a le focus du clavier. Une erreur prend le cadre et le fond d’un signalement
grave et reste jusqu’à sa fermeture ou au prochain essai. `ActionToast` annonce la notification sans prendre le focus ; F6
y mène, et sa fermeture rend le focus à l’élément quitté. Elle peut porter un lien vers la suite (« Voir le journal »). Une
petite croix la ferme, au coin supérieur droit : visible au survol et au focus, toujours visible au toucher. Pas de bouton
« Annuler » quand l’action est définitive. Exemples : « Conversation supprimée. », « Limites enregistrées ».

Si l’enregistrement échoue dans un dialogue : le dialogue reste ouvert, le texte saisi est gardé, un message dit quoi
faire.

### Chargement
Un contenu qui se charge montre un squelette de la même forme : lignes d’un tableau, conversation qui s’ouvre, historique,
réglages. Il pulse doucement, il est masqué aux lecteurs d’écran, et le chargement leur est annoncé. Une recherche montre
une ligne en gris texte, précédée de l’anneau qui tourne : « Recherche… ». Une action en attente montre l’anneau dans son
bouton. En mouvement réduit, le squelette est immobile, et l’anneau pâlit et revient au lieu de tourner.

### Dialogues de confirmation
- Titre en forme de question, la chose concernée rappelée dessous, puis ce qui part et ce qui reste. « Annuler » à gauche
  du bouton d’action, à la hauteur des autres boutons.
- **Suppression :** le bouton d’action est le bouton destructif, et le dialogue s’ouvre avec le focus sur « Annuler ».
- **Départ d’une personne** (#55, pas encore codé) : un signalement grave dans le dialogue, avec la liste de ce qui part et
  de ce qui reste, puis le bouton destructif. Pour le départ d’une personne, il faut en plus écrire son adresse e-mail ;
  le bouton reste désactivé jusque-là.
- **Fermer :** « Annuler », Échap et un clic à côté ferment sans rien envoyer. Tant qu’un texte n’est pas enregistré, seul
  « Annuler » ferme ; pendant l’envoi, rien ne ferme. Le focus revient à la commande qui a ouvert le dialogue.
- Un dialogue ne s’ouvre que pour confirmer ou pour un court formulaire. Renommer se fait sur place, sans dialogue.

### Menus
Surface blanche, bordure gris filet, rayon de surface, ombre « flottant », 6 px de marge intérieure ; éléments au rayon
`element-de-menu`. Les entrées qui suppriment ou qui coupent sont en dernier, après un filet, en `rouge-texte`. Une entrée
n’a jamais de points de suspension, même si elle ouvre un dialogue : « … » dit seulement qu’une action est en cours.
- **Choix du modèle :** s’ouvre au-dessus de la zone de saisie. Par modèle : le nom en graisse 500, l’étiquette « Par
  défaut », une description courte et le coût relatif en gris texte ; le modèle choisi a un fond neutre et une coche en
  couleur primaire. En bas, après un filet, une phrase dit que le choix vaut pour les prochains messages.
- **Actions d’une ligne** (conversation, espace) : l’action principale de la ligne, s’il y en a une, est en clair, en
  texte souligné ; les autres sont derrière trois points, au bout de la ligne. Une invitation montre ses trois actions
  en clair. Dans l’historique, les trois points se montrent au survol, au clavier et sur la conversation ouverte ; au
  toucher et dans un tableau, ils sont toujours visibles.
- **Menu du compte :** ouvert par la ligne du compte, au-dessus d’elle et aussi large qu’elle, ou par les initiales de
  la barre repliée. En tête, l’adresse et le détail en gris texte ; puis « Réglages », « Administration »
  (administrateurs), « Donner votre avis » (si l’espace recueille les avis), un filet et « Se déconnecter », chacun
  avec son pictogramme.
- **Filtre d’une liste :** une liste déroulante de 36 px (`GaiaSelect`), avec son étiquette, qui dit le choix en cours.

### Recherche
- « Rechercher », dans la barre latérale du chat, est un champ, avec une croix pour effacer. Dans la barre repliée, dans
  le tiroir et hors du chat, c’est une commande, et le champ est dans la page ou dans la barre du chat.
- Les résultats remplacent le chat dans la zone de travail, dans une colonne de 760 px au plus : une phrase de compte,
  puis une ligne par conversation, séparées par un filet : le titre en graisse 500, la date à droite en gris texte,
  dessous un extrait.
- Le mot cherché est surligné : fond nuit doux, texte obsidienne, angles de 4 px (`search-highlight`).
- Sans résultat : une phrase le dit, et une autre rappelle ce sur quoi porte la recherche.

### Recherche et filtre dans la mémoire
Pas encore codés (#46, #47). Au-dessus du tableau, sur une ligne : un champ de 36 px avec une loupe (« Rechercher dans mes
souvenirs »), puis le filtre (la provenance pour « Ma mémoire », la catégorie pour « Mémoire de l’entreprise »). La liste
se réduit à mesure qu’on écrit ; le mot cherché est surligné comme dans la recherche des conversations, dans le souvenir
et dans sa provenance. Sous le tableau, le compte : « 2 souvenirs sur 4 ». Rien ne correspond : un état vide qui redit ce
qui est cherché, avec « Tout réafficher ». Le journal n’a ni recherche ni filtre.

### Renommer une conversation
Là où le titre est affiché, sans l’ouvrir et sans boutons (#261) : depuis le « … » d’une ligne de l’historique, la ligne
devient un champ de 34 px au moins, dont le texte passe à la ligne comme le titre ; depuis le « … » de l’en-tête, le titre
devient un champ de 40 px sur une ligne, dans la typographie du titre. Le texte reste où était le titre. Entrée enregistre,
Échap annule, quitter le champ enregistre ; un titre vide ou inchangé garde le titre d’avant. Pendant l’enregistrement, le
champ est grisé ; refusé, il garde son texte, avec le message sous lui en rouge texte (fiches `sidebar-item-field`,
`sidebar-item-field-pending` et `title-field` de `DESIGN.md`).

### Lignes de réglage
Pour les réglages personnels (`GaiaSettingsRow`) : une ligne par réglage, séparées par un filet, 16 px au-dessus et
au-dessous, dans une colonne de 760 px au plus. À gauche, un titre en graisse 500 et une explication en 14 px gris texte
(66 caractères par ligne au plus) ; à droite, ses actions, à la hauteur des autres boutons. Une connexion porte en plus un
pictogramme dans un cercle de 36 px et son état sur une ligne (coche et adresse du compte). Un signalement lié à une ligne
se place sous son explication.

### Interrupteur avec libellé
L’interrupteur, puis son libellé (`GaiaSwitch`). Il annonce son état aux lecteurs d’écran (`role="switch"`).

Les deux interrupteurs de la mémoire personnelle écriront leur portée (#47) :
- dans la zone de saisie d’une nouvelle conversation : « Mémoire personnelle pour cette conversation », sur une ligne, en
  gris texte ; il disparaît dès que le premier message est accepté ;
- dans l’écran « Mémoire » : « Mémoire personnelle » en graisse 500 et, dessous, « Pour toutes vos conversations ».

Quand la mémoire est éteinte pour toutes les conversations, l’interrupteur de la zone de saisie est désactivé, en position
éteinte, et une phrase dessous le dit : « Mémoire personnelle éteinte pour toutes vos conversations. », avec le lien
« Ouvrir la mémoire ».

### États vides
Un titre en graisse 500 et une ou deux phrases en gris texte, alignés à gauche, sans illustration ni pictogramme,
56 caractères par ligne au plus (`GaiaEmptyState`). La phrase dit ce qui apparaîtra à cet endroit et comment, pas seulement
qu’il n’y a rien. Dans une liste filtrée ou parcourue par une recherche, l’état vide propose de tout réafficher ; la page
Recherche du chat n’a que ses deux phrases (voir « Recherche »).

### Provenance d’un souvenir
Pas encore codée (#47). Un pictogramme et un nom : une bulle pour une conversation, une feuille pour un document, une
enveloppe pour un e-mail, un crayon pour « Écrit par vous ». Un souvenir corrigé à la main devient « Écrit par vous », à la
date de la correction. « Corriger » est en clair au bout de chaque ligne ; « Voir d’où il vient » et « Supprimer » sont
derrière les trois points. L’écran ne dit pas à quoi un souvenir a servi.

### Tableaux
Sans cartes : un bandeau d’en-têtes en fond neutre, texte gris de 13 px en graisse 600, puis des lignes séparées par un
filet, à la hauteur de leur contenu (`GaiaTable`). Chiffres tabulaires, alignés à droite dans les crédits. Les lignes ne
changent pas de fond au survol ; seules leurs commandes répondent. Une action de ligne est du texte souligné, au bord de sa
colonne. En zone étroite, voir « Layout ».

### Jauges
Une barre de 6 px, piste gris filet, remplissage gris texte ; à partir de 80 %, le remplissage passe en obsidienne et un
pictogramme `alerte` en `rouge-texte` l’accompagne. Jamais plus de 100 % à l’écran.

### Bulle d’aide
Fond obsidienne, texte blanc en 13 px, 260 px de large au plus. Elle nomme une commande à pictogramme seul, après un court
survol et dès le focus au clavier. Une explication plus longue va dans une explication flottante, ouverte par ⓘ
(`GaiaInfoButton`) : surface blanche, 13,5 px.

### Mouvement
Le mouvement dit d’où vient un élément et où il va ; il ne décore pas. Les durées et les courbes ont un nom dans l’en-tête
de `DESIGN.md` (`motion`) : `appui` et `changement` pour ce qu’on touche, `apparition` pour un menu ou un fondu, `entree` et
`sortie` pour un dialogue, une notification, la barre latérale et le tiroir. Une sortie est plus rapide que l’entrée. En
mouvement réduit, rien ne se déplace ni ne change de taille : il reste au plus un fondu.

## Do's and Don'ts

### Do:
- **Do** réserver la couleur primaire au bouton principal de la vue, à « Envoyer » et aux marques de sélection (onglet choisi, case cochée, interrupteur).
- **Do** mettre la réponse d’abord, puis ce que Gaia a fait et les sources.
- **Do** passer le nom, le logo et la couleur primaire par les paramètres de l’espace, les rayons par les variables du thème, et les tailles de texte par des `rem`.
- **Do** donner un angle continu à tout ce qui a des coins, et prévoir le rayon de repli.
- **Do** écrire la portée d’un réglage quand il existe à deux endroits (« pour cette conversation », « pour toutes vos conversations »).
- **Do** confirmer toute action réussie hors du chat par une notification à coche, en haut de la zone de travail.
- **Do** vérifier chaque nouvel écran avec une autre couleur que celle de Gaia, à 390 et à 1366 px.
- **Do** donner à tout signalement un pictogramme et une phrase, en plus de son cadre.
- **Do** garder le texte en obsidienne sur blanc, et le texte secondaire en gris texte.
- **Do** laisser un texte long revenir à la ligne ; là où une seule ligne tient, le finir par « … » et donner la valeur entière ailleurs.
- **Do** donner à tout ce qui se clique un vrai bouton ou un vrai lien, un nom lisible par un lecteur d’écran et l’anneau de focus.
- **Do** ouvrir un dialogue de suppression avec le focus sur « Annuler », et y mettre le bouton destructif (`button-destructive`).

### Don't:
- **Don't** écrire du texte en rouge, sauf pour les champs invalides, les boutons et les entrées de menu qui suppriment ou qui coupent, et les problèmes à corriger dans la console ; ce rouge est toujours `rouge-texte` (`#B9453B`).
- **Don't** couper ni abréger un libellé de bouton ou d’entrée de menu : il revient à la ligne. Pas de « … » en fin de commande ; « … » dit seulement qu’une action est en cours.
- **Don't** ajouter une couleur de succès ou d’avertissement.
- **Don't** mettre le logo ou un avatar devant les réponses de Gaia.
- **Don't** poser une ombre sur ce qui ne flotte pas, sauf la ligne en cours d’une barre latérale, la plaque d’un logo et la carte de connexion.
- **Don't** reprendre les effets du site web : titres brouillés, boutons aimantés, flous.
- **Don't** montrer un mode sombre : il n’est pas dessiné, et la marque n’en a pas encore.
- **Don't** utiliser de code suisse (croix, rouge « suisse », Alpes).
- **Don't** écrire en dur le nom « Gaia » de l’espace, le logo ou la couleur primaire dans un composant.
- **Don't** proposer un réglage d’arrondi par client.
- **Don't** appliquer l’angle continu à un cercle qui n’est pas un bouton (initiales, interrupteur, numéro de source).
- **Don't** cacher l’action principale d’une ligne derrière trois points.
- **Don't** étendre la couleur primaire au-delà du bouton principal, des marques de sélection et des nuances de marque de l’espace.
- **Don't** remplir le fond d’un bouton intégré à un champ, quel que soit son état ; pour l’œil du mot de passe, utiliser l’option explicite de fond transparent.
- **Don't** agrandir un pictogramme de bouton au survol.
- **Don't** afficher dans la console un paragraphe explicatif ou texte d’info en clair au-dessus d’un écran ou d’une section : le placer derrière `GaiaInfoButton` (`@gaia/ui`) ; dans l’application, décider au cas par cas.

## Écrans et maquettes

Les maquettes de référence sont celles du tour 10, dans `docs/design/gaia-2026-11-25/interface/tour-10-2026-11-25/`. Elles
reprennent et remplacent celles du tour 9 (`docs/design/gaia-2026-11-24/`). Télécharger le dossier, puis ouvrir les fichiers
par double-clic. Le code a beaucoup avancé depuis : là où une maquette et `DESIGN.md` diffèrent, `DESIGN.md` fait foi. Les
différences principales sont dans
[« Ce que les maquettes ne montrent plus »](../docs/design/gaia-2026-11-25/README.md#ce-que-les-maquettes-ne-montrent-plus).

| Écran | Maquette | Tickets |
|---|---|---|
| Connexion, page 1 : l’adresse | `connexion-1-adresse.html` | n° 29, 39 |
| Connexion, page 2 : le mot de passe | `connexion-2-mot-de-passe.html` | n° 29 |
| Connexion : erreurs, mot de passe oublié, invitation, première connexion | `connexion-etats.html` | n° 29, 30, 39 |
| Chat : une réponse avec ses sources, une action à confirmer | `chat.html` | n° 33, 43, 48 |
| Chat : conversation vide | `chat-vide.html` | n° 33 |
| Chat : travail en cours, pièces jointes, variantes, limites, erreurs, mémoire éteinte | `chat-etats.html` | n° 33, 34, 38, 41, 47 |
| Chat : recherche en cours, menu d’une conversation, renommer, supprimer, choix du modèle, toutes les sources | `chat-historique-etats.html` | n° 35, 37, 43 |
| Recherche dans les conversations | `recherche.html` | n° 35 |
| Mémoire personnelle, avec recherche et filtre | `memoire.html` | n° 47 |
| Mémoire de l’entreprise, en lecture, avec recherche et filtre | `memoire-entreprise.html` | n° 46 |
| Mémoire : actions d’une ligne, corriger, supprimer, provenance, chercher, filtrer, éteinte, vide | `memoire-etats.html` | n° 46, 47 |
| Réglages personnels | `reglages.html` | n° 35, 40 |
| Réglages : connecter, réautoriser, déconnecter, tout supprimer, menu du compte | `reglages-etats.html` | n° 35, 40 |
| Administration : utilisateurs | `administration-utilisateurs.html` | n° 30, 55 |
| Administration : crédits | `administration-credits.html` | n° 31, 36 |
| Administration : mémoire de l’entreprise | `administration-memoire.html` | n° 46 |
| Administration : journal | `administration-journal.html` | n° 30 |
| Administration : inviter, droits, départ, limites, publication, journal vide | `administration-etats.html` | n° 30, 31, 36, 46, 55 |

Les planches du tour 9 reprises dans ce dossier (`chat-etats.html`, `connexion-etats.html`, `administration-etats.html`)
citent les anciens tickets, n° 1 à 27, fermés depuis ; leur chapeau le dit.

Sans maquette : la section « Documents » (#50), le téléphone, la barre repliée, les pages d’erreur et la console du
fournisseur (voir la [section dédiée](#console-fournisseur)). Pour les écrans à venir, la note « Interface » de chaque
ticket décrit les états, les textes et le téléphone.

## Règles d’affichage

- **Texte long :** il revient à la ligne. Un texte sans espace (adresse web) se coupe n’importe où dans une bulle, une carte
  ou un tableau. Voir la règle « ça passe à la ligne ».
- **Sources :** afficher le titre, sans date ni version consultée. Garder les renvois vérifiables (page, extrait ou cellules)
  et signaler si l’actualité ne peut pas être vérifiée.
- **Accord avant une écriture externe :** montrer le compte connecté, les cibles et les changements avant le bouton de
  confirmation. Pour Gmail, distinguer le compte où le brouillon sera créé de ses destinataires.
- **Conversation sans titre :** « Sans titre ».
- **Conversations groupées par date :** « Aujourd’hui », « Cette semaine », « Plus ancien ». La liste défile seule.
- **Initiales :** deux lettres au plus, en capitales, tirées de l’adresse e-mail.
- **Pluriels :** « 1 crédit », « 2 crédits », « 1 membre », « 1 souvenir ».
- **Nombres :** milliers séparés par une espace insécable (12 000), décimales après une virgule (1,5). Chiffres tabulaires
  dans les tableaux et les jauges.
- **Pourcentages :** « 42 % », avec une espace insécable. Jamais plus de 100 % à l’écran ; enveloppe à zéro : un tiret, pas de
  division.
- **Crédits pour un collaborateur :** le pourcentage de sa limite individuelle, jamais de nombre de crédits.
- **Dates et heures :** « 21 décembre à 14:05 » dans une phrase ; « 21 décembre, 14:05 » dans une liste, où le jour
  même s’écrit « Aujourd’hui, 14:05 ». Heure de Zurich. L’année s’ajoute si ce n’est pas l’année en cours, et toujours
  pour un cycle de crédits.
- **Pendant que Gaia travaille :** une ligne au présent à la place de la réponse, avec l’indicateur de travail. Elle disparaît
  au premier mot.
- **Ce qui ne répond pas :** un contrôle désactivé est estompé ; un bouton en attente ne peut pas être pressé deux fois.
- **Après une action hors du chat :** une notification à coche, en haut de la zone de travail, le temps de la lire.
- **Mot de passe :** quand les réglages le proposeront, la ligne « Mot de passe » n’apparaîtra pas pour une personne qui ouvre
  Gaia avec un compte tiers ; une phrase dira où il se change.
- **Titre de l’onglet du navigateur :** la page, puis « Gaia » ou « Console Gaia ».
- **Mouvement :** aucune animation décorative ; voir « Mouvement ».

## Primitives de l’interface

Tout vient de [`@gaia/ui`](../packages/ui/src/index.ts). Une application n’importe pas `react-aria-components` elle-même.

| Usage | Choix |
|---|---|
| Actions | `ActionButton` (principal, secondaire, tertiaire, destructif), `ActionLink` pour une destination, `RefreshButton` pour actualiser, `Button` RAC pour un pictogramme seul |
| Saisie, libellé, aide, erreur | `TextField`, `EmailField`, `PasswordField`, `GaiaTextArea`, `GaiaDateField` ; `FieldFeedback` pour l’aide et l’erreur, `GaiaFieldGroup` pour un refus commun à plusieurs champs |
| Champ non modifiable, valeur à copier | `ReadOnlyField`, `CopyableField` |
| Choix | `GaiaCheckbox`, `GaiaSwitch`, `GaiaSelect`, `RadioGroup` RAC |
| Recherche dans une liste | `GaiaSearchField` |
| Titre renommé sur place | `GaiaTitleField` |
| Menu de commandes et de destinations | `GaiaDropdown` ; conserver les URL des destinations |
| Dialogue | `GaiaModal`, ou `GaiaTableModalTrigger` depuis une ligne de tableau |
| Tableau | `GaiaTable` et `GaiaTableAction` ; conserver en-têtes, cellules et accès aux actions en disposition empilée |
| Barre latérale, barre repliée, tiroir, compte | `GaiaSidebar`, `GaiaAccountLine` |
| Onglets | `GaiaTabNavigation` |
| Marque de l’espace | `GaiaBrand`, `GaiaScreenBrand` |
| Chargement | `GaiaSpinner`, `GaiaSkeleton`, `GaiaWorkIndicator` ; état annoncé par la région concernée, formes masquées aux lecteurs d’écran |
| Signalement, état vide, explication | `Notice`, `GaiaEmptyState`, `GaiaInfoButton`, `TooltipTrigger` |
| Résultat d’une action | `ActionToast`, seul point de contact avec les notifications de RAC |
| Réponse de Gaia | `GaiaMarkdown` |
| Structures et éléments purement visuels | HTML sémantique et CSS Gaia |

Encore à construire : la pièce jointe, les sources et la fenêtre du passage cité (#41), la carte de confirmation (#48).

## Accessibilité

Objectifs de conception, pas une conformité déclarée.

- Tout ce qui se clique est un vrai bouton ou un vrai lien, avec un nom lisible par un lecteur d’écran ; un bouton sans texte
  (trois points, envoyer, effacer) a un libellé.
- Anneau de focus visible sur tout ce qu’on atteint au clavier ; l’ordre du clavier suit l’ordre de lecture. Le survol ne
  remplace pas l’anneau.
- Jamais la couleur seule : un signalement a un pictogramme et une phrase ; un onglet choisi a un trait ; une jauge haute a un
  pictogramme.
- Les pictogrammes sont des dessins au trait, jamais des caractères (« ⚠ », « ✓ ») ni des émojis.
- Texte courant et texte secondaire à 4,5:1 au moins sur leur fond, au survol aussi. Le bord
  d’un contrôle est à 3:1 au moins là où il est son seul repère (un champ, une case). Pas de texte
  en `gris-clair` ni en `gris-contour` sur fond blanc.
- Une erreur de champ est annoncée et reliée à son champ ; elle dit le problème et quoi faire.
- Cibles de 32 px au moins à la souris ; 44 px au toucher et sur l’écran de connexion.
- La confirmation d’une action s’annonce sans prendre le focus. Un contrôle désactivé le dit, et une phrase voisine explique
  pourquoi quand ce n’est pas évident.
- Un menu ouvert par un bouton l’annonce (`aria-haspopup`, `aria-expanded`). Chaque menu et chaque dialogue porte un bouton
  « Fermer » caché, pour les lecteurs d’écran sur téléphone.
- En couleurs forcées, chaque bouton et chaque champ a un contour ; un pictogramme prend la couleur du texte à côté, et la coche
  d’un choix celle de la sélection du système.

## Textes de l’interface

- Vouvoiement, phrases courtes, mots de tous les jours. Pas de jargon (« jeton », « contexte », « prompt »).
- Gaia est « elle ». L’utilisateur lit « votre mémoire », « vos documents ».
- Un bouton nomme son action (« Créer le brouillon », pas « OK ») ; un dialogue pose une question.
- Une erreur dit ce qui s’est passé et ce qu’on peut faire, sans s’excuser.
- On dit « mémoire de l’entreprise », « souvenir », « conversation », « modèle », « crédits », « limite individuelle ».
- Une confirmation tient en quelques mots : « Souvenir corrigé. »
- On n’accorde pas un texte au genre supposé de la personne : « Session ouverte sur cet appareil », pas « Vous êtes
  connectée ».
- Typographie française : guillemets « », espace insécable devant : ; ? ! et dans les guillemets, apostrophe courbe.
- Dans la console, une explication passe derrière ⓘ ; dans l’application, elle reste en clair, au cas par cas.

### Mots de l’interface et glossaire du dépôt

L’interface parle à l’utilisateur ; `GLOSSARY.md` fixe les mots du projet.

| Dans l’interface | Dans le glossaire |
|---|---|
| « Mémoire personnelle », « Ma mémoire » | Mémoire utilisateur |
| « Mémoire de l’entreprise » | Mémoire entreprise |
| « Souvenir » | une information de la mémoire utilisateur |
| « Entrée » (de la mémoire de l’entreprise) | une information publiée dans la mémoire entreprise |
| « Enveloppe du cycle » | Enveloppe mensuelle |
| « Limites individuelles », « Limite » | Limite individuelle |
| « Crédits » | Crédit IA |
| « Couleur des actions » (console) | Couleur primaire |
| « Designer » (étiquette de droit) | Autorisation designer |
| « Modèle » | Nom de modèle affiché |
| « Donner votre avis » | Avis d’utilisateur |
| « Retirer de l’entreprise » (#55, pas encore codé) | Départ définitif |
| « Compte Google pour vos outils » | compte Google connecté, distinct de l’Identité utilisateur |

Le glossaire a encore « Souvenir épinglé » ; le ticket n° 47 écarte l’épinglage et aucun écran ne le montre.

## Personnalisation par client

Chaque entreprise cliente a son espace, et cet espace porte son apparence. Trois paramètres, réglés par l’équipe Gaia dans la
console du fournisseur. L’administrateur de l’entreprise ne les modifie pas.

| Paramètre | Thème Gaia (par défaut) | Où il s’applique |
|---|---|---|
| **Nom** | Gaia | À la place du logo quand il manque ou ne se charge pas ; sous le logo si la case « Afficher aussi le nom de l’entreprise » est cochée ; toujours lu par les lecteurs d’écran |
| **Logo** | Logo horizontal de Gaia | En haut de la barre latérale et du tiroir ; au-dessus de la carte de connexion |
| **Couleur primaire** | `nuit` dans la console et dans un espace sans couleur enregistrée | Bouton principal, « Envoyer » et marques de sélection ; nuances de marque de l’espace |

**Ce qui reste Gaia dans tous les espaces** (« Gaia en signature ») : l’assistant s’appelle Gaia ; Outfit et Geist ;
l’obsidienne, le blanc et les gris du texte et des filets ; les rouges ; les arrondis ; la mise en page, les pictogrammes et la
géométrie des ombres.

**Nuances de marque.** Elles gardent leur clarté et prennent la teinte de l’entreprise : la barre latérale (`barre-haut`,
`barre-bas`) et ses survols (`survol-barre`, `survol-secondaire`), la bulle du message envoyé et la pastille d’initiales
(`bulle-utilisateur`), le fond doux (`nuit-doux`) et les bords des champs (`gris-champ`, assombri au besoin pour garder 3:1). Le
fond de la page de connexion part de la même teinte et rejoint le fond neutre `#F1F4F8` à 65 % de la hauteur ; l’ombre de sa
carte garde son décalage de `0.75rem`, son flou de `2rem` et son alpha `0x12`. Pour `nuit`, les références sont `#DDE4EC` et
`#182B4412`.

La charte documentaire ne dépend pas de l’apparence de l’espace.

**À essayer avant de dire qu’un écran tient :** une couleur claire et une couleur vive ; un nom d’entreprise très long ; un logo
très large, un logo carré, un logo clair, pas de logo.

Deux réglages sont à l’utilisateur, pas au client, et ne sont pas encore dessinés : la taille du texte et le mode clair ou
sombre.

## Ce qui n’est pas encore conçu

Mode sombre ; tailles de texte au choix de l’utilisateur ; autres préférences de l’utilisateur ; recherche et filtre dans le
journal ; raccourcis clavier ; lien d’aide ; actions groupées. La section « Documents » n’a pas de maquette (#50).

## Console fournisseur

La console (`apps/provider`) permet de provisionner les espaces, de remettre les premières invitations, de déclarer les services
IA et de lire les avis des utilisateurs. Elle garde son nom, son logo Gaia et son bleu `#263E6C`, quelle que soit la couleur
primaire des espaces qu’elle montre. Tout ce qui précède vaut pour elle : mêmes composants de `@gaia/ui`, mêmes fiches, mêmes
hauteurs de boutons. Cette section dit ce qui lui est propre.

- **Peu de texte visible.** Un paragraphe explicatif passe derrière `GaiaInfoButton` (ⓘ). Restent en clair les états réels, les
  états vides, les messages de validation et les aides courtes de champ.
- **Cadre commun.** La barre latérale de 280 px porte le logo de Gaia, « Espaces », « Service IA » et « Avis », puis la ligne du
  compte, dont le menu n’a qu’une entrée, « Se déconnecter ». Elle se replie comme dans l’application, et devient un tiroir
  derrière « Menu » sous `60rem`. L’en-tête fait au moins 56 px, avec un titre Outfit de 20 px.
- **Largeur.** Le contenu va jusqu’au bord sans que rien soit étiré, comme dans l’administration. Ce choix reste un point à
  améliorer, sans priorité.
- **Connexion.** Le formulaire en deux étapes (`TwoStepSignIn`) et sa carte de 420 px sont ceux des espaces clients, avec le logo
  de Gaia (150 px) au-dessus. L’accès est réservé à l’équipe d’exploitation, et sa session est distincte des sessions clients.
- **Espaces.** Une recherche de 28 rem au plus, le filtre « État », puis « Créer un espace », seul bouton principal, au bord
  droit. Le tableau (`GaiaTable`) occupe toute la largeur ; ses lignes s’empilent sous `46rem` de largeur disponible, sans rien
  masquer. Les espaces qui attendent l’opérateur passent en tête : problème à débloquer, lien à transmettre, apparence à vérifier.
  Dessous, le compte des espaces, l’heure du relevé et le bouton « Actualiser le suivi », qui garde le filtre.
- **État d’un espace.** Le libellé, précédé d’un pictogramme : alerte rouge pour un problème, lien pour une invitation à
  transmettre, anneau qui tourne pour une étape en cours, coche ou « i » gris pour un état final. L’explication s’ouvre par le ⓘ
  qui suit. Distinguer le déploiement de la remise de l’invitation.
- **Actions d’une ligne.** La prochaine action est soulignée, en clair. Les réglages sont derrière les trois points et dans la
  fiche de l’espace, ouverte depuis son nom.
- **Fiche d’un espace.** Un fil d’Ariane, l’identifiant, un bandeau quand quelque chose est à faire, en cours ou en problème, puis
  cinq onglets : « Apparence », « Accès », « Capacités », « Routes IA » et « Crédits IA ». Tant que le provisionnement n’est pas
  confirmé, un encadré le dit à la place des réglages ; « Apparence » y ajoute les valeurs demandées à la création.
- **Reprise d’un déploiement vérifié.** Après vérification de l’instance dans l’outil d’exploitation, « Renseigner le déploiement
  vérifié » ouvre la fiche au titre du bloc de reprise. La correction du secret se fait dans ce même bloc. Le secret reste masqué et
  jamais prérempli. Annuler efface la saisie sans modifier l’espace. Une seule soumission peut être en cours.
- **Nouvel espace.** Une page à part, en trois parties (espace, apparence, premier administrateur). Une erreur de validation garde
  les valeurs saisies et affiche le motif sous le champ. Un envoi au-delà de la limite de taille ne les conserve pas.
- **Apparence de l’espace.** Le nom, le logo et la couleur des actions ; le thème fixe les arrondis. À côté, un aperçu de
  l’application et de la page de connexion du client, avec sa marque et ses couleurs corrigées, qui suit la saisie. Sous le champ,
  une phrase prévient quand les écrans peindront une autre couleur ou un autre logo que ceux qui ont été donnés.
- **Transmission d’une invitation.** Le dialogue ne charge le lien et son destinataire qu’à l’ouverture. Le lien ne figure pas dans
  le tableau ; le champ à copier reste accessible au clavier. Ouvrir le dialogue ou copier le lien ne confirme pas la transmission.
  Le dialogue retire le lien et son destinataire à la fermeture et au départ de la page.
- **Renouvellement et correction.** Le dialogue rappelle l’espace concerné et dit que l’ancien lien ne fonctionnera plus. Le focus
  va sur « Annuler » pour un renouvellement, sur le champ pour une correction d’adresse. Une correction refusée garde la saisie et
  explique le refus.
- **Service IA.** Une carte par service, avec ses connexions toujours ouvertes et le tableau de leurs modèles. Voir `DESIGN.md`.
- Garder le lien d’évitement, les libellés natifs et l’anneau de focus.

Références : [console locale dans le README](../README.md#console-locale-interactive),
[styles de la console](../apps/provider/app/provider-console.css),
[inventaire](../apps/provider/app/workspace-inventory.tsx) et
[composants partagés](../packages/ui/src).
