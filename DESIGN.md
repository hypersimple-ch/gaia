---
name: Gaia — application
description: Assistant de travail des PME. Thème Gaia par défaut ; le nom, le logo et la couleur se règlent pour chaque client.
colors:
  obsidienne: "#0F1115"
  blanc: "#FFFFFF"
  nuit: "#263E6C"
  nuit-doux: "#E5E8ED"
  gris-texte: "#5B6270"
  gris-champ: "#8A92A0"
  gris-clair: "#A9B0BC"
  gris-contour: "#C3CCD7"
  gris-filet: "#E2E7ED"
  fond-neutre: "#F1F4F8"
  bulle-utilisateur: "#DDE4EC"
  rouge: "#D4574E"
  rouge-texte: "#B9453B"
  rouge-fond: "#FDF5F4"
  rouge-bouton-fond: "#FAEBEA"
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
  body-strong:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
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
# borderColor et borderWidth : le vérificateur @google/design.md (0.5.0) ne connaît pas ces deux propriétés et les signale. Ces avertissements sont connus : les ignorer. Le robot du design, lui, les compare à l'écran.
components:
  button-primary:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "40px"
  button-primary-console:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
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
  button-secondary-console:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
  button-tertiary:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
  button-destructive:
    backgroundColor: "{colors.rouge-bouton-fond}"
    textColor: "{colors.rouge-texte}"
    rounded: "{rounded.controle}"
    minHeight: "40px"
  button-destructive-console:
    backgroundColor: "{colors.rouge-bouton-fond}"
    textColor: "{colors.rouge-texte}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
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
  field-copyable:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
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
  menu-item-destructive:
    textColor: "{colors.rouge-texte}"
    rounded: "{rounded.element-de-menu}"
    padding: "8px 10px"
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
  info-popover:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-small}"
    rounded: "{rounded.surface}"
    padding: "12px 16px"
  search-field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-small}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "6px 36px"
  select:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
    padding: "6px 14px"
  list-select:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "6px 14px"
  date-field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
    padding: "8px 14px"
  empty-state:
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-strong}"
  empty-state-description:
    textColor: "{colors.gris-texte}"
    typography: "{typography.body}"
  switch:
    backgroundColor: "#757D89"
    rounded: "{rounded.cercle}"
    width: "28px"
    height: "16px"
  switch-selected:
    backgroundColor: "{colors.nuit}"
    rounded: "{rounded.cercle}"
    width: "28px"
    height: "16px"
  text-link:
    typography: "{typography.body}"
selecteurs:
  button-primary: ['.gaia-action-button[data-variant="primary"]:not([data-size="lg"], .gaia-console *)']
  button-primary-console: ['.gaia-console .gaia-action-button[data-variant="primary"]:not([data-size="lg"], .auth-panel *)']
  button-primary-large: ['.gaia-action-button[data-variant="primary"][data-size="lg"]']
  button-secondary: ['.gaia-action-button[data-variant="secondary"]:not(.gaia-console *)', ".chat-new", ".workspace-admin-new"]
  button-secondary-console: ['.gaia-console .gaia-action-button[data-variant="secondary"]:not([data-size="lg"], .auth-panel *)']
  button-tertiary: ['.gaia-action-button[data-variant="ghost"]']
  button-destructive: ['.gaia-action-button[data-variant="destructive"]:not(.gaia-console *)']
  button-destructive-console: ['.gaia-console .gaia-action-button[data-variant="destructive"]:not([data-size="lg"], .auth-panel *)']
  button-send: [".chat-send"]
  button-icon: [".gaia-icon-button", ".chat-history-search > button", ".chat-history-menu", ".chat-copy", ".inventory-more"]
  field: ["input.gaia-input:not([readonly], .gaia-search-input)"]
  field-multiline: ["textarea.gaia-input"]
  field-readonly: [".locked-email .gaia-input"]
  field-copyable: [".gaia-copyable-input"]
  chat-input: [".chat-composer-box"]
  user-bubble: [".chat-user .chat-message-text"]
  source-chip: prevue
  source-number: prevue
  sidebar-item: [".chat-history-row:not([data-selected])", ".workspace-nav-link:not([aria-current])", '.gaia-sidebar-item:not([data-current="true"])']
  sidebar-item-selected: [".chat-history-row[data-selected]", ".workspace-nav-link[aria-current]", '.gaia-sidebar-item[data-current="true"]']
  confirmation-card: prevue
  dialog: [".gaia-modal"]
  login-card: [".auth-panel"]
  alert: [".chat-credit-notices .credit-notice-content"]
  alert-grave: [".notice[data-error]", ".chat-composer-status[data-error]", ".gaia-action-toast[data-error]"]
  tooltip: [".chat-tooltip", ".gaia-tooltip"]
  menu: [".gaia-dropdown", ".chat-history-popover", ".chat-model-popover", ".gaia-select-popover"]
  menu-item:
    - ".gaia-dropdown-item:not([data-hovered], [data-focus-visible], [data-destructive])"
    - '.chat-history-popover [role="menuitem"]:not([data-focused], [data-destructive])'
    - ".chat-model-popover .react-aria-ListBoxItem:not([data-selected], [data-hovered])"
    - ".gaia-select-popover .react-aria-ListBoxItem:not([data-selected], [data-hovered])"
  menu-item-selected:
    - ".gaia-dropdown-item:is([data-hovered], [data-focus-visible]):not([data-destructive])"
    - '.chat-history-popover [role="menuitem"][data-focused]:not([data-destructive])'
    - ".chat-model-popover .react-aria-ListBoxItem:is([data-selected], [data-hovered])"
    - ".gaia-select-popover .react-aria-ListBoxItem:is([data-selected], [data-hovered])"
  menu-item-destructive: [".gaia-dropdown-item[data-destructive]", '.chat-history-popover [role="menuitem"][data-destructive]']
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
  info-popover: [".gaia-info-popover"]
  search-field: [".gaia-search-input"]
  select: [".gaia-select-trigger:not(.inventory-state *)"]
  list-select: [".inventory-state .gaia-select-trigger"]
  date-field: [".gaia-date-input"]
  empty-state: [".gaia-empty-state-title"]
  empty-state-description: [".gaia-empty-state-description"]
  switch: [".gaia-switch:not([data-selected]) .gaia-switch-indicator"]
  switch-selected: [".gaia-switch[data-selected] .gaia-switch-indicator"]
  text-link: [".gaia-markdown a"]
exceptions:
  - fichier: "apps/web/app/(tenant)/google-login-button.tsx"
    valeurs: ["#4285F4", "#34A853", "#FBBC05", "#EA4335"]
    raison: "Couleurs de marque du logo Google, imposées par les règles d'usage du bouton de connexion Google."
  - selecteur: ".google-login-button"
    raison: "Bouton de connexion Google : son aspect est imposé par les règles d'usage de Google."
  - selecteur: ".chat-copy:hover, .chat-history-menu:hover, .chat-history-search > button:hover"
    raison: "Survol des boutons à pictogramme du chat : son fond pâle (#E5E8ED), sous 3:1 et qui ne suit pas la couleur de l'espace, est gardé par décision du responsable du design (#245)."
---

# Design System: Gaia

## Composants interactifs

Utiliser React Aria Components (RAC) pour les boutons, champs, cases, menus,
dialogues et tableaux interactifs. L’application et la console les importent
depuis `@gaia/ui`, qui fournit les contrôles Gaia et les primitives RAC de
composition. Garder le HTML natif pour la structure, les champs cachés et les liens de destination.
Les menus et dialogues ouverts dans un portail reprennent le thème de l’espace.

`ActionButton` sépare l’apparence (`primary`, `secondary`, `ghost`, `destructive`)
de la taille. Boutons : 40 px dans l’application, 36 px dans la console ; sur écran
tactile, zone de toucher de 44 px. Dans l’application, la hauteur minimale est de
32 px (`sm`), 40 px (`md`, par défaut ; 44 px sur écran tactile) ou 44 px (`lg`).
La console se signale à la racine de son document (`.gaia-console` sur `<html>`),
pour que ses dialogues et ses menus, ouverts dans un portail, en relèvent aussi :
ses écrans ne choisissent pas de taille, et tous ses boutons font 36 px, téléphone
et dialogues compris (fiches `-console`) ; la carte de connexion garde ses boutons
de 44 px. Sur écran tactile, chaque bouton de la console garde l’air de 36 px et
une zone de toucher invisible de 44 px l’entoure ; les boutons à pictogramme seul
(ⓘ, ⟳, « … », effacer une recherche, fermer une notification) gardent leur taille
et reçoivent la même zone. Un libellé de bouton n’est jamais coupé ni abrégé : il
revient à la ligne. La largeur suit le contenu, sauf demande explicite (`fullWidth`),
notamment à la connexion.
À l’appui, les boutons rétrécissent de 1,5 % ; avec mouvement réduit, leur taille reste stable.

Un bouton qui supprime ou qui coupe (`destructive`) est rouge pâle à texte rouge :
fond `rouge-bouton-fond`, texte `rouge-texte`, contour `rouge` (`#D4574E`), à la
hauteur des autres boutons (40 px dans l’application, 36 px dans la console).
Dans un menu, les entrées qui suppriment ou qui coupent sont en `rouge-texte`
(leur pictogramme en `rouge`), en dernier, après un trait quand d’autres entrées
les précèdent ; `GaiaDropdown` les y place. « … » en fin de libellé dit seulement
qu’une action est en cours (« Suppression… ») : une commande n’en porte jamais, même
si elle ouvre un dialogue.
En couleurs forcées, les boutons ⓘ, ⟳ et « … » ont un contour.
En couleurs forcées, un pictogramme prend la couleur du texte à côté ; la coche d’un
choix sélectionné prend la couleur de sélection du système (Highlight).
Un pictogramme placé devant un texte garde sa taille quand le texte passe à la ligne,
et son milieu s’aligne sur celui de la première ligne ; le bouton ⓘ qui suit un titre
s’aligne de même sur la première ligne du titre.

Dans `GaiaModal`, déclarer les actions du pied dans leur ordre de lecture :
elles sont toutes `sm` (dans la console, à la taille commune de ses boutons).
Une action associée à un formulaire le soumet avec sa validation native ; une action
de copie laisse le dialogue ouvert. Annuler, Échap et le clic extérieur ferment sans
soumettre, sauf pendant une mutation.
Sur grand écran, grouper ces actions à droite, à leur largeur naturelle. Si une
action passe seule sur une ligne, elle en occupe toute la largeur. Sous `40rem`,
les actions du pied utilisent un texte de 15 px et une hauteur minimale de 44 px
(36 px dans la console).

Pour un bouton à pictogramme seul, donner au `Button` RAC un nom accessible
et une cible carrée. Conserver les dimensions et les états de
survol, de focus et d’appui natifs, y compris à la souris et au clavier ; respecter
le mouvement réduit. Ne pas recréer de composant enveloppe. Le déclencheur de
menu à trois points reste un composant de menu.

Dans l’application et la console fournisseur, toute actualisation manuelle
utilise un bouton discret à pictogramme seul (`refaire`), sans libellé visible.
Pendant l’attente, `isPending` bloque les activations répétées et l’indicateur
CSS de Gaia remplace le pictogramme sans modifier les dimensions ni le nom accessible.
Dans l’administration (Utilisateurs, Crédits, Journal), utiliser « Actualiser »,
ou « Réessayer » après un échec en arrière-plan ; dans le dialogue des limites,
« Actualiser les limites » ; dans Espaces, « Actualiser le suivi », à côté de
l’heure du dernier relevé. Garder les données disponibles pendant l’actualisation
et afficher l’avis d’échec si la reprise échoue. Si le premier chargement échoue,
garder le bouton « Réessayer » avec son libellé visible.
Dans l’édition des limites, distinguer le réessai de lecture qui conserve le
brouillon de l’actualisation explicite qui le réinitialise : placer le réessai
dans son propre contexte d’échec, sans déplacer l’action explicite.

L’œil du champ de mot de passe conserve sa position et son état accessible.
Son bouton RAC reste transparent même au survol et à l’appui, sans supprimer
le focus ni le retour d’appui. Le bouton d’actualisation garde son fond de survol.

Un champ non modifiable avec un élément intégré à droite (action texte comme
« Modifier », bouton à pictogramme ou pictogramme seul) s’appuie sur
`ReadOnlyField` de `@gaia/ui`. Pour un lien ou jeton à copier, `CopyableField`
de `@gaia/ui` réutilise cette base en `obsidienne` sur `fond-neutre`, avec un
bouton à pictogramme seul (`copier`, de 32 px) à droite du champ et son
infobulle. Au clic, le presse-papiers reçoit la valeur d’origine, le pictogramme
passe à `coche` et le champ affiche « Copié » pendant deux secondes (ou rétablit
aussitôt la valeur si le champ reçoit le focus ou un appui). Si le presse-papiers
échoue, la valeur reste visible, est sélectionnée et un message de repli s’affiche
sous le champ via `FieldFeedback`.

Dans la console et dans l’administration, le contenu d’une page occupe toute la
largeur à côté de la barre latérale, sans plafond ; seuls les paragraphes, les
formulaires, les champs et les encadrés d’erreur gardent leur propre largeur.

Pour un tableau de consultation adoptant le modèle « Membres », utiliser
`GaiaTable` et `GaiaTableAction` de `@gaia/ui`. Seules les colonnes, les données
et les commandes sont propres à la page. Le repli suit la largeur disponible
du tableau : 36 rem par défaut, 46 rem dans l’inventaire « Espaces ».
Ce composant est une variante explicite de tableau : il conserve les en-têtes
Geist 600 de 13 px de « Membres » et la hauteur de ligne déterminée par le contenu,
les marges internes et les commandes, plutôt que la densité générique de 52 px.
Les lignes et les en-têtes partagent le même arrondi aux extrémités. Les lignes
de consultation ne changent pas de fond au survol ; seules leurs commandes
conservent leurs états interactifs.
Dans « Espaces », le tableau et les commandes occupent toute la largeur du
contenu ; les actions directes de ligne sont du texte souligné, sans
contour au repos, et les commandes secondaires restent dans le menu à droite.
Les cellules d’une ligne s’alignent en haut, leurs premières lignes à la même
hauteur ; un lien ou une action plus haut qu’une ligne de texte garde sa cible,
centrée sur cette première ligne. Une action de ligne, lien ou bouton
(`GaiaTableAction`), commence au bord de sa colonne et a la même taille : texte de
14 px 500, cible de 40 px (44 px sur écran tactile) ; en attente, l’indicateur
suit le texte.
Les flèches gauche et droite passent d’une commande à l’autre dans la cellule.
Sur les trois points, bas ouvre le menu sur le premier choix et haut sur le dernier.

Dans « Service IA », chaque service est une carte : fond `blanc`, filet
`gris-filet`, angles continus de 16 px (`element-de-menu` ; 10 px sans
`corner-shape`). Son nom et son adresse en `gris-texte` sont à gauche, « Ajouter
une connexion » à droite. Ses connexions d’inférence suivent, toujours ouvertes,
séparées par un filet : nom et espaces (« clé 1 · 2 espaces »), « Remplacer la
clé » et le menu « … », puis le tableau de leurs modèles (`GaiaTable`, repli à
46 rem), aux colonnes de même largeur d’une connexion à l’autre. Les modèles
découverts suivent dans le même tableau, sous une ligne de groupe en 13 px 600 ;
au-delà de 8, « Filtrer » se place au-dessus du tableau. « Découvrir les modèles »
est une action de tableau sous le tableau ; son échec s’écrit juste dessous, en
`rouge-texte`. « — » marque une information que le service ne communique pas,
expliquée une fois sous le titre de la page ; un lecteur d’écran entend « non
communiqué ». Un modèle disparu chez le service a une ligne d’alerte sous la
sienne : pictogramme `alerte` en `rouge`, texte de 13 px en `gris-texte`.
Une connexion ciblée par un lien a un filet vertical de 3 px en couleur principale
à sa gauche ; son nom passe en couleur principale.

Sur la fiche d’un espace, dans la console, une ligne discrète suit le fil
d’Ariane, 4 px plus bas (`ligne-de-liste`) : l’identifiant de l’espace, en Geist
14 px `gris-texte`. Tant que le lien d’invitation transmis est valide, elle
commence par « Invitation transmise » en `obsidienne` 500, après la coche de
16 px, puis un point médian. Pour un statut à faire, en cours ou en problème, un
bandeau se place entre cette ligne et les onglets, sur toute la largeur du contenu : le
libellé du statut en gras suivi d’un point, puis sa consigne ; son pictogramme
de 18 px s’aligne sur la première ligne du texte. À faire ou en cours, c’est un encadré
d’information (`alert-info`), pictogramme `info` en `gris-texte` ; en problème,
l’encadré d’erreur (`alert-grave`), cadre et pictogramme `alerte` rouges.
Libellés, consignes et familles de statuts sont ceux de la liste « Espaces ».
« Invitation transmise » et « Renouvellement refusé » n’ont pas de bandeau, et
l’onglet « Accès » ne répète pas une consigne déjà affichée dans le bandeau. Ce
statut est un état réel : il reste en clair, pas derrière `GaiaInfoButton`.

Éviter les sauts de mise en page : réserver l’espace d’un élément qui apparaît ou
animer tout changement de hauteur à l’ouverture comme à la fermeture, y compris
pour un accordéon ou un message de validation. Avec `prefers-reduced-motion: reduce`,
un changement de hauteur normalement animé peut être immédiat.

**Onglets à contenu asynchrone.** Garder le cadre et la navigation en place.
Sélectionner l’onglet immédiatement ; au premier chargement, afficher son titre et
un squelette CSS Gaia qui reprend la forme du contenu, plutôt qu’un texte seul.
Le soulignement glisse, le squelette pulse doucement et le contenu apparaît en fondu
de 150 ms. En mouvement réduit, les trois changements sont statiques.
Au retour, actualiser en arrière-plan sans masquer les données ni écraser un
brouillon. Ne jamais conserver à l’écran des données dont l’accès a été retiré.
Dans Crédits sans cycle actif, garder l’en-tête inchangé pendant cette actualisation ;
n’y proposer le pictogramme de reprise (nom accessible « Réessayer ») qu’en cas d’échec.

L’administration utilise une barre de liens. Dans Espaces, une recherche et un
sélecteur d’état filtrent immédiatement les lignes disponibles ; réserver le
squelette du tableau à l’attente de données, pas au changement de filtre.
Au survol d’un onglet inactif, le texte prend progressivement une teinte
intermédiaire et un second soulignement plus discret glisse vers cet onglet,
sans déplacer l’indicateur de sélection. Entre deux onglets inactifs, il glisse
directement de l’un à l’autre. En mouvement réduit, il apparaît sans glisser.

Pendant une action, réserver la place du libellé et de l’indicateur. La commande
en attente reste la cible du pointeur et garde le focus ; un second appui ne
relance pas la demande. Dans tout formulaire, y compris dans un dialogue, afficher
l’erreur directement sous le champ concerné et l’associer à ce champ. Réutiliser
la place de l’aide ; sans aide, réserver une seule ligne de texte, jamais plusieurs
lignes vides pour anticiper le message le plus long. Si l’erreur affichée dépasse
une ligne, la laisser revenir à la ligne sans la tronquer. Elle reste visible
jusqu’à ce que la valeur soit valide. Une erreur non liée à un champ peut utiliser
une notification flottante (toast), sans y répéter une erreur de champ.
Pour un résultat de page, utiliser `ActionToast` : Gaia y isole la file et les
notifications RAC. La notification apparaît en haut au centre sans déplacer le
focus. Une confirmation disparaît après un délai suspendu au focus clavier ;
une erreur reste jusqu’à sa fermeture ou au prochain essai.
F6 mène à la notification visible ; sa fermeture rend le focus à la commande
qu’on a quittée. Le lien et la fermeture offrent une cible d’au moins 32 px
(44 px pour la fermeture sur l’écran de connexion).

Sous un `TextField` RAC, utiliser `FieldFeedback` de `@gaia/ui`. Par exemple :
`<FieldFeedback messages={[message]} error={invalid ? message : undefined} />`,
avec `isInvalid={invalid}` sur le champ. Seule l’erreur active est annoncée et
affichée en `rouge-texte` (`#B9453B`), à la place de l’aide facultative (`description`).
Le libellé invalide peut avoir cette même couleur. Le texte suffit, sans pictogramme.
L’astérisque d’un champ obligatoire prend la couleur du libellé, pas celle d’une
erreur tant que le champ n’est pas invalide.
Le rouge canonique (`#D4574E`) n’est jamais un texte : il dessine le contour du
bouton qui supprime ou qui coupe, et le pictogramme d’une entrée de menu dangereuse,
d’un statut en problème de la liste « Espaces » ou d’un modèle disparu dans
« Service IA ».
`rouge-texte` est le seul rouge de texte : erreur sous un champ, bouton et entrée
de menu qui suppriment ou qui coupent, et, dans la console, problème à corriger,
comme le nom d’une route IA dont le modèle a disparu. Une erreur écrite en rouge
garde `rouge-texte` pour son cadre et son pictogramme : encadré d’erreur, champ
invalide, notification d’erreur, problème à corriger de la console.
La première étape de connexion rapproche « Continuer » du champ e-mail pour
compenser l’espace réservé au message de validation.

Dans la navigation, distinguer page courante et focus sans souligner au survol.
Dans le texte, garder le lien souligné. Pour agir sans naviguer avec le même aspect,
utiliser `ActionButton variant="ghost"` : il reste un bouton, souligné et sans fond dans tous ses états.

Dans la console fournisseur, réduire le texte visible au strict minimum : un
paragraphe explicatif ou un texte d’information au-dessus d’un écran, d’un
formulaire ou d’une section passe derrière `GaiaInfoButton` de `@gaia/ui`
(bouton à pictogramme `info` qui ouvre le texte en infobulle flottante au survol,
au focus clavier ou au clic/appui). Y garder en clair les états réels, les états
vides, les messages de validation et les aides courtes de champ. Dans
l’application, décider au cas par cas : ses phrases d’explication restent en clair.

<!-- impeccable:design-map -->
Name: Gaia — application
Colors: primary: nuit #263E6C; secondary: rouge #D4574E; neutral: obsidienne #0F1115; primary: nuit-doux #E5E8ED; secondary: rouge-fond #FDF5F4; neutral: blanc #FFFFFF; neutral: gris-texte #5B6270 (+11 more in the sidecar)
Fonts: Outfit (display, headline, title, subtitle, figure); Geist (body, body-small, label, table-header)
Spacing: ligne-de-liste 4px, entre-controles 8px, dans-un-encadre 12px, entre-echanges 18px, marge-de-page 24px, dans-un-dialogue 24px, dans-la-carte-de-connexion 32px
Radius: controle 999px, cercle 999px, saisie 34px, surface 26px, encadre 19px, element-de-menu 16px, bulle 28px, case 4px
North Star: "La page de travail"
Elevation:
- Flottant: 0 14px 34px rgba(15,17,21,.11), 0 2px 6px rgba(15,17,21,.05)
- Posé au premier plan: 0 18px 44px rgba(15,17,21,.10), 0 2px 6px rgba(15,17,21,.04)
- Ligne choisie: 0 1px 2px rgba(15,17,21,.07), 0 0 0 1px rgba(15,17,21,.04)
Don't:
- Don't écrire du texte en rouge, sauf pour les champs invalides, les boutons et les entrées de menu qui suppriment ou qui coupent, et les problèmes à corriger dans la console ; ce rouge est toujours `rouge-texte` (`#B9453B`).
- Don't couper ni abréger un libellé de bouton ou d’entrée de menu : il revient à la ligne. Pas de « … » en fin de commande ; « … » dit seulement qu’une action est en cours.
- Don't ajouter une couleur de succès ou d'avertissement.
- Don't mettre le logo ou un avatar devant les réponses de Gaia.
- Don't poser une ombre sur ce qui ne flotte pas.
- Don't reprendre les effets du site web : titres brouillés, boutons aimantés, flous.
- Don't montrer un mode sombre : il n'est pas dessiné, et la marque n'en a pas encore.
- Don't utiliser de code suisse (croix, rouge « suisse », Alpes).
- Don't écrire en dur le nom « Gaia » de l'espace, le logo ou la couleur des actions dans un
- Don't proposer un réglage d'arrondi par client.
- Don't appliquer l'angle continu à un cercle qui n'est pas un bouton (initiales,
- Don't cacher l'action principale d'une ligne derrière trois points.
- Don't étendre la couleur principale à d’autres surfaces que le haut du dégradé et
- Don't remplir le fond d’un bouton intégré à un champ, quel que soit son état ; pour l’œil du mot de passe, utiliser l’option explicite de fond transparent.
- Don't agrandir un pictogramme de bouton au survol.
- Don't afficher dans la console un paragraphe explicatif ou texte d’info en clair au-dessus d’un écran ou d’une section : le placer derrière GaiaInfoButton (@gaia/ui) en overlay ; dans l’application, décider au cas par cas.
Do:
- Do réserver nuit aux actions : bouton principal, lien, onglet choisi, interrupteur, numéro
- (+10 more)
Map: PRODUCT.md
Map: .impeccable/design.json
Map: apps/web
Map: apps/provider
Map: packages/ui/src/styles.css
Map: packages/ui/public/icons.svg
Map: packages/ui/src/index.ts
Map: packages/ui/public/
Full: .impeccable/design-full.md (read a section when you need its detail)
