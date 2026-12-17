---
name: Gaia — application
description: Assistant de travail des PME. Thème Gaia par défaut ; le nom, le logo et la couleur se règlent pour chaque client.
colors:
  obsidienne: "#0F1115"
  blanc: "#FFFFFF"
  nuit: "#263E6C"
  nuit-doux: "#E5E8ED"
  gris-texte: "#5B6270"
  gris-champ: "#757D89"
  gris-clair: "#A9B0BC"
  gris-contour: "#C3CCD7"
  gris-filet: "#E2E7ED"
  fond-neutre: "#F1F4F8"
  bulle-utilisateur: "#DDE4EC"
  rouge: "#D4574E"
  rouge-fond: "#FDF5F4"
  barre-haut: "#EEF2F6"
  barre-bas: "#F7F9FB"
  barre-filet: "#EBEEF2"
  connexion-haut: "#E6EBF1"
  connexion-milieu: "#F3F5F8"
typography:
  display:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  subtitle:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  figure:
    fontFamily: "Outfit, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
    fontFeature: "tnum"
  body:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.55
  body-small:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "0.84375rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4
  table-header:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.3
  code:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontSize: "0.84375rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  controle: "999px"
  cercle: "999px"
  saisie: "34px"
  surface: "26px"
  encadre: "19px"
  element-de-menu: "16px"
  bulle: "28px"
  case: "4px"
  controle-repli: "10px"
  controle-haut-repli: "12px"
  etiquette-repli: "7px"
  saisie-repli: "22px"
  surface-repli: "16px"
  encadre-repli: "12px"
  element-de-menu-repli: "10px"
  bulle-repli: "18px"
  bulle-coin: "6px"
spacing:
  ligne-de-liste: "4px"
  entre-controles: "8px"
  dans-un-encadre: "12px"
  entre-echanges: "18px"
  marge-de-page: "24px"
  dans-un-dialogue: "24px"
  dans-la-carte-de-connexion: "32px"
components:
  button-primary:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "40px"
  button-primary-large:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
  button-secondary:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "40px"
  button-tertiary:
    textColor: "{colors.nuit}"
    rounded: "{rounded.controle}"
  button-destructive:
    backgroundColor: "{colors.obsidienne}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "0 16px"
  button-send:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    size: "36px"
  button-icon:
    textColor: "{colors.gris-texte}"
    rounded: "{rounded.controle}"
    size: "32px"
  field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    height: "44px"
    padding: "0 16px"
  field-multiline:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    padding: "10px 14px"
  field-readonly:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.gris-texte}"
    rounded: "{rounded.controle}"
    height: "44px"
  chat-input:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.saisie}"
    padding: "14px 10px 8px 12px"
  user-bubble:
    backgroundColor: "{colors.bulle-utilisateur}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.bulle}"
    padding: "10px 16px"
  source-chip:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-small}"
    rounded: "{rounded.controle}"
    padding: "5px 12px 5px 9px"
  source-number:
    backgroundColor: "{colors.nuit-doux}"
    textColor: "{colors.nuit}"
    rounded: "{rounded.cercle}"
    height: "17px"
  sidebar-item:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    height: "34px"
    padding: "0 14px"
  sidebar-item-selected:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    height: "34px"
    borderColor: "{colors.gris-contour}"
    borderWidth: "1px"
  confirmation-card:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
  dialog:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    width: "520px"
    padding: "24px 24px 20px"
  login-card:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    width: "420px"
    padding: "32px 32px 28px"
  alert:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 14px"
  alert-grave:
    backgroundColor: "{colors.rouge-fond}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 14px"
  tooltip:
    backgroundColor: "{colors.obsidienne}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.element-de-menu}"
    padding: "6px 10px"
  menu:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    padding: "6px"
  menu-item:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.element-de-menu}"
    padding: "8px 10px"
  menu-item-selected:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.element-de-menu}"
  tab:
    textColor: "{colors.gris-texte}"
    typography: "{typography.label}"
    padding: "0 10px 11px"
  tab-selected:
    textColor: "{colors.obsidienne}"
    typography: "{typography.label}"
    padding: "0 10px 11px"
  avatar:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.cercle}"
    size: "28px"
  search-highlight:
    backgroundColor: "{colors.bulle-utilisateur}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.case}"
    padding: "0 2px"
  alert-info:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 14px"
  table-row:
    textColor: "{colors.obsidienne}"
    height: "52px"
    padding: "0 12px"
  settings-row:
    textColor: "{colors.obsidienne}"
    padding: "16px 0"
  action-confirmation:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 16px 10px 14px"
  list-search-field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "0 12px"
  account-button:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    height: "48px"
    padding: "6px 8px 6px 6px"
selecteurs:
  button-primary: ['.gaia-action-button[data-variant="primary"]:not([data-size="lg"])']
  button-primary-large: ['.gaia-action-button[data-variant="primary"][data-size="lg"]']
  button-secondary: ['.gaia-action-button[data-variant="secondary"]', ".chat-new", ".workspace-admin-new"]
  button-tertiary: ['.gaia-action-button[data-variant="ghost"]']
  button-destructive: prevue
  button-send: [".chat-send"]
  button-icon: [".gaia-icon-button", ".chat-history-search > button", ".chat-history-menu", ".chat-copy", ".inventory-more"]
  field: ["input.gaia-input:not([readonly])"]
  field-multiline: ["textarea.gaia-input"]
  field-readonly: [".locked-email .gaia-input"]
  chat-input: [".chat-composer-box"]
  user-bubble: [".chat-user .chat-message-text"]
  source-chip: prevue
  source-number: prevue
  sidebar-item: [".chat-history-row:not([data-selected])", ".workspace-nav-link:not([aria-current])"]
  sidebar-item-selected: [".chat-history-row[data-selected]", ".workspace-nav-link[aria-current]"]
  confirmation-card: prevue
  dialog: [".gaia-modal"]
  login-card: [".auth-panel"]
  alert: [".chat-credit-notices .credit-notice-content"]
  alert-grave: [".notice[data-error]", ".chat-composer-status[data-error]", ".gaia-action-toast[data-error]"]
  tooltip: [".chat-tooltip"]
  menu: [".gaia-dropdown", ".chat-history-popover", ".chat-model-popover", ".provider-catalogue-popover"]
  menu-item:
    - ".gaia-dropdown-item:not([data-hovered], [data-focus-visible])"
    - '.chat-history-popover [role="menuitem"]:not([data-focused])'
    - ".chat-model-popover .react-aria-ListBoxItem:not([data-selected], [data-hovered])"
    - ".provider-catalogue-popover .react-aria-ListBoxItem:not([data-selected], [data-hovered])"
  menu-item-selected:
    - ".gaia-dropdown-item:is([data-hovered], [data-focus-visible])"
    - '.chat-history-popover [role="menuitem"][data-focused]'
    - ".chat-model-popover .react-aria-ListBoxItem:is([data-selected], [data-hovered])"
    - ".provider-catalogue-popover .react-aria-ListBoxItem:is([data-selected], [data-hovered])"
  tab: ['.gaia-tab-navigation > a:not([aria-current="page"])']
  tab-selected: ['.gaia-tab-navigation > a[aria-current="page"]']
  avatar: [".workspace-avatar"]
  search-highlight: [".chat-result mark"]
  alert-info: [".notice:not([data-error])", ".chat-composer-status:not([data-error])"]
  table-row: [".gaia-table tbody tr"]
  settings-row: prevue
  action-confirmation: [".gaia-action-toast:not([data-error])"]
  list-search-field: [".chat-history-search"]
  account-button: [".workspace-account summary"]
exceptions:
  - fichier: "apps/web/app/(tenant)/google-login-button.tsx"
    valeurs: ["#4285F4", "#34A853", "#FBBC05", "#EA4335"]
    raison: "Couleurs de marque du logo Google, imposées par les règles d'usage du bouton de connexion Google."
  - selecteur: ".google-login-button"
    raison: "Bouton de connexion Google : son aspect est imposé par les règles d'usage de Google."
---

# Design System: Gaia

*Ébauche. Écrit par Claude le 25.11.2026 pour Mateo, à la demande de Gilbert. Trois niveaux de
validation, à ne pas confondre :*

- *le **tour 9** (chat, connexion, administration : utilisateurs, crédits, mémoire de
  l'entreprise) est choisi par Gilbert le 24.11.2026 et validé par Mateo le 25.11.2026 (selon
  Gilbert) ;*
- *le **tour 10** (recherche, historique, choix du modèle, liste des sources, mémoire
  personnelle, réglages, journal) est proposé par Claude et adopté par Gilbert le 25.11.2026 ;
  **Mateo ne l'a pas encore vu** ;*
- *les **corrections du 25.11.2026**, faites après la critique du tour 10 à la demande de
  Gilbert, touchent les 18 écrans, ceux du tour 9 compris : angles continus, portée écrite des
  deux interrupteurs de mémoire, recherche et filtre dans la mémoire, confirmation d'une action
  réussie, « Corriger » en clair, menu du compte, tableaux en fenêtre étroite. Gilbert les a
  demandées ; il a vu les formes et les états de la mémoire, pas chaque écran. **Mateo ne les
  a pas vues**.*

*Alain et Julien n'ont rien vu. Les titres de section restent en anglais, l'outil Impeccable
les lit tels quels.*

*Ce fichier va avec le `PRODUCT.md` de la racine du dépôt (Mateo, 25.11.2026), qui dit pour qui
et pour quoi Gaia est faite ; celui-ci dit à quoi elle ressemble et comment elle s'affiche. Il
est accompagné de `.impeccable/design.json`, que l'outil lit avec lui.*

*Les valeurs de l’en-tête, le tour 10 et la fiche Impeccable décrivent le thème par défaut de
l’espace d’entreprise (`apps/web`). La [section Console fournisseur](#console-fournisseur)
fait foi pour `apps/provider` : elle dit ce que la console reprend du tour 10 et ce qui lui
est propre.*

*Pour coder un écran : (1) l'ouvrir dans « Écrans et maquettes », (2) prendre les valeurs dans
l'en-tête et dans « Components », (3) appliquer « Règles d'affichage », (4) vérifier avec une
autre couleur que celle de Gaia. Les maquettes sont des pages fixes à contenu fictif : ne pas
copier leur CSS, il porte l'historique de dix tours et des corrections. Les règles fonctionnelles sont dans les
tickets, qui priment ; ce fichier ne porte que sur l'aspect et l'affichage. Une valeur marquée
« ??? » dans une maquette n'est pas décidée : ne pas l'inventer.*

*État du code au 25.11.2026 (branche principale) : la connexion, l'invitation et la console du
fournisseur ont du code ; le chat et l'administration n'en ont pas encore.*

## Overview

**Creative North Star: "La page de travail"**

L'écran se lit comme une page de document posée sur un bureau rangé : du texte noir sur du
blanc, des filets fins, presque pas de boîtes. La réponse de Gaia vient d'abord, sans bulle ni
avatar ; ce que Gaia a fait pour l'obtenir et ses sources viennent dessous. Les outils (modèle,
mémoire, crédits) restent à portée, jamais devant la conversation.

Une seule couleur principale accompagne les actions et teinte le haut du fond et l’ombre des
panneaux de l’espace. Le rouge signale les erreurs. Le public mêle des habitués des assistants
et des débutants : l'écran doit rester évident pour un débutant sans freiner un habitué.
Il ne doit être ni technique (jargon, panneaux, réglages partout), ni grand public (gadget), ni chargé.

**L'interface prend l'apparence de l'entreprise cliente.** Chaque espace porte le nom, le
logo et la couleur de l'entreprise qui l'utilise. Ce sont des paramètres, réglés par l'équipe
Gaia pour chaque client : aucun n'est écrit en dur dans un composant. Ce fichier donne leurs
valeurs pour la marque Gaia, qui sert de thème par défaut. Ce qui ne change pas d'un client à
l'autre : l'assistant s'appelle Gaia, la typographie, les gris, le rouge des signalements, les
arrondis et la mise en page.

L'application ne reprend pas les effets du site web de Gaia : pas de titres brouillés, de
boutons aimantés ni de flous.

**Key Characteristics:**
- La conversation occupe une colonne de lecture étroite, au milieu d'une zone blanche.
- Noir sur blanc ; la couleur principale guide les actions et teinte le dégradé de l’espace
  et l’ombre de ses panneaux. Le rouge reste réservé aux signalements.
- Des angles continus partout : des rectangles aux coins doux pour ce qu'on touche, de grands
  rayons pour les surfaces ; seul ce qui est un cercle reste un cercle.
- Des filets de 1 px plutôt que des cartes ; les ombres sont réservées à ce qui flotte.
- Le nom, le logo et la couleur sont ceux du client : trois paramètres par espace.

## Colors

Noir et blanc, une couleur principale propre à l’espace et un rouge de signalement.

### Primary
- **Nuit** (`nuit`, `#263E6C`) : couleur principale de la console fournisseur et référence
  du thème Gaia. Dans l’espace, la couleur principale enregistrée sert aux actions et à leurs
  états (bouton principal, lien, focus) ainsi qu’aux nuances du fond et de l’ombre de panneau.
- **Nuit doux** (`nuit-doux`) : le fond des petites marques liées à une action : numéro de
  source, étiquette « À confirmer ». Dans un espace, c'est une nuance de marque : elle garde
  sa clarté et prend la teinte de l'entreprise.

### Secondary
- **Rouge** (`rouge`) : cadre et pictogramme des erreurs et des signalements. 3,98:1 sur blanc
  (calculé) : suffisant pour un trait ou un pictogramme, pas pour du texte.
- **Rouge d’erreur** (`--danger`, `#BD493F`) : libellé invalide et message sous un champ,
  avec un contraste d’au moins 4,5:1 sur blanc.
- **Rouge fond** (`rouge-fond`) : le fond d'un signalement grave, bloquant ou irréversible.

### Neutral
- **Obsidienne** (`obsidienne`) : tout le texte, les boutons d'action destructrice, les bulles
  d'aide, la jauge à partir de 80 %.
- **Blanc** (`blanc`) : la zone de travail, les cartes, les dialogues, les menus.
- **Gris texte** (`gris-texte`) : texte secondaire (6,12:1 sur blanc, calculé), pictogrammes
  discrets, bordure des boutons secondaires, remplissage des jauges.
- **Gris champ** (`gris-champ`) : bordure des champs et de la saisie (4,16:1 sur blanc, calculé) ;
  dans un espace, il prend la teinte de l'entreprise à la même clarté.
- **Gris clair** (`gris-clair`) : bouton d'envoi d'une saisie figée, bordure des étiquettes
  de droit.
- **Gris contour** (`gris-contour`) : bordure du groupe adresse e-mail et « Modifier », des
  suggestions de l’écran vide et des initiales ; contour de la ligne en cours d’une barre
  latérale ; curseur de défilement.
- **Gris filet** (`gris-filet`) : filets de séparation, bordure des encadrés et des sources,
  piste des jauges.
- **Fond neutre** (`fond-neutre`) : en-tête de la carte de confirmation, champ non modifiable,
  saisie figée, fond des initiales.
- **Bulle de l'utilisateur** (`bulle-utilisateur`) : le fond de la demande de l'utilisateur.
- **Barre de gauche** : un dégradé vertical de `barre-haut` à `barre-bas` (atteint à 60 % de la
  hauteur), séparé de la zone blanche par un filet `barre-filet`.
- **Connexion de l’espace** : voir le dégradé à deux arrêts dans « Personnalisation par client ».

### Variables de thème Gaia

Le thème partagé [`@gaia/ui/styles.css`](../packages/ui/src/styles.css) définit
les surfaces et les contrôles des deux applications. Les couleurs dérivées de
l’espace sont également transmises aux dialogues et aux menus portalisés.

| Variable Gaia | Jeton |
|---|---|
| `--surface` | `blanc` |
| `--foreground` | `obsidienne` |
| `--muted` | `gris-texte`, également utilisé pour le texte indicatif des champs |
| `--border` | `gris-filet` |
| `--accent` | Couleur principale de l’espace |
| `--focus` | Teinte de la couleur principale avec contraste adapté à la surface |
| `--accent-foreground` | Noir ou blanc selon le contraste du fond |
| `--danger` | Rouge d’erreur (`#BD493F`), distinct de `rouge` (`#D4574E`) |
| `--field-border` (1 px) | `gris-champ` |
| `--radius` | `rounded.surface` (16 px sans angles continus) |
| `--field-radius` | `rounded.controle` (10 px sans angles continus) |

Dans l’espace client, un contrôle rempli de la couleur du client (bouton principal, bouton
d’envoi, case cochée…) n’a pas de bordure d’une autre teinte : c’est la couleur elle-même qui
est corrigée. Trop pâle, elle est assombrie jusqu’à 1,30:1 de contraste avec le blanc, teinte
et saturation gardées ; grise (moins de 16 % de saturation), elle est amenée à la clarté de
`#404040`, avec un texte blanc. Les écrans peignent cette couleur primaire corrigée ; la couleur
enregistrée ne change pas. Les bords des champs prennent la teinte de l’entreprise, à la clarté
de `gris-champ`. Le libellé et les liens atteignent 4,5:1, y compris au survol ; l’anneau de
focus atteint 3:1 sur la surface adjacente.

### Named Rules
**La règle « une seule couleur ».** La couleur primaire sert au bouton principal de la vue et
aux marques de sélection. Dans l’espace, les nuances de marque reçoivent aussi sa teinte, à
clarté fixe : le premier arrêt du dégradé de page, l’ombre des panneaux, la barre latérale, la
bulle du message envoyé, les bords des champs et la pastille d’initiales. Garder les titres, le
texte et ses gris, les pictogrammes décoratifs, les panneaux blancs et la fin neutre du fond
hors de la teinte.

**La règle « le rouge signale une erreur ».** Le rouge canonique colore un cadre ou un
pictogramme, jamais un texte. Le rouge d’erreur `--danger` peut colorer le libellé
invalide et le message sous un champ, sans pictogramme obligatoire. Le texte d’un
signalement reste en obsidienne, accompagné d’un pictogramme. Jamais la couleur seule.

**La règle « pas de vert, pas d'orange ».** Ni couleur de succès ni couleur d'avertissement. Un
fait accompli est une coche grise.

**La règle « une exception s'écrit dans DESIGN.md ».** Une valeur hors des jetons admise pour
une bonne raison (les couleurs de marque du logo Google) s'inscrit dans la liste `exceptions`
de l'en-tête de `DESIGN.md` : `fichier`, `valeurs`, `raison`. Un élément affiché dont l'aspect
est imposé (le bouton de connexion Google) s'y inscrit par `selecteur` et `raison` : `pnpm
check:design:screen` ne le compare à aucune règle. Aucun autre moyen ne tait un écart, et une
exception qui ne couvre plus rien est signalée.

## Typography

**Display Font:** Outfit (repli : system-ui, sans-serif), graisse 600
**Body Font:** Geist (repli : system-ui, sans-serif), graisses 400 et 500

**Character:** Outfit donne aux titres la voix de la marque, ronde et posée ; Geist porte tout
le reste, neutre et très lisible en petit. Licence SIL OFL 1.1 pour les trois. Geist Mono, police
des étiquettes de la marque, sert dans l'application au seul code des réponses du chat (#318). La typographie reste celle de Gaia
dans l'espace de tous les clients.
Si ces polices arrivent après le premier affichage, l’écran garde les polices de repli jusqu’à la navigation suivante.

### Hierarchy
- **Display** (Outfit 600, 30 px, 1,15) : la phrase d'accueil de la conversation vide. Un seul
  par écran.
- **Headline** (Outfit 600, 26 px, 1,15) : le titre de la carte de connexion.
- **Title** (Outfit 600, 20 px, 1,2) : le titre de l'écran dans l'en-tête, le titre d'un dialogue.
- **Subtitle** (Outfit 600, 19 px, 1,3) : un titre de partie à l'intérieur d'une page
  d'administration (« Répartition de la consommation »).
- **Figure** (Outfit 600, 22 px, chiffres tabulaires) : les grands nombres de la bande des crédits.
- **Body** (Geist 400, 15 px, 1,55) : la conversation et tout le texte courant. Un mot important
  passe en graisse 500, pas en gras. Texte d'explication : 66 caractères par ligne au plus.
- **Body small** (Geist 400, 13,5 px) : informations secondaires, sources, ligne sous une réponse.
- **Label** (Geist 500, 14 px) : étiquette d'un champ, texte d'un bouton (14 à 15 px), onglet.
- **Lien de texte** : en couleur d'action et souligné, seul ou dans une phrase.
- **Table header** (Geist 500, 13 px, gris texte) : en-têtes de tableau et de groupe dans la
  barre de gauche. Sans capitales ni interlettrage.
  Exception pour les tableaux de consultation qui adoptent `GaiaTable` : la référence
  « Membres » conserve la graisse 600 (voir `DESIGN.md`).
- **Code** (Geist Mono 400, 13,5 px, 1,5) : les blocs de code des réponses du chat. Un bout de code
  dans une phrase prend 0,875 fois la taille de sa phrase. Une citation se signale par un trait
  de 1 px en gris champ à sa gauche ; son texte est en gris texte et en italique.

### Named Rules
**La règle « tout en rem ».** Les tailles sont données en `rem` : elles doivent suivre le
réglage « taille du texte » de l'utilisateur. Les pixels ci-dessus valent pour 1 rem = 16 px.

**Soulignement des liens et des contrôles.** Le soulignement signale un lien de texte,
quelle que soit sa balise. Les boutons, les entrées de navigation et de menu, les segments
et leurs compteurs n’ont pas de texte souligné. Un contrôle qui mène à une URL reste un
lien `<a href>` ; sa variante visuelle retire le soulignement du texte. La sélection et
le focus clavier restent visibles.

**La règle « un titre, une police ».** Outfit pour les titres et les grands nombres, jamais pour
un bouton, un champ ou un texte courant.

## Layout

Deux colonnes : une barre de gauche fixe de 280 px et la zone de travail, qui prend le reste.
L'écran suit la taille de la fenêtre à partir de 900 px de large ; en dessous, rien n'est
dessiné. Petits écrans, tablette et téléphone : pas encore conçus.

- **En-tête** de la zone de travail : 56 px de haut, filet dessous ; le titre à gauche, le menu
  des autres actions à droite.
- **Chat :** les échanges dans une colonne de 720 px au plus, centrée, espacés de 18 px. La
  saisie flotte au-dessus du fil, dans la même colonne, à 26 px du bas ; le fil
  s'estompe derrière elle sur 40 px. Conversation vide : la phrase d'accueil et la saisie au
  milieu de l'écran.
- **Administration :** une rangée d'onglets de 47 px sous l'en-tête, puis le contenu avec 40 px
  de marge (24 px sous 1100 px de large), sur toute la largeur à côté de la barre latérale, sans plafond.
  Rien n'y est étiré : seuls les tableaux et les filets vont jusqu'au bord ; les paragraphes, les formulaires
  et les champs gardent leur propre largeur ; un encadré posé dans la page a la largeur de son texte.
- **Mémoire :** deux onglets, « Ma mémoire » et « Mémoire de l'entreprise » ; l'interrupteur
  « Mémoire personnelle », avec sa portée écrite dessous, à droite du texte d'introduction ;
  puis un champ de recherche et un filtre ; puis les souvenirs dans un tableau.
- **Réglages et recherche :** une seule colonne de 760 px au plus, alignée à gauche de la zone
  de travail, sans onglets.
- **Sections :** « Mémoire », « Administration », « Réglages » et la recherche remplacent le
  chat dans la zone de travail ; la barre de gauche reste en place et la section ouverte y est
  marquée comme une conversation ouverte.
- **Connexion :** une carte de 420 px au milieu de l'écran, le logo au-dessus (150 px de large).
  Deux pages : l'adresse, puis le mot de passe, avec l'adresse rappelée et « Modifier »
  (Gilbert, 25.11.2026 ; le code du 25.11 fait encore les deux sur une seule page).
- **Barre de gauche :** de haut en bas, le logo (132 px de large), « Rechercher », « Nouvelle conversation », les
  conversations groupées par date dans une zone qui défile seule, puis « Mémoire »,
  « Administration » (administrateurs seulement), « Réglages », puis le bloc de l'utilisateur
  et de son entreprise, qui est un bouton et ouvre le menu du compte.
- **Fenêtre étroite** (de 900 à 1100 px) : un tableau ne perd jamais sa colonne principale.
  Les colonnes secondaires se replient sous une autre (la date sous la provenance d'un
  souvenir, le détail sous le changement du journal) ou s'effacent (la barre d'une jauge, la
  date d'envoi d'une invitation, la date de modification d'une entrée) ; le pourcentage, l'état
  et les actions restent.
- **Densité :** lignes de liste de 34 px, lignes de tableau de 52 px, boutons de 40 px minimum
  (32 px en petit, 44 px à la connexion), champs de 44 px (42 px dans un dialogue).
  Pour les tableaux de consultation adoptant `GaiaTable`, la hauteur des lignes suit
  le contenu et les commandes de la référence « Membres » (voir `DESIGN.md`).

Les maquettes n'ont pas d'échelle d'espacement stricte : les valeurs de l'en-tête sont celles
qui reviennent. Les espacements de la marque sont des multiples de 8 px.

**La règle « ça se coupe, ça ne déborde pas ».** Un texte long tient sur une ligne et se coupe
par « … » (titre de conversation, nom de personne, de source, de modèle), avec la valeur entière
au survol. Un texte sans espace peut se couper n'importe où. Le bouton d'envoi et les actions
d'une ligne de tableau ne sortent jamais de l'écran.

## Elevation & Depth

À plat par défaut. La profondeur vient des filets et de deux fonds (la barre de gauche, la zone
blanche). L'ombre est réservée à ce qui flotte au-dessus de la page : la saisie du chat, les
menus, les dialogues, la carte de connexion, la confirmation d'une action réussie.

### Shadow Vocabulary
- **Flottant** (`box-shadow: 0 14px 34px rgba(15,17,21,.11), 0 2px 6px rgba(15,17,21,.05)`) :
  la saisie du chat, les menus et la confirmation d'une action réussie.
- **Posé au premier plan** (`box-shadow: 0 18px 44px rgba(15,17,21,.10), 0 2px 6px rgba(15,17,21,.04)`) :
  les dialogues. La carte de connexion prend la même ombre, un peu plus légère (`.08`).
- **Ligne choisie** (`box-shadow: 0 1px 2px rgba(15,17,21,.20), 0 3px 8px rgba(15,17,21,.14)`) :
  la ligne en cours d’une barre latérale (conversation ouverte, page ouverte), pastille
  blanche au contour `gris-contour`, dans l’application et dans la console.

### Named Rules
**La règle « l'ombre veut dire que ça flotte ».** Pas d'ombre sur une carte posée dans la page,
un tableau, un encadré ou un bouton. Une saisie figée (limites atteintes) perd son ombre.

## Shapes

Tous les angles sont **continus** : la courbe commence plus tôt qu'un arc de cercle et rejoint
le bord en douceur, comme sur les appareils d'Apple. En CSS : `corner-shape: squircle`, en plus
de `border-radius`. Choix de Gilbert du 25.11.2026, après un essai comparatif.

À rayon égal, un angle continu paraît plus carré qu'un arc de cercle : il a à peu près la
rondeur d'un arc de cercle d'un rayon moitié moindre (0,54 fois, calculé). Les rayons sont donc
plus grands qu'au tour 9, et la dernière colonne donne le rayon à employer quand le navigateur
ne dessine pas les angles continus. Ces rayons de repli sont des jetons de `rounded` (suffixe
`-repli`) dans l'en-tête de `DESIGN.md`, que `pnpm check:design` accepte.

| Quoi | Rayon, angle continu | Repli, arc de cercle |
|---|---|---|
| Contrôles sur une ligne : boutons à texte, champs, recherche, lignes de la barre de gauche, bloc de l'utilisateur, suggestions, contrôle à segments | la moitié de la hauteur (`rounded.controle`) | 10 px (`rounded.controle-repli`) ; 12 px de 42 à 48 px de haut (`rounded.controle-haut-repli`) |
| Boutons à pictogramme seul : envoyer, arrêter, « + », trois points, effacer une recherche | la moitié de la hauteur (`rounded.controle`) : un carré aux coins doux | 10 px (`rounded.controle-repli`) |
| Petites étiquettes : sources, étiquette de droit, « À confirmer », « Par défaut », réponse incomplète | la moitié de la hauteur (`rounded.controle`) | 7 px (`rounded.etiquette-repli`) |
| La saisie du chat | 34 px (`rounded.saisie`) | 22 px (`rounded.saisie-repli`) |
| Surfaces : carte de connexion, dialogues, menus, carte de confirmation, bande des crédits, zones de texte de plusieurs lignes | 26 px (`rounded.surface`) | 16 px (`rounded.surface-repli`) |
| Petits encadrés dans une surface : signalements, confirmation d'une action, fichiers joints, souvenirs transmis, effets d'un changement | 19 px (`rounded.encadre`) | 12 px (`rounded.encadre-repli`) |
| Éléments de menu, bulle d'aide | 16 px (`rounded.element-de-menu`) | 10 px (`rounded.element-de-menu-repli`) |
| Bulle de l'utilisateur | 28 px (`rounded.bulle`), 6 px en bas à droite (`rounded.bulle-coin`) | 18 px (`rounded.bulle-repli`), 6 px en bas à droite (`rounded.bulle-coin`) |
| Ce qui est un cercle sans être un bouton : initiales, interrupteur, bouton radio, numéro de source, jauge, indicateur de travail, pictogramme d'une connexion | cercle (`rounded.cercle`), en arc de cercle | cercle |

Les actions principales de l’application et de la console fournisseur suivent le bouton
« Continuer » de la maquette de connexion : fond d’accent, graisse 500, hauteur minimale
44 px et rayon de repli 12 px. La largeur dépend de l’emplacement, pas le dessin des coins.

**Les contrôles ne sont plus des pastilles.** Avec un rayon égal à la moitié de la hauteur, un
arc de cercle donne une pastille aux bouts ronds ; un angle continu donne un rectangle aux
coins doux. C'est la forme voulue pour les boutons à texte, les champs et les sources (Gilbert,
25.11.2026). Un bouton qui n'a qu'un pictogramme suit la même règle : c'est un carré aux coins
doux, plus un rond (Gilbert, 25.11.2026). Le repli garde ces formes : un rectangle ou un carré
arrondi, pas une pastille ni un rond.

**Dans le code.** Poser les rayons de repli, puis les remplacer là où le navigateur sait faire :

```css
:root { --radius: 16px; --field-radius: 10px; }
@supports (corner-shape: squircle) {
  :root { --radius: 26px; --field-radius: 999px; }
  .surface, .controle { corner-shape: squircle; }   /* pas sur les initiales, l'interrupteur, le numéro de source */
}
```

Prise en charge relevée le 25.11.2026 : Chromium 159 et WebKit 27.2 dessinent les angles
continus (essayé avec les maquettes) ; Chrome et Edge depuis la version 139, pas Safari
jusqu'à la version 26.6 ni Firefox, d'après caniuse et un guide de juin 2026 (à revérifier
avant le pilote). L'ombre et l'anneau de focus suivent la forme du coin.

Un mot surligné et une case à cocher ont 4 px. Une jauge fait 6 px de haut, avec 3 px de rayon.
Les filets font 1 px. Les pictogrammes sont au trait de 1,5 px sur une grille de 24 px,
affichés à 16 ou 18 px, bouts et angles arrondis.
Le web charge le [sprite de pictogrammes du tour 10](../packages/ui/public/icons.svg)
depuis la même origine (`/icons.svg#oeil`, par exemple). La connexion et l’invitation
utilisent `oeil`, `cadenas`, `alerte` et `coche` à 18 px ; le trait suit la couleur du texte.
La prop `name` de `Pictogram` accepte uniquement les identifiants du sprite.

### Named Rules
**La règle « mêmes arrondis pour tous ».** Le thème Gaia fixe les arrondis. Le fournisseur
n’en règle aucun par espace ([#29](https://github.com/hypersimple-ch/gaia/issues/29)).

**La règle « ce qui est rond reste rond ».** L'angle continu ne s'applique pas à ce qui est
un cercle sans être un bouton : des initiales, un interrupteur, un bouton radio, un numéro de
source, le pictogramme d'une connexion gardent leur arc de cercle. Un bouton suit la règle des
contrôles, même s'il n'a qu'un pictogramme.

## Components

Utiliser React Aria Components (RAC) pour les contrôles interactifs. Gaia possède
les styles, y compris le survol, l’appui, le focus visible et les états de validation.
Garder les ancres et `Link` de Next.js pour les destinations, les éléments HTML de
structure et les champs cachés natifs (`csrf`, `action`). Les menus et dialogues
portalisés reprennent le thème de l’espace affiché.
Dans une navigation, le marqueur de page courante et le focus visible restent distincts ;
ne pas ajouter de soulignement au survol. Garder les liens dans le texte reconnaissables.

**La règle « une fiche, ses sélecteurs ».** Chaque fiche de `components` est reliée à l'écran par
la clé `selecteurs` de l'en-tête de `DESIGN.md` : la liste des sélecteurs CSS des éléments qui la
portent, ou `prevue` tant qu'aucun écran ne la montre. Une variante d'état s'écrit avec l'attribut
que pose React Aria (`[data-selected]`, `[data-hovered]`) ou avec l'attribut ARIA de l'élément
(`[aria-current="page"]`). `pnpm check:design:screen` compare chaque élément ainsi désigné à sa
fiche ; une fiche absente de `selecteurs` arrête la vérification. Elle signale aussi une fiche que
ses sélecteurs ne désignent sur aucun écran, et un élément interactif (bouton, lien, champ, case,
onglet, élément de menu, liste déroulante, interrupteur) qu'aucun sélecteur ni aucune exception ne
désigne ; les fiches `prevue` sont seulement listées.

Éviter les sauts de mise en page : réserver l’espace d’un élément qui apparaît ou
animer tout changement de hauteur à l’ouverture comme à la fermeture, y compris
pour un accordéon ou un message de validation. Avec `prefers-reduced-motion: reduce`,
un changement de hauteur normalement animé peut être immédiat.

**Onglets à contenu asynchrone.** Changer de panneau sans recharger la page :
conserver le cadre, la barre et, pour les onglets adressables, les liens directs et
l’historique. Marquer la sélection dès l’activation et faire glisser le soulignement.
Au premier chargement, afficher le titre du panneau et réserver les zones de données
avec des squelettes CSS Gaia de même forme (lignes de liste, champs, chiffres).
Annoncer le chargement aux lecteurs d’écran sans leur faire parcourir ces formes.
Le squelette pulse doucement ; dès que les données arrivent, les révéler par un
fondu de 150 ms, sans délai minimal. Avec `prefers-reduced-motion: reduce`, garder
le squelette statique et remplacer le contenu et le soulignement sans animation.
Au retour sur un onglet, conserver ses données visibles pendant leur actualisation.
Garder les brouillons tant que la personne reste dans la vue : changer d’onglet
ne les enregistre pas et une actualisation ne les écrase pas. Si l’accès est
refusé ou la session expirée, retirer les données protégées au lieu de les réafficher.

Réserver la place du libellé et de l’indicateur avant l’attente, réutiliser l’aide sous
un champ pour son erreur et réserver une zone annoncée dans les dialogues. Les messages longs peuvent se replier. Pour un
résultat de page, utiliser une notification `Toast` centrée en haut de la fenêtre, sans déplacement
du focus : titre court pour le résultat, description facultative pour le détail ou la prochaine
action. Une confirmation est temporaire (pause au focus), une erreur reste jusqu’à fermeture ou nouvel
essai. La notification disparaît en fondu, sauf si la réduction des animations est activée.
`ActionToast` isole la file et les notifications RAC. La surface arrondie (24 px)
porte une petite croix ronde au coin supérieur droit : visible au survol ou au
focus clavier, toujours visible au toucher. Sa cible ne recouvre pas le texte.
Cette règle ne fige pas les hauteurs lors d’une navigation, d’un filtre ou d’un
changement d’étape.

L’espace client sert d’exemple pour [`@gaia/ui`](../packages/ui/src/index.ts). `GaiaScreen` reçoit
le nom, l’URL du logo et la couleur déjà validés par l’application ; l’image est chargée par
le navigateur, pas par Next.js. `GaiaPanel` structure la page ; les avis et les contrôles
d’accès s’emploient dans un formulaire `.gaia-form`, avec ou sans la variante `auth` du
panneau pour `PasswordField`. L’application garde les requêtes,
les redirections et les règles d’accès. Les [actifs partagés](../packages/ui/public/) gardent
leurs URL à la racine de l’espace, à l’exception des polices. Les deux applications
préchargent Geist et Outfit sous des URL dont l’empreinte dépend du contenu ; si elles
arrivent trop tard, le repli système reste affiché. La console conserve ses autres URL
d’actifs sous `/assets/`. Son aperçu partage
avec le thème client le calcul du texte noir ou blanc et du rapport de contraste.

### Buttons
Francs et calmes : un rectangle plein aux coins doux pour l'action principale, un contour pour
le reste.
- **Shape :** rectangle aux coins doux (rayon de contrôle, angle continu) ; 40 px minimum,
  32 px en petit, 44 px et toute la largeur sur l’écran de connexion.
- **Primary :** fond nuit, texte blanc. Un seul par vue.
- **Secondary :** fond blanc, bordure de 1 px en gris texte, texte obsidienne.
- **Tertiary :** texte nuit sans fond ni bordure, pour une action dans une ligne de tableau
  (« Modifier », « Corriger », « Renvoyer »).
  Pour une action présentée comme un lien de texte, utiliser `ActionButton variant="ghost"` de `@gaia/ui`
  (actions des tableaux d’administration et « Modifier » dans l’adresse e-mail). Le texte reste
  souligné et le fond transparent, même au survol et à l’appui. Le contrôle reste un bouton HTML ;
  pour naviguer vers une URL, utiliser un lien.
- **À pictogramme seul** : donner au `Button` RAC un nom accessible et une cible
  carrée adaptée à la taille du bouton. Pour une action discrète, garder le fond
  transparent au repos. Conserver les états de
  survol, de focus et d’appui (souris, tactile et clavier), sans agrandir le
  pictogramme ni recréer un composant enveloppe. En mouvement réduit, supprimer
  le changement d’échelle à l’appui. Le déclencheur de menu à trois points
  conserve son composant de menu et le fond neutre de l’état ouvert.
- **Actualisation manuelle** (application et console fournisseur) : un bouton
  discret avec le pictogramme `refaire`, sans texte visible.
  En attente, `isPending` interdit une nouvelle activation ; remplacer le
  pictogramme par l’indicateur CSS Gaia de petite taille, sans changement de
  dimensions ni de nom accessible. Utiliser « Actualiser le suivi » pour Espaces,
  « Actualiser » pour Utilisateurs, Crédits et Journal et « Actualiser les budgets »
  dans le dialogue des budgets. Après un échec d’actualisation en arrière-plan
  de l’administration, conserver les dernières données, l’avis d’erreur et
  le même pictogramme avec le nom accessible « Réessayer ». En revanche, si le
  premier chargement échoue, conserver un bouton avec le libellé visible « Réessayer ».
  Dans l’édition des budgets, distinguer le réessai de lecture qui conserve le
  brouillon de l’actualisation explicite qui le réinitialise : placer le réessai
  dans son propre contexte d’échec, sans déplacer l’action explicite.
- **Destructive :** fond obsidienne, texte blanc (« Retirer définitivement », « Supprimer »).
  Jamais rouge.
- **Envoyer :** un carré nuit aux coins doux, de 36 px ; à 45 % d'opacité tant qu'il n'y a rien à
  envoyer. Pendant une réponse, il devient « Arrêter » : le même bouton, avec un carré blanc.
- **En attente :** le bouton reste en place, à 60 % d'opacité, et ne peut pas être pressé deux fois.
- **Focus :** anneau nuit de 2 px, décalé de 2 px. Pour « Modifier » dans l’adresse e-mail
  rappelée, l’anneau suit le contour du groupe sans décalage.

### Chips
- **Source :** étiquette à bordure gris filet, le numéro de la source dans une petite marque nuit
  doux, le nom coupé par « … » au-delà de 300 px. Quatre visibles, puis « N autres ».
- **Suggestion** (écran vide) : 34 px de haut, bordure gris contour.
- **Étiquette de droit** (« Administrateur », « Designer ») : 24 px de haut, bordure gris clair,
  Geist 500 12,5 px.
- **« À confirmer » :** texte nuit sur nuit doux, dans l'en-tête de la carte de confirmation.
- **Réponse incomplète :** petite étiquette à cadre rouge sur fond blanc, pictogramme rouge,
  texte obsidienne en Geist 500 12,5 px.
- **Initiales :** un rond de 28 px, deux lettres en Geist 500 ; fond blanc et bordure gris texte
  dans la barre de gauche, fond neutre et bordure gris contour dans les tableaux.

### Cards / Containers
- **Carte de confirmation** (avant toute action qui crée ou modifie) : bordure de 1 px en gris
  texte, rayon de surface, en-tête sur fond neutre, contenu limité à huit lignes avec « Tout
  afficher », pied avec le bouton principal, « Annuler » et un rappel en gris texte. Sans ombre.
- **Dialogue :** 520 px, bordure gris filet, ombre « posé au premier plan », boutons en bas à droite.
- **Carte de connexion :** 420 px, mêmes bordure et ombre, marges intérieures de 32 px.
- **Menu :** bordure gris filet, ombre « flottant », éléments au rayon `element-de-menu`.
- **Encadré** (fichier joint, souvenirs transmis, effets d'un changement) : bordure gris filet,
  rayon d'encadré, sans ombre.

### Inputs / Fields
- **Style :** fond blanc, bordure de 1 px en gris champ, rayon de contrôle, 44 px de haut (42 px
  dans un dialogue, 36 px pour chercher dans une liste). Étiquette au-dessus en
  Geist 500 14 px, aide en 13 px gris texte.
- **Plusieurs lignes :** rayon de surface au lieu du rayon de contrôle.
- **Focus :** anneau nuit de 2 px, décalé de 2 px.
- **Erreur :** bordure en `--danger` ; dessous, une indication courte dans cette même
  couleur (`#BD493F`), sans pictogramme obligatoire. Le libellé invalide peut aussi
  prendre cette couleur. `FieldFeedback` réserve la hauteur du plus long message possible.
- **Bouton intégré à un champ :** texte ou pictogramme, le bouton reste transparent au repos,
  au survol, au focus et à l’appui, même si le pointeur quitte le bouton avant le relâchement.
  Dans `PasswordField`, le bouton RAC de l’œil conserve sa position et sa taille,
  son nom accessible, son état `aria-pressed`, son retour d’appui et son focus visible.
  Le bouton d’actualisation conserve, lui, son fond de survol.
- **Adresse e-mail en lecture seule (rappelée ou imposée) :** fond neutre, texte gris texte.
  L’adresse reste sélectionnable pour la copie, sans anneau de focus ni arrêt dans l’ordre
  de tabulation. Au survol, afficher l’adresse entière. Une adresse imposée, comme celle
  d’une invitation, garde son cadenas et n’a pas de bordure.
- **Adresse e-mail rappelée :** réunir l’adresse en lecture seule et « Modifier » dans une
  bordure gris contour. Présenté comme un lien de texte, « Modifier » reste souligné et garde
  sa place même si l’adresse est longue. Il agit sur le formulaire et reste un bouton HTML.
  Quand « Modifier » reçoit le focus au clavier, le contour nuit de 2 px entoure l’ensemble.
  Sélectionner l’adresse pour la copier ne change pas le contour.
- **Case et bouton radio :** 18 px, bordure gris texte ; cochés, ils passent en nuit.
- **Interrupteur :** 28 × 16 px, nuit allumé ; éteint, le gris de la bordure des contrôles
  (`#757D89`, 4,16:1 sur blanc, calculé). Fiches `switch-selected` et `switch`.
- **Contrôle à segments :** un cadre au rayon de contrôle, le segment choisi en nuit plein.

### Navigation
- **Logo :** en haut de la barre de gauche et au-dessus de la carte de connexion. C'est le logo
  du client ; dans le thème Gaia, le logo horizontal de Gaia. Il tient dans sa place sans être
  déformé, quelle que soit sa proportion. Sans logo, le nom de l'entreprise le remplace (c'est
  ce que fait le code du 25.11).
- **Barre de gauche :** lignes de 34 px au rayon de contrôle ; la ligne ouverte est blanche, en
  graisse 500, avec un contour `gris-contour` et l'ombre « ligne choisie ». « Nouvelle conversation » est un bouton
  secondaire de 38 px ; « Rechercher », un champ de 38 px.
- **Bloc de l'utilisateur :** en bas de la barre, sous un filet : les initiales, le nom, le nom
  de l'entreprise en 12,5 px gris texte, deux chevrons à droite. C'est un bouton de 48 px ; il
  ouvre le menu du compte au-dessus de lui.
- **Onglets** (administration) : texte en Geist 500 14,5 px, gris texte ; l'onglet choisi est en
  obsidienne, avec un filet nuit de 2 px sous l’onglet. Le libellé n’est pas souligné.

### Saisie du chat
La pièce maîtresse : une boîte blanche flottante, bordure gris champ, rayon `saisie`, ombre
« flottant ». Le texte en haut ; dessous, une ligne discrète : « + » pour joindre, le choix du
modèle, l'interrupteur « Mémoire personnelle pour cette conversation », puis le bouton d'envoi
à droite. Limites atteintes : fond neutre, sans ombre, bouton d'envoi gris clair.

### Échanges
- **Demande de l'utilisateur :** bulle à droite, 560 px au plus.
- **Réponse de Gaia :** du texte, sans bulle, sans avatar, sans logo. Chaque fait tiré d'un
  document porte le numéro de sa source.
- **Ce que Gaia a fait :** sous la réponse, après un filet : une phrase au passé, le nombre de
  sources, puis les sources. Seulement quand Gaia a consulté ou modifié quelque chose.
- **Sous une réponse :** une ligne discrète en gris texte : copier, refaire, « Mémoire utilisée »,
  le modèle de la réponse. Les variantes d'une réponse se parcourent par deux flèches et un
  compteur.
- **Contexte résumé :** une phrase en gris texte au milieu du fil, entre deux filets.
- **Indicateur de travail :** bibliothèque `thinking-orbs` (MIT, version 0.3.1 relevée le
  24.11.2026), taille 20, une seule couleur ; elle respecte le réglage « moins de mouvement ».

### Signalements
| Niveau | Aspect |
|---|---|
| On peut continuer | cadre rouge de 1 px, fond blanc, pictogramme rouge, texte obsidienne |
| Grave, bloquant ou irréversible | cadre rouge de 2 px, fond rouge, titre en graisse 600 |
| Information, fait accompli | cadre gris filet de 1 px, fond blanc, pictogramme gris texte (« i » ou coche) : « La mémoire personnelle est éteinte pour toutes vos conversations. » |

Le rouge est réservé à ce qui demande une action ou empêche d'avancer. Un état voulu par
l'utilisateur (mémoire éteinte, compte non connecté) n'est pas une erreur : niveau
« information » ou simple texte gris.

### Confirmation d'une action réussie
Hors du chat, une action réussie se confirme toujours de la même façon : le signalement
« fait accompli » (coche grise, titre court, détail facultatif), posé en haut au centre de la
fenêtre, avec l’ombre « flottant ». `ActionToast` l’annonce sans prendre le focus. F6 mène à
la notification ; sa fermeture rend le focus à l’élément quitté. Elle peut porter un lien
vers la suite (« Voir le journal »). Pas de bouton « Annuler » quand
l'action est définitive. Exemples : « Souvenir corrigé. », « Conversation supprimée. »,
« Compte déconnecté. », « Budget de Luca Modèle modifié. ». Dans le chat, c'est la ligne « ce
que Gaia a fait » qui confirme.

Si l'enregistrement échoue dans un dialogue : le dialogue reste ouvert, le texte saisi est
gardé, un signalement simple en haut du dialogue dit quoi faire.

### Chargement
Si une liste ou une recherche tarde, une ligne en gris texte le dit, précédée de l'anneau qui
tourne : « Recherche… », « Chargement… ». Délai avant de l'afficher : pas fixé. Pas de
squelette dessiné.

### Dialogues de confirmation
- Titre en forme de question, la chose concernée rappelée dessous entre guillemets, puis ce
  qui part et ce qui reste. « Annuler » à gauche du bouton d'action, les deux en petit (32 px).
- **Suppression d'une chose** (une conversation, un souvenir) : texte simple, bouton obsidienne.
- **Suppression de tout, départ d'une personne** : un signalement grave dans le dialogue, avec
  la liste de ce qui part et de ce qui reste, puis le bouton obsidienne. Pour le départ d'une
  personne, il faut en plus taper son nom ; le bouton reste à 45 % d'opacité jusque-là.
- Un dialogue ne s'ouvre que pour confirmer ou pour un court formulaire. Renommer se fait sur
  place, sans dialogue.

### Menus
Surface blanche, bordure gris filet, rayon de surface, ombre « flottant », 6 px de marge
intérieure ; éléments au rayon `element-de-menu`. Un filet sépare l'action destructrice, écrite avec des
points de suspension quand elle ouvre un dialogue (« Supprimer… »). 220 à 360 px de large.
- **Choix du modèle :** s'ouvre au-dessus de la saisie. Par modèle : le nom en graisse 500,
  l'étiquette « Par défaut », une description courte et le coût relatif en gris texte ; le
  modèle choisi a un fond neutre et une coche nuit. En bas, après un filet, une phrase dit que
  le choix vaut pour les prochains messages.
- **Toutes les sources :** ouvert par « N autres » ; les sources numérotées comme dans la
  réponse, 292 px de haut au plus, puis la liste défile.
- **Actions d'une ligne** (conversation, personne, souvenir, entrée) : l'action principale de
  la ligne, s'il y en a une, est en clair, en bouton de texte (« Modifier » dans les crédits,
  « Corriger » dans la mémoire) ; les autres sont derrière trois points, au bout de la ligne.
  Les trois points sont un bouton de 32 px ; ils sont visibles au survol et au clavier dans la
  barre de gauche, toujours visibles dans un tableau.
- **Menu du compte :** ouvert par le bloc de l'utilisateur, au-dessus de lui, 256 px : le nom
  et l'adresse, un filet, « Réglages », « Se déconnecter », chacun avec son pictogramme.
- **Filtre d'une liste :** un bouton secondaire de 36 px qui dit le choix en cours
  (« Provenance : toutes ») et ouvre un menu de 240 px ; le choix en cours porte une coche nuit.

### Recherche
- « Rechercher », dans la barre de gauche, devient un champ : bordure gris champ, anneau de
  focus, une croix pour effacer.
- Les résultats remplacent le chat dans la zone de travail, dans une colonne de 760 px au plus :
  une phrase de compte, puis une ligne par conversation, séparées par un filet : le titre en
  graisse 500, la date à droite en gris texte, dessous un extrait de deux lignes au plus.
- Le mot cherché est surligné : fond bulle de l'utilisateur, graisse 500, pas de couleur d'action.
- Sans résultat : une phrase qui redit le mot cherché et ce sur quoi porte la recherche.

### Recherche et filtre dans la mémoire
Au-dessus du tableau, sur une ligne : un champ de 36 px avec une loupe (« Rechercher dans mes
souvenirs », 360 px au plus), puis le filtre. La liste se réduit à mesure qu'on écrit ; le mot
cherché est surligné comme dans la recherche des conversations, dans le souvenir et dans sa
provenance ; une croix de 32 px efface. Sous le tableau, le compte : « 2 souvenirs sur 5 pour
« clôture ». » Filtre de « Ma mémoire » : la provenance (toutes, conversations, documents,
e-mails, écrits par vous). Filtre de « Mémoire de l'entreprise » : la catégorie. Rien ne
correspond : un état vide qui redit ce qui est cherché, avec « Tout réafficher ». Les tickets ne
prévoient ni cette recherche ni ce filtre : demandés par Gilbert le 25.11.2026, à voir avec
Mateo. Le journal n'en a pas.

### Renommer une conversation
Là où le titre est affiché, sans l'ouvrir et sans boutons (#261) : depuis le « … » d'une ligne
de l'historique, la ligne devient un champ de 34 px au moins, dont le texte passe à la ligne
comme le titre ; depuis le « … » de l'en-tête, le titre devient un champ de 40 px sur une
ligne, dans la typographie du titre. Le texte reste où était le titre. Entrée enregistre,
Échap annule, quitter le champ enregistre ; un titre vide ou inchangé garde le titre d'avant.
Pendant l'enregistrement, le champ est grisé ; refusé, il garde son texte, avec le message
sous lui en rouge texte (fiches `sidebar-item-field`, `sidebar-item-field-pending` et
`title-field` de `DESIGN.md`).

### Lignes de réglage
Pour les réglages personnels : une ligne par réglage, séparées par un filet, 16 px au-dessus et
au-dessous, dans une colonne de 760 px au plus. À gauche, un titre en graisse 500 et une
explication en 13,5 px gris texte (66 caractères par ligne au plus) ; à droite, une seule
action, en bouton secondaire petit. Une connexion porte en plus un pictogramme dans un rond de
36 px et son état sur une ligne (coche grise et adresse du compte). Un signalement lié à une
ligne se place sous son explication.

### Interrupteur avec libellé
L'interrupteur, puis son libellé. Il annonce son état aux lecteurs d'écran (`role="switch"`).

Les deux interrupteurs de la mémoire personnelle écrivent leur portée (Gilbert, 25.11.2026) :
- dans la saisie du chat : « Mémoire personnelle pour cette conversation », sur une ligne, en
  gris texte ;
- dans l'écran « Mémoire » : « Mémoire personnelle » en graisse 500 et, dessous, « Pour toutes
  vos conversations » en 13 px gris texte.

Quand la mémoire est éteinte pour toutes les conversations, l'interrupteur de la saisie est
figé (éteint, à 50 % d'opacité) et une phrase sous la saisie mène à « Mémoire » : « Mémoire
personnelle éteinte pour toutes vos conversations. Ouvrir « Mémoire » pour la rallumer. »
L'interrupteur figé est retenu par Gilbert (25.11.2026) et reste à confirmer avec Mateo : le
ticket n° 47 dit seulement que le réglage est global ou par conversation, pas ce que montre la
saisie quand il est éteint partout.

### États vides
Un titre en graisse 500 et une ou deux phrases en gris texte, alignés à gauche, sans
illustration ni pictogramme, 56 caractères par ligne au plus. La phrase dit ce qui apparaîtra à
cet endroit et comment, pas seulement qu'il n'y a rien. Après une recherche ou un filtre sans
résultat, l'état vide redit ce qui est cherché et propose de tout réafficher.

### Provenance d'un souvenir
Un pictogramme de 15 px et un nom en gris texte, coupé par « … » : une bulle pour une
conversation, une feuille pour un document, une enveloppe pour un e-mail, un crayon pour
« Écrit par vous ». Un souvenir corrigé à la main le dit sur une seconde ligne, en 13 px. Dans
le tableau, le souvenir garde la colonne la plus large et tient en trois lignes au plus ; le
texte entier se lit dans « Corriger ». « Corriger » est en clair au bout de chaque ligne ;
« Voir d'où il vient » et « Supprimer… » sont derrière les trois points. L'écran ne dit pas à
quoi un souvenir a servi (Gilbert, 25.11.2026).

### Tableaux
Sans cartes : en-têtes en gris texte, lignes de 52 px séparées par un filet, chiffres alignés à
droite en chiffres tabulaires. Largeurs fixées par colonne ; le nom prend le reste et se coupe.
En fenêtre étroite, voir « Layout ».

### Jauges
Une barre de 6 px, piste gris filet, remplissage gris texte ; à partir de 80 %, le remplissage
passe en obsidienne et un pictogramme rouge l'accompagne. Jamais plus de 100 % à l'écran.

### Bulle d'aide
Fond obsidienne, texte blanc en 13 px, 260 px de large au plus.

## Do's and Don'ts

### Do:
- **Do** réserver nuit aux actions : bouton principal, lien, onglet choisi, interrupteur, numéro
  de source, anneau de focus.
- **Do** mettre la réponse d'abord, puis ce que Gaia a fait et les sources.
- **Do** passer le nom, le logo et la couleur des actions par les paramètres de l'espace, les
  rayons par les variables du thème, et les tailles de texte par des `rem`.
- **Do** donner un angle continu à tout ce qui a des coins, et prévoir le rayon de repli.
- **Do** écrire la portée d'un réglage quand il existe à deux endroits (« pour cette
  conversation », « pour toutes vos conversations »).
- **Do** confirmer toute action réussie hors du chat par la ligne grise à coche.
- **Do** vérifier chaque nouvel écran avec une autre couleur que celle de Gaia.
- **Do** donner à tout signalement un pictogramme et une phrase, en plus du cadre rouge.
- **Do** garder le texte en obsidienne sur blanc, et le texte secondaire en gris texte.
- **Do** couper un texte long par « … » sur une ligne et donner la valeur entière au survol.
- **Do** donner à tout ce qui se clique un vrai bouton ou un vrai lien, un nom lisible par un
  lecteur d'écran et l'anneau de focus.

### Don't:
- **Don't** écrire du texte en rouge, sauf pour les libellés des champs invalides et les messages d’erreur sous les champs avec `--danger` (`#BD493F`).
  Ne pas colorer en rouge un bouton d’action destructrice.
- **Don't** ajouter une couleur de succès ou d'avertissement.
- **Don't** mettre le logo ou un avatar devant les réponses de Gaia.
- **Don't** poser une ombre sur ce qui ne flotte pas.
- **Don't** reprendre les effets du site web : titres brouillés, boutons aimantés, flous.
- **Don't** montrer un mode sombre : il n'est pas dessiné, et la marque n'en a pas encore.
- **Don't** utiliser de code suisse (croix, rouge « suisse », Alpes).
- **Don't** écrire en dur le nom « Gaia » de l'espace, le logo ou la couleur des actions dans un
  composant.
- **Don't** proposer un réglage d'arrondi par client.
- **Don't** appliquer l'angle continu à un cercle qui n'est pas un bouton (initiales,
  interrupteur, numéro de source).
- **Don't** cacher l'action principale d'une ligne derrière trois points.
- **Don't** étendre la couleur primaire au-delà du bouton principal, des marques de sélection
  et des nuances de marque de l’espace. Les titres et les gris du texte restent neutres.
- **Don't** remplir le fond d’un bouton intégré à un champ, quel que soit son état ;
  pour l’œil du mot de passe, utiliser l’option explicite de fond transparent.
- **Don't** agrandir un pictogramme de bouton au survol.

## Écrans et maquettes

Dans le dépôt du code, le tour 9 est dans `docs/design/gaia-2026-11-24/interface/tour-9-2026-11-24/`
et le tour 10 dans `docs/design/gaia-2026-11-25/interface/tour-10-2026-11-25/`. Le tour 10
reprend tous les fichiers du tour 9 et ajoute les siens : c'est lui qui fait foi. Télécharger
le dossier, puis ouvrir les fichiers par double-clic. Les 18 fichiers du tour 10 portent les
corrections du 25.11.2026 : dans ce dossier, même un écran marqué « 9 » a les angles continus,
le bloc de l'utilisateur en bouton et les libellés corrigés.

| Écran | Maquette | Tour | Tickets |
|---|---|---|---|
| Connexion, page 1 : l'adresse | `connexion-1-adresse.html` | 9 | n° 29, 39 |
| Connexion, page 2 : le mot de passe | `connexion-2-mot-de-passe.html` | 9 | n° 29 |
| Connexion : erreurs, mot de passe oublié, invitation, première connexion | `connexion-etats.html` | 9 | n° 29, 30, 39 |
| Chat : une réponse avec ses sources, une action à confirmer | `chat.html` | 9 | n° 33, 43, 48 |
| Chat : conversation vide | `chat-vide.html` | 9 | n° 33 |
| Chat : travail en cours, pièces jointes, variantes, limites, erreurs, mémoire éteinte pour la conversation ou partout | `chat-etats.html` | 9, corrigé | n° 33, 34, 38, 41, 47 |
| Chat : recherche en cours, menu d'une conversation, renommer, supprimer, choix du modèle, toutes les sources | `chat-historique-etats.html` | 10 | n° 35, 37, 43 |
| Recherche dans les conversations | `recherche.html` | 10 | n° 35 |
| Mémoire personnelle, avec recherche et filtre | `memoire.html` | 10 | n° 47 |
| Mémoire de l'entreprise, en lecture, avec recherche et filtre | `memoire-entreprise.html` | 10 | n° 46 |
| Mémoire : actions d'une ligne, corriger, échec, confirmation, supprimer, provenance, chercher, filtrer, éteinte, vide | `memoire-etats.html` | 10 | n° 46, 47 |
| Réglages personnels : connexions, conversations, compte | `reglages.html` | 10 | n° 35, 40 |
| Réglages : connecter, réautoriser, déconnecter, tout supprimer, menu du compte, mot de passe, connexion par un compte tiers | `reglages-etats.html` | 10 | n° 35, 40 |
| Administration : utilisateurs | `administration-utilisateurs.html` | 9 | n° 30, 55 |
| Administration : crédits | `administration-credits.html` | 9, corrigé au 10 | n° 31, 36 |
| Administration : mémoire de l'entreprise | `administration-memoire.html` | 9 | n° 46 |
| Administration : journal | `administration-journal.html` | 10 | n° 30 |
| Administration : inviter, droits, départ, budgets, publication, changement enregistré, journal vide | `administration-etats.html` | 9, corrigé | n° 30, 31, 36, 46, 55 |

**Numéros de tickets dans les maquettes.** Les planches du tour 9 (`chat-etats.html`,
`connexion-etats.html`, `administration-etats.html`) citent les anciens tickets, n° 1 à 27,
fermés depuis ; leur chapeau le dit. Les planches du tour 10 et le tableau ci-dessus citent les
tickets de réalisation, n° 29 à 58 (relevé du 25.11.2026).

Correction du tour 10 sur les crédits : la répartition de la consommation se fait par modèle
seulement ; la colonne « Par type d'usage » du tour 9 est retirée (réponse de Mateo, 25.11.2026).

Sans maquette : la section « Documents » (charte et modèles), qui reprend l'interface du
produit documentaire, et les préférences de l'utilisateur (taille du texte, clair ou sombre).
Pour la console du fournisseur, voir la [section dédiée](#console-fournisseur).

## Règles d'affichage

Ce que les maquettes supposent du code. Les seuils marqués « proposition » peuvent bouger.

- **Texte long :** une ligne coupée par « … » pour un titre de conversation, un nom de personne,
  de source, de modèle ; la valeur entière au survol. Un texte sans espace (adresse web) se
  coupe n'importe où dans une bulle, une carte ou un tableau.
- **Sources :** afficher le titre, sans date ni version consultée. Garder les renvois
  vérifiables (page, extrait ou cellules) et signaler si l’actualité ne peut pas être vérifiée.
  Quatre sources visibles, puis « N autres » (proposition).
- **Carte de confirmation d’une écriture externe :** montrer le compte connecté, les cibles
  et les changements avant le bouton de confirmation. Pour Gmail, distinguer le compte où le
  brouillon sera créé de ses destinataires. Texte limité à huit lignes, « Tout afficher »
  pour le déplier.
- **Conversation sans titre :** « Sans titre ».
- **Conversations groupées par date :** « Aujourd'hui », « Cette semaine », « Plus ancien ».
  La liste défile seule ; au-delà de quelques centaines, la charger par tranches.
- **Initiales :** deux lettres au plus (premier et dernier mot du nom), en capitales, découpées
  par caractère entier ; à défaut de nom, d'après l'adresse ; sinon un pictogramme.
- **Pluriels :** « 1 source lue », « 2 sources lues », « 1 crédit », « 1 souvenir ».
- **Nombres :** séparateur de milliers selon la langue ; crédits entiers ; chiffres tabulaires
  dans les tableaux et les jauges.
- **Pourcentages :** jamais plus de 100 % à l'écran ; enveloppe à zéro : un tiret, pas de division.
- **Crédits pour un collaborateur :** des pourcentages seulement, jamais de nombre de crédits.
- **Dates :** « Aujourd'hui », puis le jour et le mois (« 19 novembre ») ; l'heure seulement
  dans le journal.
- **Pendant qu'un outil travaille :** la ligne « ce que Gaia fait » est à la place de la
  réponse, au présent, et les sources s'ajoutent à mesure. Quand la réponse arrive, la ligne
  passe dessous, au passé.
- **Ce qui est figé :** saisie figée quand les limites sont atteintes ; bouton en attente après
  un clic, jamais pressable deux fois.
- **Après une action hors du chat :** la ligne grise à coche, en bas de la zone de travail,
  quelques secondes (durée pas fixée).
- **Liste ou recherche qui tarde :** une ligne grise, « Recherche… » ou « Chargement… ».
- **Recherche dans la mémoire :** la liste se réduit à mesure qu'on écrit ; elle porte sur le
  texte du souvenir et sur sa provenance (proposition).
- **Mot de passe :** la ligne « Mot de passe » des réglages n'apparaît pas pour une personne
  qui ouvre Gaia avec un compte tiers ; une phrase dit où il se change.
- **Fenêtre de 900 à 1100 px :** les tableaux replient ou effacent leurs colonnes secondaires
  (voir « Layout »).
- **Mouvement :** aucune animation décorative. L’indicateur de travail, le curseur d’une
  réponse en cours et le retour d’appui des boutons à pictogramme respectent le
  réglage « moins de mouvement », quel que soit le mode d’activation.

## Primitives de l’interface

| Usage | Choix |
|---|---|
| Actions | `Button` RAC ; `ActionButton` pour réserver la place de l’indicateur d’attente |
| Saisie, libellé, aide, erreur | `TextField`, `Input`, `Label`, `Text slot="description"` et `FieldError` RAC ; `FieldFeedback` pour réserver l’espace |
| Choix multiples | `Checkbox` RAC avec indicateur Gaia et état sélectionné distinct en couleurs forcées |
| Menu de commandes et de destinations | `GaiaDropdown` : `MenuTrigger`, `Popover`, `Menu`, `MenuItem` RAC ; conserver les URL des destinations |
| Dialogue | `GaiaModal` : `ModalOverlay`, `Modal` et `Dialog` RAC |
| Tableau interactif | `GaiaTable` et les éléments de collection RAC ; conserver en-têtes, cellules et accès aux actions en disposition empilée |
| Chargement | Indicateur et squelette en HTML/CSS Gaia ; état annoncé par le contrôle ou la région concernée, formes décoratives masquées aux lecteurs d’écran |
| Résultat d’une action | `ActionToast` de Gaia, seul point de contact avec la file et les API de notification instables de RAC |
| Structures et éléments purement visuels | HTML sémantique et CSS Gaia |

Propres à Gaia, à construire : la saisie du chat, la bulle de l'utilisateur, la ligne « ce que
Gaia a fait », la carte de confirmation, la jauge, la ligne de réglage, le bloc de
l'utilisateur.

## Accessibilité

Objectifs de conception, pas une conformité déclarée.

- Tout ce qui se clique est un vrai bouton ou un vrai lien, avec un nom lisible par un lecteur
  d'écran ; un bouton sans texte (trois points, envoyer, joindre, effacer) a un libellé.
- Anneau de focus visible sur tout ce qu'on atteint au clavier ; l'ordre du clavier suit
  l'ordre de lecture.
- Jamais la couleur seule : un signalement a un pictogramme et une phrase ; un onglet choisi a
  un trait et une graisse ; une jauge haute a un pictogramme.
- Les pictogrammes sont des dessins au trait, jamais des caractères (« ⚠ », « ✓ ») ni des émojis.
- Texte courant et texte secondaire à 4,5:1 au moins sur leur fond ; pas de texte en `gris-clair`
  ni en `gris-contour` sur fond blanc.
- Une erreur de champ est annoncée (`role="alert"`) et reliée à son champ ; elle dit le problème
  et quoi faire.
- Cibles de 32 px au moins ; 44 px sur l’écran de connexion. La fermeture d’une
  notification reste accessible sans chevaucher le message à 320 px de large.
- La confirmation d’une action s’annonce sans prendre le focus. Un interrupteur
  figé le dit (`aria-disabled`) et la phrase voisine explique pourquoi.
- Un menu ouvert par un bouton l'annonce (`aria-haspopup`, `aria-expanded`).

## Textes de l'interface

Tous les textes des maquettes sont des propositions, sauf « Limites atteintes », fixé par les
tickets.

- Vouvoiement, phrases courtes, mots de tous les jours. Pas de jargon (« jeton », « contexte »,
  « prompt »).
- Gaia est « elle ». L'utilisateur lit « votre mémoire », « vos documents ».
- Un bouton nomme son action (« Créer le brouillon », pas « OK ») ; un dialogue pose une question.
- Une erreur dit ce qui s'est passé et ce qu'on peut faire, sans s'excuser.
- On dit « mémoire de l'entreprise », « souvenir », « conversation », « modèle », « crédits ».
- Une confirmation tient en deux ou trois mots, au passé, avec un point : « Souvenir corrigé. »
- On n'accorde pas un texte au genre supposé de la personne : « Session ouverte sur cet
  appareil », pas « Vous êtes connectée ».
- Typographie française : guillemets « », espace insécable devant : ; ? ! et dans les
  guillemets, apostrophe courbe.

### Mots de l'interface et glossaire du dépôt

Les maquettes parlent à l'utilisateur ; `GLOSSARY.md` fixe les mots du projet. Correspondance
relevée le 25.11.2026 ; les mots de l'interface sont des propositions.

| Dans l'interface | Dans le glossaire |
|---|---|
| « Mémoire personnelle », « Ma mémoire » | Mémoire utilisateur |
| « Mémoire de l'entreprise » | Mémoire entreprise |
| « Souvenir » | une information de la mémoire utilisateur |
| « Entrée » (de la mémoire de l'entreprise) | une information publiée dans la mémoire entreprise |
| « Budget du cycle », « Enveloppe du cycle » | Budget individuel, Enveloppe mensuelle |
| « Crédits » | Crédits IA |
| « Designer » (étiquette de droit) | Autorisation designer |
| « Modèle » | Nom de modèle affiché |
| « Retirer de l'entreprise » | Départ définitif |
| « Compte Google pour vos documents et votre messagerie » | Compte Google connecté pour les outils |

Le glossaire a encore « Souvenir épinglé » ; le ticket n° 47 écarte l'épinglage et aucun écran
ne le montre.

## Personnalisation par client

Chaque entreprise cliente a son espace, et cet espace porte son apparence. Trois paramètres,
réglés par l'équipe Gaia quand elle crée l'espace (console du fournisseur ; spécification du
pilote et ticket « Provisionner un espace d'entreprise isolé »). L'administrateur de
l'entreprise ne les modifie pas.

| Paramètre | Thème Gaia (par défaut) | Où il s'applique |
|---|---|---|
| **Nom** | Gaia | Écran de connexion ; sous le nom de l'utilisateur, en bas de la barre de gauche |
| **Logo** | Logo horizontal de Gaia | En haut de la barre de gauche ; au-dessus de la carte de connexion |
| **Couleur primaire** | `nuit` dans la console et dans un espace sans couleur enregistrée | Bouton principal et marques de sélection ; nuances de marque de l’espace (dégradé, ombre des panneaux, barre latérale, bulle, bords des champs, pastille d’initiales) |

**Ce qui reste Gaia dans tous les espaces** (« Gaia en signature », Gilbert, 23.11.2026) :
l'assistant s'appelle Gaia ; Outfit et Geist ; l'obsidienne, le blanc et les gris du texte et des
filets ; le rouge des
signalements ; les arrondis ; la mise en page, les pictogrammes et la géométrie des ombres.

**Nuances de l’espace.** Le dégradé part de la teinte de l’entreprise et atteint le fond neutre
`#F1F4F8` à 65 %. L’ombre du panneau garde son décalage de `0.75rem`, son flou de `2rem` et
son alpha `0x12`. Pour `nuit`, les références sont `#DDE4EC` et `#182B4412`.
La barre latérale (`barre-haut`, `barre-bas`), la bulle du message envoyé et la pastille
d’initiales (`bulle-utilisateur`), le fond doux (`nuit-doux`) et les bords des champs
(`gris-champ`) gardent leur clarté et prennent la teinte de l’entreprise.

Le nom, l’URL du logo et la couleur au format `#RRGGBB` s’appliquent notamment à la connexion
et à l’invitation. Ces écrans utilisent les rayons fixes du thème. La charte documentaire
ne dépend pas de l’apparence de l’espace.

**À essayer avant de dire qu'un écran tient :** une couleur claire et une couleur vive ;
un nom d'entreprise très long ; un logo très large, un logo
carré, pas de logo.

Deux réglages sont à l'utilisateur, pas au client, et ne sont pas encore dessinés : la taille du
texte et le mode clair ou sombre.

## Ce qui n'est pas encore conçu

Mode sombre ; tailles de texte au choix de l'utilisateur ; petits écrans ; autres états de
survol et d’appui ; durées et courbes des transitions ; rendu des écrans avec le nom,
le logo et la couleur d'un client ; préférences de l'utilisateur ; squelettes de chargement ;
recherche et filtre dans le journal ; raccourcis clavier ; lien d'aide ; actions groupées.
La section « Documents » n’a pas de maquette (voir « Écrans et maquettes »).

## Console fournisseur

La console (`apps/provider`) permet de provisionner les espaces et de remettre les premières
invitations. Elle garde son nom, son logo Gaia et son accent `#263E6C` même lorsqu’un opérateur
modifie l’apparence d’un client. Le formulaire client ne change pas le thème de la console.
La connexion reprend le dégradé et les états des actions de l’espace d’entreprise, avec
`#263E6C` comme seule couleur principale.

Elle reprend le tour 10 de l’espace d’entreprise : barre de gauche, en-tête, tableau sans
cartes, menus, dialogues, signalements et angles continus avec leurs rayons de repli (voir
« Shapes »). Proposition de Gilbert du 27.11.2026, à valider par Mateo.

- **Menus et dialogues.** Le `GaiaDropdown` partagé remplace le popover natif des actions de
  ligne. RAC ancre le menu aux trois points et le repositionne au bord de la fenêtre.
  L’action principale reste en clair ; le menu présente ses liens et commandes en lignes
  plates, non soulignées et sans bordure individuelle, avec un focus clavier visible.
  Le menu se ferme avant l’ouverture d’un dialogue. À la fermeture, le focus revient
  aux trois points de la même ligne, ou au bouton qui a ouvert le dialogue directement.
  Pour un renouvellement, le focus initial va sur « Annuler » ; pour une correction, sur
  le champ d’adresse e-mail.
- **Dialogue partagé.** Réutiliser [`GaiaModal`](../packages/ui/src/modal.tsx) pour un formulaire
  ou une confirmation qui doit interrompre la page. Le panneau fait 520 px sur grand écran,
  se place en bas de l’écran sous 640 px, au centre au-delà, et défile d’un seul tenant si la hauteur
  manque : le titre, le nom de l’espace, les champs et les actions restent accessibles. Le titre Outfit fait 20 px.
  Les rayons continus (et de repli) suivent « Shapes » pour le panneau, les champs, les
  boutons et les signalements. Les champs font au moins 42 px et les boutons de confirmation
  au moins 32 px. « Annuler » reste bordé même hors focus. RAC confine et restitue le focus.
  Hors menu, réutiliser `GaiaTableModalTrigger` : le bouton garde le focus jusqu’à l’ouverture
  et monte le dialogue uniquement pendant son affichage. La page fournit le contenu et les
  actions et garde la main sur les données, les requêtes et les résultats. Si une écriture
  laisse la page ouverte, la page signale l’attente et empêche un nouvel envoi ; le
  dialogue bloque Échap et « Annuler ». Un clic hors du panneau ne le ferme pas.
- **Fondations.** Logo horizontal et polices Geist (texte) et Outfit (titres) servis par la
  console. Les couleurs, les ombres et les rayons sont ceux de l’en-tête de ce fichier.
- **Cadre commun.** « Espaces », « Nouvel espace » et « Modifier l’apparence » partagent la
  barre latérale de 280 px, le logo de 132 px et l’en-tête d’au moins 56 px avec un titre
  Outfit de 20 px. Les dimensions en `rem` correspondent à la taille de texte par défaut.
  La barre reste en place au défilement sur grand écran et passe en haut à `60rem` et en dessous.
  Elle reprend le dégradé du tour 10, de `barre-haut` à `barre-bas` atteint à 60 % de sa hauteur.
- **Connexion.** La console partage le formulaire en deux étapes (`TwoStepSignIn`) et son
  panneau avec les espaces clients : d’abord l’adresse e-mail, puis le mot de passe.
  Sous chaque champ, réserver la hauteur du message de validation, selon le nombre
  de lignes qu’il occupe. Rapprocher « Continuer » du champ e-mail pour compenser
  l’espace réservé et garder le formulaire compact.
  Aux deux étapes, le logo horizontal Gaia (150 px) apparaît seul au-dessus du panneau
  de 420 px. Le panneau s’adapte aux écrans étroits. La connexion d’un espace client garde
  le nom de l’entreprise, accompagné de son logo si elle en a configuré un. L’accès à la
  console reste réservé à l’équipe d’exploitation et sa session est distincte des sessions clients.
- **Espaces.** La recherche et le filtre d’état sont suivis de l’action principale
  « Créer un espace », alignée à droite lorsque la largeur le permet.
  Elle ouvre la page de création sans onglets de filtre.
  L’heure du dernier relevé et le bouton discret à pictogramme seul `refaire`
  (nom accessible « Actualiser le suivi », remplacé visuellement par un indicateur CSS
  pendant l’attente) restent groupés, y compris en disposition étroite.
  L’actualisation conserve le filtre et efface l’éventuel avis d’erreur de reprise.
  Les espaces qui attendent l’opérateur passent en tête : problème à débloquer,
  lien à transmettre ou apparence à vérifier. Un renouvellement refusé est informatif.
  Le tableau partagé `GaiaTable` reprend le bandeau gris, les lignes et les actions de
  « Membres ». Il occupe toute la largeur du contenu ; la recherche fait 28 rem au plus,
  le filtre d’état la suit et « Créer un espace » reste au bord droit. Dans toute la console, le contenu
  va jusqu’au bord sans que rien soit étiré, comme dans l’administration ; ce choix reste un point à
  améliorer, ce n’est pas une priorité, puisqu’il concerne surtout la console fournisseur.
  L’origine et le suivi peuvent passer sur plusieurs lignes. Sous `46rem` de largeur
  disponible, les cellules s’empilent sans masquer ces détails ni les actions. Ne pas reprendre le plancher de `900px` des maquettes
  de l’espace d’entreprise.
- **Suivi.** Le libellé de l’état, précédé d’un pictogramme : alerte rouge pour un problème,
  lien pour une invitation à transmettre, anneau qui tourne pour une étape en cours, coche ou
  « i » gris pour un état final. L’explication suit en gris. Le pictogramme et le rouge ne
  remplacent pas le texte. Distinguer le déploiement de la remise de l’invitation.
- **Actions d’une ligne.** La prochaine action est soulignée comme « Modifier les droits »
  dans « Membres », sans contour au repos. Les réglages et actions secondaires se trouvent
  dans la fiche de l’espace, ouverte depuis son nom. L’inventaire indique quand vérifier
  l’instance dans l’outil d’exploitation. Les dialogues de renouvellement et de correction
  de l’invitation dans Accès rappellent l’espace concerné. Le renouvellement indique que
  l’adresse ne change pas et que l’ancien lien sera invalidé. Si une correction d’adresse
  est refusée mais reste possible, le dialogue garde la saisie et explique le refus.
- **Reprise d’un déploiement vérifié.** Après vérification de l’instance dans l’outil
  d’exploitation, « Renseigner le déploiement vérifié » ouvre la fiche au titre du bloc
  de reprise. La correction du secret se fait dans ce même bloc. Le secret reste masqué
  et jamais prérempli. Annuler efface la saisie sans modifier l’espace. Une seule soumission
  peut être en cours ; le pictogramme d’actualisation relit le suivi sans perdre le filtre.
- **Nouvel espace.** Une page à part, en trois parties (espace, apparence, premier
  administrateur). Une erreur de validation garde les valeurs saisies et affiche le motif.
  Un envoi au-delà de la limite de taille ne conserve pas les valeurs.
- **Apparence de l’espace.** Le formulaire règle le nom, le logo et la couleur d’action ; le
  thème fixe les arrondis. À côté, un aperçu de la connexion du client avec les valeurs
  enregistrées : nom, bouton dans sa couleur et contraste du texte, calculé comme dans
  l’espace client. Le logo n’y est pas affiché.
- **Transmission.** Le dialogue ne charge le lien et son destinataire qu’à l’ouverture.
  Le lien ne figure pas dans le tableau ; le champ en lecture seule et le bouton de copie
  restent accessibles au clavier. Ouvrir le dialogue ou copier le lien ne confirme pas la
  transmission. Le dialogue retire le lien et son destinataire à la fermeture et au départ
  de la page, avant une éventuelle restauration par l’historique.
- Garder le lien d’évitement, les libellés natifs et l’anneau de focus.

Références : [console locale dans le README](../README.md#console-locale-interactive),
[styles de la console](../apps/provider/app/provider-console.css),
[inventaire](../apps/provider/app/workspace-inventory.tsx) et
[composants partagés](../packages/ui/src).
