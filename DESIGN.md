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
  survol-principal: "#475B82"
  survol-secondaire: "#DDE4EC"
  survol-barre: "#D0D8E1"
  rouge: "#D4574E"
  rouge-texte: "#B9453B"
  rouge-fond: "#FDF5F4"
  rouge-bouton-fond: "#FAEBEA"
  barre-haut: "#EEF2F6"
  barre-bas: "#F7F9FB"
  barre-filet: "#EBEEF2"
  connexion-haut: "#E6EBF1"
  connexion-milieu: "#F3F5F8"
# Nuances de marque : dans un espace, ces couleurs gardent leur clarté et prennent la teinte de la couleur primaire.
# Seul gris-champ, le bord des champs, est assombri au besoin pour garder 3:1 sur le blanc.
nuances: [nuit-doux, bulle-utilisateur, gris-champ, barre-haut, barre-bas, survol-secondaire, survol-barre]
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
  body-tactile:
    fontFamily: "Geist, system-ui, sans-serif"
    fontSize: "1rem"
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
    fontWeight: 600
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
# Chaque durée et chaque courbe du code porte un de ces noms (pnpm check:design le vérifie). entree et sortie : le
# ressort d’Apple sans rebond (réponse 0,35 s à l’entrée, 0,2 s à la sortie), écrit en cubic-bezier. reflexion : le saut
# du petit arc de l’indicateur de travail ; son élan et son rebond sont dessinés image par image dans l’animation, d’où linear.
# changement : une couleur qui change au survol, l’interrupteur, le soulignement des onglets, et tout fondu de sortie en
# mouvement réduit. section : la hauteur d’un accordéon, et tout fondu d’entrée en mouvement réduit. anneau : la rotation
# de l’anneau de chargement. curseur : le clignotement du curseur du chat pendant que Gaia écrit. Les autres sont
# décrits dans le texte, plus bas.
motion:
  changement:
    duration: 150ms
    delay: 0ms
    timingFunction: ease
  apparition:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  appui:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  section:
    duration: 200ms
    delay: 0ms
    timingFunction: ease
  entree:
    duration: 500ms
    delay: 0ms
    timingFunction: "cubic-bezier(0.29, 0.52, 0.06, 1)"
  sortie:
    duration: 300ms
    delay: 0ms
    timingFunction: "cubic-bezier(0.29, 0.52, 0.06, 1)"
  anneau:
    duration: 700ms
    delay: 0ms
    timingFunction: linear
  pulsation:
    duration: 1500ms
    delay: 0ms
    timingFunction: ease-in-out
  reflexion:
    duration: 1200ms
    delay: 0ms
    timingFunction: linear
  curseur:
    duration: 1000ms
    delay: 0ms
    timingFunction: steps(1)
# borderColor et borderWidth : le vérificateur @google/design.md (0.5.0) ne connaît pas ces deux propriétés et les signale. Ces avertissements sont connus : les ignorer. Le robot du design, lui, les compare à l’écran.
components:
  button-primary:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
  button-primary-telephone:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "40px"
  # Survolée à la souris, une fiche <nom>-survol remplace <nom> sur le contrôle sous le pointeur et prend ses
  # sélecteurs (le robot survole à 1366 px) ; ce qu’elle ne donne pas n’est pas fixé au survol.
  button-primary-survol:
    backgroundColor: "{colors.survol-principal}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
  button-primary-large:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
  button-primary-large-survol:
    backgroundColor: "{colors.survol-principal}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
  button-secondary:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  button-secondary-telephone:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "40px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  button-secondary-survol:
    backgroundColor: "{colors.survol-secondaire}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  button-tertiary:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
  button-destructive:
    backgroundColor: "{colors.rouge-bouton-fond}"
    textColor: "{colors.rouge-texte}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
    borderColor: "{colors.rouge}"
    borderWidth: "1px"
  button-destructive-telephone:
    backgroundColor: "{colors.rouge-bouton-fond}"
    textColor: "{colors.rouge-texte}"
    rounded: "{rounded.controle}"
    minHeight: "40px"
    borderColor: "{colors.rouge}"
    borderWidth: "1px"
  # Plus clair qu’au repos : sur un fond plus foncé, son texte passerait sous 4,5:1.
  button-destructive-survol:
    backgroundColor: "{colors.rouge-fond}"
    textColor: "{colors.rouge-texte}"
    rounded: "{rounded.controle}"
    minHeight: "36px"
    borderColor: "{colors.rouge}"
    borderWidth: "1px"
  button-send:
    backgroundColor: "{colors.nuit}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    size: "36px"
  # Survolé, il prend le survol de la couleur primaire, comme le bouton principal.
  button-send-survol:
    backgroundColor: "{colors.survol-principal}"
    textColor: "{colors.blanc}"
    rounded: "{rounded.controle}"
    size: "36px"
  # « Revenir en bas », au-dessus de la zone de saisie du chat : rond, blanc, en relief (ombre flottante).
  button-to-end:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    size: "36px"
    borderColor: "{colors.gris-contour}"
    borderWidth: "1px"
  # Survolé, il prend le fond du bouton secondaire survolé.
  button-to-end-survol:
    backgroundColor: "{colors.survol-secondaire}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    size: "36px"
    borderColor: "{colors.gris-contour}"
    borderWidth: "1px"
  button-icon:
    textColor: "{colors.gris-texte}"
    rounded: "{rounded.controle}"
    size: "32px"
  # Survolé, son pictogramme fonce ou garde sa couleur, selon le bouton : la fiche ne fixe pas sa couleur, seul son contraste est vérifié.
  button-icon-survol:
    rounded: "{rounded.controle}"
    size: "32px"
  button-refresh:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    size: "32px"
  # Bouton caché, seulement pour les lecteurs d’écran.
  button-close-hidden:
    size: "1px"
  field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    height: "44px"
    padding: "0 16px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  field-survol:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    height: "44px"
    padding: "0 16px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  # Mot de passe : 48 px à droite, la place de l’œil.
  field-password:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    height: "44px"
    padding: "0 48px 0 16px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  field-password-survol:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    height: "44px"
    padding: "0 48px 0 16px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  field-multiline:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    padding: "10px 14px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  field-multiline-survol:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    padding: "10px 14px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  field-invalid:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    borderColor: "{colors.rouge-texte}"
    borderWidth: "1px"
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
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  # L’adresse rappelée à la connexion, à côté de « Modifier » : le bord est celui de la boîte qui les entoure.
  login-email:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.gris-texte}"
    typography: "{typography.body}"
  chat-input:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.saisie}"
    padding: "14px 10px 8px 12px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  chat-input-focus:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.saisie}"
    padding: "14px 10px 8px 12px"
    borderColor: "{colors.nuit}"
    borderWidth: "1px"
  # La zone de texte, dans la zone de saisie du chat.
  chat-input-text:
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    minHeight: "32px"
    padding: "0 4px"
  # Menu « Modèle », dans la zone de saisie du chat.
  model-trigger:
    textColor: "{colors.gris-texte}"
    typography: "{typography.body-small}"
    rounded: "{rounded.controle}"
    minHeight: "32px"
    padding: "4px 8px"
  # Suggestions sous la zone de saisie d’une nouvelle conversation.
  suggestion:
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-small}"
    rounded: "{rounded.controle}"
    minHeight: "34px"
    padding: "5px 13px"
    borderColor: "{colors.gris-contour}"
    borderWidth: "1px"
  # Bulle d’un message de la personne, dans le chat. Ses quatre coins dans l’ordre de CSS : en haut à gauche, en
  # haut à droite, en bas à droite (6 px), en bas à gauche.
  user-bubble:
    backgroundColor: "{colors.bulle-utilisateur}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.bulle} {rounded.bulle} {rounded.bulle-coin} {rounded.bulle}"
    padding: "10px 16px"
  # Squelette d’une conversation qui s’ouvre : une bulle à droite, puis cinq lignes de 46, 96, 88, 93 et 62 % de large.
  conversation-skeleton-bubble:
    backgroundColor: "{colors.gris-filet}"
    rounded: "{rounded.bulle} {rounded.bulle} {rounded.bulle-coin} {rounded.bulle}"
    height: "64px"
  conversation-skeleton-line:
    backgroundColor: "{colors.gris-filet}"
    height: "14px"
  # Squelette de l’historique qui charge : trois lignes de 72, 54 et 83 % de large.
  history-skeleton-line:
    backgroundColor: "{colors.gris-filet}"
    height: "14px"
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
  brand-name:
    textColor: "{colors.obsidienne}"
    typography: "{typography.headline}"
  # Un titre long revient à la ligne : la ligne grandit.
  sidebar-item:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "34px"
    padding: "0 14px"
  sidebar-item-telephone:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
    padding: "0 14px"
  sidebar-item-selected:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "34px"
    borderColor: "{colors.gris-contour}"
    borderWidth: "1px"
  sidebar-item-selected-telephone:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
    borderColor: "{colors.gris-contour}"
    borderWidth: "1px"
  # Titre d’une conversation, dans sa ligne de l’historique.
  history-title:
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
  history-title-selected:
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-strong}"
  # « Supprimer toutes les conversations », sous l’historique.
  history-delete-all:
    textColor: "{colors.gris-texte}"
    typography: "{typography.body-small}"
    rounded: "{rounded.controle}"
    padding: "6px 14px"
  # Bouton à pictogramme seul (`barre`) qui ouvre le tiroir de navigation au téléphone : « Navigation » dans l’application, « Menu » dans la console.
  navigation-toggle:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    size: "44px"
  # Tiroir de navigation, au téléphone : l’écran moins 64 px, au plus 360 px. Fond : celui de la barre, de `barre-haut` à `barre-bas`.
  navigation-drawer:
    borderColor: "{colors.barre-filet}"
    borderWidth: "0 1px 0 0"
  # Bout de page resté visible à droite du tiroir, sous le voile des dialogues : un appui referme le tiroir. Ni contour ni marge.
  navigation-drawer-page:
    padding: "0"
  # Champ de renommage dans une ligne de l’historique.
  sidebar-item-field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "34px"
    # Plus le bord de 1 px : le texte reste où était le titre.
    padding: "5px 13px"
  # Le même, pendant l’enregistrement.
  sidebar-item-field-pending:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.gris-texte}"
    rounded: "{rounded.controle}"
    minHeight: "34px"
    padding: "5px 13px"
  # Bande de la barre latérale repliée. Fond : celui de la barre, de `barre-haut` à `barre-bas`.
  sidebar-rail:
    width: "64px"
    borderColor: "{colors.barre-filet}"
    borderWidth: "0 1px 0 0"
  sidebar-rail-item:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    size: "40px"
  sidebar-rail-item-selected:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    size: "40px"
    borderColor: "{colors.gris-contour}"
    borderWidth: "1px"
  # « + » de la bande, comme « Nouvelle conversation ».
  sidebar-rail-new:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    size: "40px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  # Survolé, il prend le fond du bouton secondaire survolé, comme « Nouvelle conversation ».
  sidebar-rail-new-survol:
    backgroundColor: "{colors.survol-secondaire}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    size: "40px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  # Champ de renommage du titre, dans l’en-tête de la conversation.
  title-field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.title}"
    rounded: "{rounded.controle}"
    height: "40px"
    padding: "0 13px"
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
    borderColor: "{colors.gris-filet}"
    borderWidth: "1px"
  dialog-telephone:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    width: "358px"
    padding: "20px"
    borderColor: "{colors.gris-filet}"
    borderWidth: "1px"
  login-card:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    width: "420px"
    padding: "32px 32px 28px"
    borderColor: "{colors.gris-filet}"
    borderWidth: "1px"
  login-card-telephone:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.surface}"
    width: "351px"
    padding: "20px"
    borderColor: "{colors.gris-filet}"
    borderWidth: "1px"
  alert:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "12px"
    borderColor: "{colors.rouge}"
    borderWidth: "1px"
  alert-grave:
    backgroundColor: "{colors.rouge-fond}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 14px"
    borderColor: "{colors.rouge-texte}"
    borderWidth: "1px"
  # Notification d’erreur : l’encadré d’erreur, avec à droite la place de la croix qui la ferme.
  action-error:
    backgroundColor: "{colors.rouge-fond}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 28px 10px 14px"
    borderColor: "{colors.rouge-texte}"
    borderWidth: "1px"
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
    borderColor: "{colors.gris-filet}"
    borderWidth: "1px"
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
  # Entrée du menu du compte : une ligne de menu de 32 px avec son pictogramme, 44 px sur téléphone.
  account-menu-item:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.element-de-menu}"
    minHeight: "32px"
    padding: "6px 10px"
  account-menu-item-telephone:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.element-de-menu}"
    minHeight: "44px"
    padding: "6px 10px"
  tab:
    textColor: "{colors.gris-texte}"
    typography: "{typography.label}"
    padding: "0 10px 11px"
  # Survolé, son texte prend une teinte intermédiaire (voir plus bas) : la fiche ne fixe pas sa couleur, seul son contraste est vérifié.
  tab-survol:
    typography: "{typography.label}"
    padding: "0 10px 11px"
  tab-selected:
    textColor: "{colors.obsidienne}"
    typography: "{typography.label}"
    padding: "0 10px 11px"
  avatar:
    backgroundColor: "{colors.bulle-utilisateur}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.cercle}"
    size: "28px"
  # Une conversation trouvée, dans la page Recherche.
  search-result:
    textColor: "{colors.obsidienne}"
    minHeight: "48px"
    padding: "14px 10px"
    borderColor: "{colors.gris-filet}"
    borderWidth: "0 0 1px"
  search-highlight:
    backgroundColor: "{colors.nuit-doux}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.case}"
    padding: "0"
  alert-info:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 14px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  # Note : une information de second plan, sur fond neutre (console).
  alert-note:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 14px"
    borderColor: "{colors.gris-filet}"
    borderWidth: "1px"
  # Lien d’une notification (« Voir le journal ») : au texte de la notification, 32 px de haut.
  action-link:
    minHeight: "32px"
  composer-status:
    textColor: "{colors.obsidienne}"
    padding: "0 14px"
  work-indicator:
    textColor: "{colors.nuit}"
    size: "20px"
  table-row:
    textColor: "{colors.obsidienne}"
  settings-row:
    textColor: "{colors.obsidienne}"
    padding: "16px 0"
  # À droite, la place de la croix qui ferme la notification.
  action-confirmation:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.encadre}"
    padding: "10px 28px 10px 14px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  list-search-field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.gris-texte}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "0 12px"
    borderColor: "{colors.gris-contour}"
    borderWidth: "1px"
  list-search-field-active:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.gris-texte}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "0 12px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  account-button:
    textColor: "{colors.obsidienne}"
    rounded: "{rounded.controle}"
    minHeight: "48px"
    padding: "6px 8px 6px 10px"
  info-popover:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-small}"
    rounded: "{rounded.surface}"
    padding: "12px 16px"
    borderColor: "{colors.gris-filet}"
    borderWidth: "1px"
  search-field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-small}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "6px 36px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  select:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
    padding: "6px 14px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  select-survol:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
    padding: "6px 14px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  list-select:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "6px 14px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  list-select-survol:
    backgroundColor: "{colors.fond-neutre}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    height: "36px"
    padding: "6px 14px"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  date-field:
    backgroundColor: "{colors.blanc}"
    textColor: "{colors.obsidienne}"
    typography: "{typography.body}"
    rounded: "{rounded.controle}"
    minHeight: "44px"
    padding: "8px 14px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  empty-state:
    textColor: "{colors.obsidienne}"
    typography: "{typography.body-strong}"
  empty-state-description:
    textColor: "{colors.gris-texte}"
    typography: "{typography.body}"
  checkbox:
    rounded: "{rounded.case}"
    size: "18px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  checkbox-selected:
    backgroundColor: "{colors.nuit}"
    rounded: "{rounded.case}"
    size: "18px"
    borderColor: "{colors.nuit}"
    borderWidth: "1px"
  checkbox-invalid:
    rounded: "{rounded.case}"
    size: "18px"
    borderColor: "{colors.rouge-texte}"
    borderWidth: "1px"
  switch:
    backgroundColor: "{colors.gris-champ}"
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
  code-block:
    textColor: "{colors.obsidienne}"
    typography: "{typography.code}"
  # Zone du logo (console, page Apparence et Nouvel espace) : toute la zone est un seul bouton, contour pointillé.
  logo-drop:
    textColor: "{colors.gris-texte}"
    rounded: "{rounded.surface}"
    padding: "12px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  # Survolée, ou un fichier glissé au-dessus (contour plein).
  logo-drop-active:
    backgroundColor: "{colors.fond-neutre}"
    rounded: "{rounded.surface}"
    borderColor: "{colors.gris-texte}"
    borderWidth: "1px"
  logo-drop-invalid:
    rounded: "{rounded.surface}"
    borderColor: "{colors.rouge-texte}"
    borderWidth: "1px"
  # Pastille du champ « Couleur des actions » (console, page Apparence et Nouvel espace) : la couleur écrite,
  # à la hauteur d’un champ ; elle ouvre le sélecteur de couleur de l’appareil.
  color-swatch:
    rounded: "{rounded.controle}"
    size: "44px"
    borderColor: "{colors.gris-champ}"
    borderWidth: "1px"
  # Fenêtre de l’aperçu de l’apparence : un écran de l’espace, dessiné à sa taille puis réduit.
  branding-preview:
    backgroundColor: "{colors.blanc}"
    rounded: "{rounded.surface}"
    borderColor: "{colors.gris-filet}"
    borderWidth: "1px"
  # Citation d’une réponse du chat : son texte est en italique.
  quote:
    textColor: "{colors.gris-texte}"
    borderColor: "{colors.gris-champ}"
    borderWidth: "0 0 0 1px"
    typography: "{typography.body}"
selecteurs:
  button-primary: ['.gaia-action-button[data-variant="primary"]:not([data-size="lg"])']
  button-primary-large: ['.gaia-action-button[data-variant="primary"][data-size="lg"]']
  button-secondary: ['.gaia-action-button[data-variant="secondary"]', ".chat-new", ".workspace-admin-new"]
  button-tertiary: ['.gaia-action-button[data-variant="ghost"]']
  button-destructive: ['.gaia-action-button[data-variant="destructive"]']
  button-send: [".chat-send"]
  button-to-end: [".chat-to-end"]
  button-icon: [".gaia-icon-button:not(.gaia-refresh)", ".chat-history-search > button", ".chat-history-menu", ".chat-copy", ".inventory-more"]
  button-refresh: [".gaia-refresh"]
  button-close-hidden: [".gaia-hidden-close"]
  field: ['input.gaia-input:not(.gaia-readonly-control > *, .password-entry > *, .gaia-search-input, [aria-invalid="true"])']
  field-password: ['.password-entry > input.gaia-input:not([aria-invalid="true"])']
  field-multiline: ['textarea.gaia-input:not([aria-invalid="true"])']
  field-invalid: ['input.gaia-input[aria-invalid="true"]:not(.gaia-readonly-control > *, .gaia-search-input)', 'textarea.gaia-input[aria-invalid="true"]']
  field-readonly: [".locked-email .gaia-input"]
  field-copyable: [".gaia-copyable-input"]
  login-email: ['.gaia-readonly-control[data-layout="inline"] > .gaia-input']
  chat-input: [".chat-composer-box:not(:focus-within)"]
  chat-input-focus: [".chat-composer-box:focus-within"]
  chat-input-text: [".chat-field textarea"]
  model-trigger: [".chat-model-trigger"]
  suggestion: [".chat-ideas button"]
  user-bubble: [".chat-user .chat-message-text"]
  conversation-skeleton-bubble: [".chat-skeleton .chat-skeleton-bubble"]
  conversation-skeleton-line: [".chat-skeleton .gaia-skeleton:not(.chat-skeleton-bubble)"]
  history-skeleton-line: [".chat-history-skeleton .gaia-skeleton"]
  source-chip: prevue
  source-number: prevue
  brand-name: [".gaia-brand-name"]
  sidebar-item: [".chat-history-row:not([data-selected], [data-editing])", ".workspace-nav-link:not([aria-current], .workspace-destinations > *)", '.gaia-sidebar-item:not([data-current="true"])']
  sidebar-item-selected: [".chat-history-row[data-selected]:not([data-editing])", '.gaia-sidebar-item[data-current="true"]']
  history-title: [".chat-history-row > button:first-child:not([aria-current])"]
  history-title-selected: [".chat-history-row > button:first-child[aria-current]"]
  history-delete-all: [".chat-delete-all"]
  navigation-toggle: [".gaia-drawer-toggle"]
  navigation-drawer: [".gaia-drawer"]
  navigation-drawer-page: [".gaia-drawer-page"]
  sidebar-item-field: [".gaia-title-field[data-multiline] .gaia-title-field-input:not([readonly])"]
  sidebar-item-field-pending: [".gaia-title-field[data-multiline] .gaia-title-field-input[readonly]"]
  sidebar-rail: [".gaia-sidebar-rail"]
  sidebar-rail-item: [".gaia-sidebar-rail-item:not([aria-current], .gaia-sidebar-rail-new)"]
  sidebar-rail-item-selected: [".gaia-sidebar-rail-item[aria-current]"]
  sidebar-rail-new: [".gaia-sidebar-rail-new"]
  title-field: [".gaia-title-field:not([data-multiline]) .gaia-title-field-input:not([readonly])"]
  confirmation-card: prevue
  dialog: [".gaia-modal"]
  login-card: [".auth-panel"]
  alert: [".chat-credit-notices .credit-notice-content"]
  alert-grave: [".notice[data-error]", ".chat-composer-status[data-error]"]
  action-error: [".gaia-action-toast[data-error]"]
  tooltip: [".chat-tooltip", ".gaia-tooltip"]
  menu: [".gaia-dropdown", ".chat-history-popover", ".chat-model-popover", ".gaia-select-popover"]
  menu-item:
    - ".gaia-dropdown-item:not([data-hovered], [data-focus-visible], [data-destructive], .gaia-account-menu-item)"
    - '.chat-history-popover [role="menuitem"]:not([data-focused], [data-destructive])'
    - ".chat-model-popover .react-aria-ListBoxItem:not([data-selected], [data-hovered])"
    - ".gaia-select-popover .react-aria-ListBoxItem:not([data-selected], [data-hovered])"
  menu-item-selected:
    - ".gaia-dropdown-item:is([data-hovered], [data-focus-visible]):not([data-destructive])"
    - '.chat-history-popover [role="menuitem"][data-focused]:not([data-destructive])'
    - ".chat-model-popover .react-aria-ListBoxItem:is([data-selected], [data-hovered])"
    - ".gaia-select-popover .react-aria-ListBoxItem:is([data-selected], [data-hovered])"
  menu-item-destructive: [".gaia-dropdown-item[data-destructive]", '.chat-history-popover [role="menuitem"][data-destructive]']
  account-menu-item: [".gaia-account-menu-item:not([data-hovered], [data-focus-visible])"]
  tab: ['.gaia-tab-navigation > a:not([aria-current="page"])']
  tab-selected: ['.gaia-tab-navigation > a[aria-current="page"]']
  avatar: [".gaia-sidebar-avatar"]
  search-result: [".chat-result"]
  search-highlight: [".chat-result mark"]
  alert-info: [".notice:not([data-error], [data-note])"]
  alert-note: [".notice[data-note]"]
  composer-status: [".chat-composer-status:not([data-error])"]
  work-indicator: [".gaia-work-indicator"]
  table-row: [".gaia-table tbody tr"]
  settings-row: [".gaia-settings-row"]
  action-confirmation: [".gaia-action-toast:not([data-error])"]
  list-search-field: [".chat-history-search:not([data-active], :focus-within)", ".workspace-destinations > .workspace-nav-link"]
  list-search-field-active: [".chat-history-search:is([data-active], :focus-within)"]
  account-button: [".gaia-account-line"]
  info-popover: [".gaia-info-popover"]
  search-field: [".gaia-search-input"]
  select: [".gaia-select-trigger:not(.inventory-state *)"]
  list-select: [".inventory-state .gaia-select-trigger"]
  date-field: [".gaia-date-input"]
  empty-state: [".gaia-empty-state-title"]
  empty-state-description: [".gaia-empty-state-description"]
  checkbox: [".gaia-checkbox:not([data-selected], [data-invalid]) .gaia-checkbox-indicator"]
  checkbox-selected: [".gaia-checkbox[data-selected]:not([data-invalid]) .gaia-checkbox-indicator"]
  checkbox-invalid: [".gaia-checkbox[data-invalid] .gaia-checkbox-indicator"]
  switch: [".gaia-switch:not([data-selected]) .gaia-switch-indicator"]
  switch-selected: [".gaia-switch[data-selected] .gaia-switch-indicator"]
  text-link: [".gaia-markdown a", ".auth-panel > a"]
  action-link: [".gaia-action-toast a"]
  code-block: [".gaia-markdown-pre code"]
  quote: [".gaia-markdown blockquote"]
  logo-drop: ['.gaia-logo-drop:not([data-hovered], [data-drop-target], [data-invalid])']
  logo-drop-active: ['.gaia-logo-drop:is([data-hovered], [data-drop-target]):not([data-invalid])']
  logo-drop-invalid: [".gaia-logo-drop[data-invalid]"]
  color-swatch: [".gaia-color-swatch"]
  branding-preview: [".gaia-preview-window"]
exceptions:
  - fichier: "apps/web/app/(tenant)/google-login-button.tsx"
    valeurs: ["#4285F4", "#34A853", "#FBBC05", "#EA4335"]
    raison: "Couleurs de marque du logo Google, imposées par les règles d'usage du bouton de connexion Google."
  - selecteur: ".google-login-button"
    raison: "Bouton de connexion Google : son aspect est imposé par les règles d'usage de Google."
  - selecteur: '.gaia-sidebar-item[data-current="true"], [data-sidebar-current], .gaia-sidebar-rail-item[aria-current]'
    regle: "contraste-selection"
    raison: "Ligne ou page en cours d'une barre latérale et de sa bande : pastille blanche en relief (contour gris-contour, sous 3:1), gardée par décision du responsable du design (#250, #326)."
  - selecteur: ".chat-history-row > button:first-child"
    regle: "distinction-desactive"
    raison: "Conversations de l'historique, bloquées le court instant où un message part : elles gardent leur aspect, par décision du responsable du design (#317)."
  - selecteur: ".gaia-account-identity > span"
    regle: "texte-coupe"
    raison: "Adresse de la ligne du compte : sur une ligne, finie par « … » quand elle dépasse ; l'adresse entière est en tête du menu du compte (#345)."
  - selecteur: ".gaia-drawer-page"
    regle: "contraste-controle"
    raison: "Bout de page à droite du tiroir de navigation : il se reconnaît au voile des dialogues qui le couvre (obsidienne à 32 %, sous 3:1), sans contour (#348)."
  - selecteur: ".chat-message-remade"
    regle: "contraste-texte"
    raison: "Messages qui suivent le message en cours de modification : estompés à 50 % le temps de la modification, puisque l'envoi refait la suite (de 3,5:1 pour le texte courant à 2,0:1 pour un lien ou un texte déjà gris). Ils restent sélectionnables, et « Annuler la modification » les rend aussitôt. Décision du responsable du design (#361)."
  - selecteur: ".chat-to-end"
    regle: "contraste-controle"
    raison: "« Revenir en bas » : bouton blanc en relief au-dessus de la conversation (contour gris-contour, sous 3:1) ; sa flèche obsidienne le fait reconnaître. Décision du responsable du design (#361)."
---

# Design System: Gaia

## Composants interactifs

Utiliser React Aria Components (RAC) pour les boutons, champs, cases, menus,
dialogues et tableaux interactifs. L’application et la console les importent
depuis `@gaia/ui`, qui fournit les contrôles Gaia et les primitives RAC de
composition. Garder le HTML natif pour la structure, les champs cachés et les liens de destination.
Les menus et dialogues ouverts dans un portail reprennent le thème de l’espace.

Les écrans peignent la couleur primaire corrigée de l’espace : trop pâle, la couleur
enregistrée est assombrie jusqu’à 1,30:1 de contraste avec le blanc, teinte et
saturation gardées ; grise (moins de 16 % de saturation), elle est amenée à la clarté
de `#404040` si elle est plus claire, avec un texte blanc. Dans les fiches, `{colors.nuit}`
désigne cette couleur. Elle va au bouton principal de la vue, à « Envoyer » et aux marques
de sélection (onglet choisi, case cochée, interrupteur), sans contour d’une autre teinte.
Les nuances de marque (liste `nuances` de l’en-tête) gardent leur clarté et prennent
la teinte de l’entreprise ; seul le bord des champs (`gris-champ`) est assombri, juste assez
pour garder 3:1 sur le blanc sous une teinte vive. Les gris du texte et les filets restent
neutres. La console garde toujours le bleu nuit de Gaia, quelle que soit la couleur
primaire des espaces qu’elle montre.

Dans une barre latérale, la ligne en cours (la conversation ouverte, la page ouverte) est
une pastille blanche en relief : contour `gris-contour` de 1 px et ombre « ligne
choisie » (`0 1px 2px` à 20 %, `0 3px 8px` à 14 %), dans l’application comme dans la
console. C’est la seule ligne de la barre qui porte une ombre.

**Barre latérale repliée.** Sur ordinateur, dans l’application comme dans la console, un bouton à pictogramme seul (`barre`), en haut à droite de la barre à la hauteur de la marque, replie la barre en une bande de 64 px ; son nom et son infobulle disent « Replier la barre latérale » ou « Afficher la barre latérale ». La bande garde les commandes de la barre, dans son ordre, en boutons de 40 px : en haut ce même bouton, puis « Rechercher » et « Nouvelle conversation », blanc et cerclé comme dans la barre ; en bas « Espace de travail » (hors du chat) et les initiales du compte. Dans la console : « Espaces », « Service IA » et « Avis », puis les initiales. La bande ne montre pas de logo. Chaque commande fait son travail sans rouvrir la barre ; seul le bouton `barre` la rouvre, et le focus le suit quand il change de place. Entrée et Espace activent les liens de la barre et de la bande. Une infobulle à droite de la bande donne le libellé de chaque commande (l’adresse pour les initiales) ; les initiales ouvrent le menu du compte à droite de la bande. La page en cours porte la pastille en relief de la barre. Barre ouverte ou repliée, un second appui sur la commande de la page ou de ce qui est ouvert ramène là où l’on était ; Échap fait de même pour ce qui s’ouvre un moment (la recherche, une nouvelle conversation encore vide, le menu du compte, un dialogue), jamais pour une page entière, et ne replie jamais la barre. Rien ne ramène en arrière si un texte non enregistré se perdrait. De retour dans une conversation, le curseur est dans la zone de saisie ; sur une autre page, le focus va sur son titre ; un menu et un dialogue le rendent à leur commande. La barre est ouverte à la première visite et garde son état d’une visite à l’autre. Elle se replie en `sortie` et s’ouvre en `entree`, la barre et la bande se remplaçant en fondu de 150 ms ; en mouvement réduit, la largeur change d’un coup et seul le fondu reste (200 ms à l’ouverture, 150 ms à la fermeture). Sur téléphone, la barre est un tiroir. En couleurs forcées, chaque bouton de la bande a son contour, et la page en cours un contour de 2 px dans la couleur de sélection.

**Tiroir de navigation.** Sous 48rem dans l’application et 60rem dans la console, un bouton à pictogramme seul (`barre`, 44 px), à gauche de la marque, ouvre la barre en tiroir depuis la gauche : l’écran moins 64 px, au plus 360 px, sur toute la hauteur. Il pousse la page, dont au moins 64 px restent visibles sous le voile des dialogues ; un appui sur ce bout de page, Échap, un glissement vers la gauche ou un choix le referment. Il entre en `entree` et sort en `sortie`, et suit le doigt qui le glisse. En mouvement réduit, il apparaît en fondu de 200 ms par-dessus la page immobile et part en fondu de 150 ms, sans glissement.

**Menu du compte.** Au bas de la barre, la ligne du compte montre la pastille des initiales, l’adresse, une ligne de détail quand le compte en a une (les crédits dans le chat, « Super administrateur » dans la console) et le pictogramme `chevrons`. Un appui ouvre le menu du compte au-dessus d’elle, aussi large qu’elle, à 8 px du filet ; les initiales de la bande ouvrent le même menu à sa droite. En tête, en `gris-texte`, l’adresse et la ligne de détail ; puis des lignes de menu avec leur pictogramme, jamais un bouton (44 px sur téléphone). Dans la console, une seule entrée : « Se déconnecter ». Dans l’application : « Réglages », « Administration » (administrateurs d’entreprise), « Donner votre avis » (si l’espace recueille les avis), un filet, puis « Se déconnecter ». L’entrée de la page affichée ne porte aucune marque. Pendant la déconnexion, le menu reste ouvert et l’entrée dit « Déconnexion… » avec l’anneau.

**Marque de l’espace.** Sur la page de connexion comme en haut de la barre latérale, le
logo de l’entreprise s’affiche seul, sauf si la case « Afficher aussi le nom de
l’entreprise » est cochée : le nom entier passe alors sous le logo, à 6 px, et l’en-tête
de la marque perd sa hauteur fixe. Sinon, le nom de l’entreprise ne s’affiche que si elle
n’a pas de logo, ou si son logo ne se charge pas : un logo en échec disparaît sans laisser de
place, et une entreprise sans logo n’affiche que son nom, sans initiales ni logo de Gaia.
Le nom suit `typography.headline` (fiche `brand-name`) ; il tient sur deux lignes au plus sur ordinateur, sur
une ligne sur téléphone, et ne finit par « … » que s’il ne tient pas. Quand le logo
s’affiche, le nom reste lu par les lecteurs d’écran.
Un logo trop clair pour les fonds clairs (moins de 1,8:1 sur `connexion-haut` ; pour un logo
de plusieurs couleurs, quand moins d’un quart de sa surface visible l’atteint) n’est jamais
modifié : l’espace montre à sa place le logo pour fond clair que l’entreprise a donné ;
sinon, un logo d’une seule couleur prend, par un masque, la couleur que la console a retenue
(la même couleur plus soutenue, gris compris, ou la couleur primaire pour un logo plus clair
que `connexion-haut`, blanc ou presque ; `obsidienne` si la couleur primaire n’atteint pas
elle-même 1,8:1) ; un logo de plusieurs couleurs se pose sur une plaque
blanche en relief (contour `gris-contour` de 1 px, ombre « ligne choisie »), aux angles continus
(`rounded.element-de-menu`), de la hauteur du logo. Un logo qui a son propre fond le garde, sans
plaque ; si ce fond est blanc, il se pose sur la plaque. Un logo en partie blanc, sans fond
à lui et sans logo pour fond clair, s’affiche tel quel, sans plaque : la console prévient qu’une partie ne se verra pas et demande la
version du logo avec son propre fond.

**Zone du logo** (console, page Apparence et Nouvel espace, fiches `logo-drop`). Une vignette
vide avec « + » à gauche, « Ajouter un logo » et sa consigne (SVG ou PNG, 1 Mo au plus) à
droite : toute la zone est un seul bouton, qui
ouvre le choix du fichier et prend un fichier glissé. Survolée, ou un fichier au-dessus, elle
prend le fond `fond-neutre` et un contour `gris-texte`, plein pour un fichier glissé, avec
« Déposez le fichier pour l’envoyer » et une flèche vers le haut. Pendant l’envoi, la vignette
tourne et la zone garde son dessin. Un fichier refusé met le contour en `rouge-texte`, avec sa
phrase sous le champ ; le logo d’avant reste. Un logo choisi montre sa vignette, son nom, son
format et son poids, puis « Remplacer » (secondaire) et « Retirer » (tertiaire), en petite taille.

**Couleur des actions** (console, page Apparence et Nouvel espace, fiche `color-swatch`). Une
pastille de la couleur écrite, à la hauteur d’un champ, ouvre le sélecteur de couleur de
l’appareil ; à côté, la couleur en #RRGGBB, puis « Remettre la couleur de Gaia » (tertiaire,
petite taille), qui passe dessous sur téléphone et disparaît à la couleur de Gaia. Quand les
écrans peignent une autre couleur (couleur primaire corrigée), une ligne d’information sous
le champ le dit, avec une pastille de la couleur peinte ; elle n’empêche pas l’enregistrement.

**Aperçu de l’apparence** (console, page Apparence et Nouvel espace, fiche
`branding-preview`). L’application puis la page de connexion, dessinées à leur taille
(1024 × 640 px) puis réduites à la largeur de leur fenêtre, avec la marque et le thème des
écrans : couleur primaire corrigée, logo recoloré, sur plaque ou remplacé, nom sous le logo.
À droite des champs sur ordinateur, où il reste en vue ; entre les champs et les boutons sur
téléphone. C’est une image : il ne prend pas le focus, les lecteurs d’écran ne le lisent pas,
et il change sans mouvement.

On renomme une conversation là où son titre est affiché, dans sa ligne ou dans l’en-tête,
sans boutons : Entrée enregistre, Échap annule, quitter le champ enregistre.

`ActionButton` sépare l’apparence (principal `primary`, secondaire `secondary`, tertiaire
`ghost`, destructif `destructive`) de la taille. Un bouton à texte (principal, secondaire,
destructif) fait 36 px de haut sur
ordinateur et 40 px sur téléphone, sous 48rem (fiches `-telephone`), dans
l’application comme dans la console, dans les dialogues aussi ; sur écran tactile, une
zone de toucher invisible de 44 px l’entoure sans changer son dessin (décision du
12.12.2026). Les cartes de connexion et d’invitation gardent leurs boutons `lg` de
44 px, comme leurs champs. Un bouton à pictogramme seul fait 32 px, pictogramme
en `gris-texte` (en `obsidienne` pour l’actualisation, `button-refresh`), sauf « Envoyer » et
« Revenir en bas » (36 px), le bouton du tiroir de navigation (44 px), et sauf dans la
bande de la barre repliée : 40 px et pictogramme en `obsidienne`, comme les lignes de la
barre qu’il remplace, dans la même zone de 44 px sur écran tactile.
La console se signale à la racine de son document (`.gaia-console` sur `<html>`), pour
que ses dialogues et ses menus, ouverts dans un portail, en relèvent aussi : ses
écrans ne choisissent pas de taille, et ses boutons ont la hauteur de ceux de
l’application ; la carte de connexion garde ses boutons de 44 px. Sur écran tactile,
chaque bouton de la console garde son dessin et une zone de toucher invisible de 44 px
l’entoure ; les boutons à pictogramme seul (ⓘ, ⟳, « … », effacer une recherche, fermer
une notification) gardent leur taille et reçoivent la même zone. Un libellé de bouton
ou d’entrée de menu n’est jamais coupé ni abrégé : il revient à la ligne. La largeur suit
le contenu, sauf demande explicite (`fullWidth`), notamment à la connexion.
À l’appui, les boutons rétrécissent de 3 % ; avec mouvement réduit, leur taille reste stable.

L’infobulle d’une commande apparaît après 0,3 s de survol, partout, et dès le focus au clavier.
L’explication ⓘ s’ouvre sans attendre. Échap la referme, le focus restant sur le ⓘ ; elle
se referme aussi quand la page défile.

Au survol, à la souris : un champ (texte, plusieurs lignes, nombre, date, liste, recherche) prend
le bord `gris-texte` et le fond `fond-neutre`, sauf la zone de saisie du chat et la recherche de
l’historique, qui gardent leur aspect ; le bouton principal prend `survol-principal`, la couleur
primaire corrigée mélangée à 15 % vers la couleur de son texte (`#CEAB41` sous *Jaune*), ou dans
l’autre sens si son texte n’y gardait pas 4,5:1 ; le bouton secondaire prend `survol-secondaire`,
le bouton destructif `rouge-fond`, plus clair que son fond au repos, pour la même raison : son texte
ne garderait pas 4,5:1 sur un fond plus foncé ; un lien de la barre latérale prend `survol-barre`.
Le survol ne remplace pas l’anneau de focus.
Sur écran tactile, les champs de saisie passent à 16 px (`typography.body-tactile`), connexion
comprise : en dessous, Safari sur iPhone agrandit la page à chaque appui dans un champ. Ailleurs,
ils gardent leur taille.

Un bouton qui supprime ou qui coupe (`destructive`) est rouge pâle à texte rouge :
fond `rouge-bouton-fond`, texte `rouge-texte`, contour `rouge` (`#D4574E`), à la
hauteur des autres boutons (36 px, 40 px sur téléphone). Ses couleurs sont les mêmes sous
toutes les apparences de l’espace. Un dialogue de suppression s’ouvre avec le focus sur
« Annuler ».
Dans un menu, les entrées qui suppriment ou qui coupent sont en `rouge-texte`
(leur pictogramme en `rouge`), en dernier, après un trait quand d’autres entrées
les précèdent ; `GaiaDropdown` les y place. « … » en fin de libellé dit seulement
qu’une action est en cours (« Suppression… ») : une commande n’en porte jamais, même
si elle ouvre un dialogue.
En couleurs forcées, chaque bouton et chaque champ a un contour, y compris le champ
d’adresse verrouillé de l’invitation et l’adresse affichée à la connexion. Hors de ce
mode, rien ne change.
En couleurs forcées, un pictogramme prend la couleur du texte à côté ; la coche d’un
choix sélectionné prend la couleur de sélection du système (Highlight).
Un pictogramme placé devant un texte garde sa taille quand le texte passe à la ligne,
et son milieu s’aligne sur celui de la première ligne ; le bouton ⓘ qui suit un titre
s’aligne de même sur la première ligne du titre.

Dans `GaiaModal`, déclarer les actions du pied dans leur ordre de lecture :
elles ont la hauteur des autres boutons à texte.
Une action associée à un formulaire le soumet avec sa validation native ; une action
de copie laisse le dialogue ouvert. Annuler, Échap et le clic extérieur ferment sans
soumettre, sauf pendant une mutation. Tant qu’un champ du dialogue contient un texte
non enregistré, seul « Annuler » le ferme : Échap et le clic extérieur sont sans effet,
sans message, et le focus ne bouge pas ; le bouton « Fermer » caché est retiré, comme
pendant une mutation.
Sur grand écran, grouper ces actions à droite, à leur largeur naturelle. Si une
action passe seule sur une ligne, elle en occupe toute la largeur. Sous `40rem`,
les actions du pied utilisent un texte de 15 px et une hauteur minimale de 40 px,
et le dialogue est posé au bas de l’écran : un message qui
l’agrandit le fait grandir vers le haut, sans déplacer ses actions.

**Téléphone.** Sous 48rem, une fiche `-telephone` remplace sa fiche. Un écran montre
au téléphone les mêmes informations qu’à l’ordinateur : seule la mise en page
s’adapte. La carte de connexion et les dialogues prennent la largeur de l’écran moins
ses marges (351 et 358 px à 390 px), avec 20 px de marge intérieure. Chaque commande
atteint 44 px de haut, par elle-même ou par sa zone de toucher. Les lignes d’une barre
latérale (conversations de l’historique, liens), trop serrées pour une zone qui
déborderait sur la voisine, font elles-mêmes 44 px de haut (fiches `sidebar-item-telephone`
et `sidebar-item-selected-telephone`) ; un titre long y revient à la ligne.

**Contrôle désactivé.** Un contrôle qui ne répond pas pour l’instant se voit : il est
estompé (opacité de 50 %), comme « Annuler » d’un dialogue pendant « En cours… »,
ou les suggestions et la zone de texte du chat pendant le chargement de l’historique.
Seules les conversations de l’historique, bloquées le court instant où un message part,
gardent leur aspect (décision du responsable du design, #317).

**Dates, heures et nombres.** « 21 décembre à 14:05 » dans une phrase, « 21 décembre, 14:05 »
dans une liste, où le jour même s’écrit « Aujourd’hui, 14:05 » ; dans une phrase, la date
est toujours écrite. L’année s’ajoute si ce n’est pas l’année
en cours, et toujours pour un cycle de crédits ; le premier du mois s’écrit « 1er ». Heure de
Zurich. Les milliers se séparent par une espace insécable (12 000) et les décimales suivent
une virgule (1,5). Un pourcentage s’écrit « 42 % »,
avec une espace insécable avant « % ». Une espace insécable précède
« ? », « ! », « : », « ; » et « » », et suit « « ».

**Angles continus.** Toute forme arrondie a un angle continu (G2) :
`corner-shape: squircle` dans un `@supports`, avec le rayon de repli de `rounded`
(`…-repli`) pour les navigateurs qui ne le dessinent pas. Seul un cercle qui n’est
pas un bouton (initiales du compte, pastille) reste un cercle.

Pour un bouton à pictogramme seul, donner au `Button` RAC un nom accessible
et une cible carrée. Conserver les dimensions et les états de
survol, de focus et d’appui natifs, y compris à la souris et au clavier ; respecter
le mouvement réduit. Ne pas recréer de composant enveloppe. Le déclencheur de
menu à trois points reste un composant de menu.
Chaque dialogue et chaque menu porte à ses bords un bouton « Fermer » caché : la
plupart des personnes ne le voient jamais (1 px, fiche `button-close-hidden`). Il ne
sert qu’aux personnes aveugles ou malvoyantes qui utilisent un lecteur d’écran sur
téléphone, sans touche Échap pour fermer. React Aria l’ajoute ; `@gaia/ui` lui donne
ce nom en français. Le tiroir de navigation n’en a pas : le bout de page resté visible,
nommé « Fermer la navigation », en tient lieu.

Dans l’application et la console fournisseur, toute actualisation manuelle
utilise un bouton discret à pictogramme seul (`refaire`), sans libellé visible.
Pendant l’attente, `isPending` bloque les activations répétées et l’indicateur
CSS de Gaia remplace le pictogramme sans modifier les dimensions ni le nom accessible.
Quand un appui relit toute la page, elle n’a qu’un seul bouton, en haut à droite.
Dans l’administration (Utilisateurs, Crédits, Journal), utiliser « Actualiser »,
ou « Réessayer » après un échec en arrière-plan ; dans l’édition des limites,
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
largeur à côté de la barre latérale, sans plafond, mais rien n’y est étiré : seuls
les tableaux et les filets vont jusqu’au bord. Les paragraphes, les formulaires et
les champs gardent leur propre largeur ; un encadré posé dans la page a la largeur
de son texte. Ce choix reste un point à améliorer ; ce n’est pas une priorité,
puisqu’il concerne surtout la console fournisseur.

Pour un tableau de consultation adoptant le modèle « Membres », utiliser
`GaiaTable` et `GaiaTableAction` de `@gaia/ui`. Seules les colonnes, les données
et les commandes sont propres à la page. Le repli suit la largeur disponible
du tableau : 36 rem par défaut, 46 rem dans « Espaces », « Service IA » et « Avis ».
Ce composant est une variante explicite de tableau : il conserve les en-têtes
Geist 600 de 13 px de « Membres » et la hauteur de ligne déterminée par le contenu,
les marges internes et les commandes, plutôt que la densité générique de 52 px.
Les lignes et les en-têtes partagent le même arrondi aux extrémités. Les lignes
de consultation ne changent pas de fond au survol ; seules leurs commandes
conservent leurs états interactifs.
Dans « Espaces », le tableau occupe toute la largeur du contenu ; la recherche
fait 28 rem au plus, le filtre d’état la suit et « Créer un espace » reste au bord
droit ; les actions directes de ligne sont du texte souligné, sans
contour au repos, et les commandes secondaires restent dans le menu à droite.
Dans la liste des espaces, l’explication d’un état s’ouvre par un bouton ⓘ placé
après lui. Seule l’action à faire est soulignée ; le nom et l’adresse se soulignent
au survol et au focus.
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
`corner-shape`). Son nom et, en `gris-texte`, son adresse sont à gauche, « Ajouter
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
Une connexion ciblée par un lien a un filet vertical de 3 px en couleur primaire
à sa gauche ; son nom passe en couleur primaire.

Sur la fiche d’un espace, dans la console, une ligne discrète suit le fil
d’Ariane, 4 px plus bas (`ligne-de-liste`) : l’identifiant de l’espace, en Geist
14 px `gris-texte`. Tant que le lien d’invitation transmis est valide, elle
commence par « Invitation transmise » en `obsidienne` 500, après la coche de
16 px, puis un point médian. Pour un statut à faire, en cours ou en problème, un
bandeau se place entre cette ligne et les onglets, à la largeur de son texte : le
libellé du statut en gras suivi d’un point, puis sa consigne ; son pictogramme
de 18 px s’aligne sur la première ligne du texte. À faire ou en cours, c’est un encadré
d’information (`alert-info`), pictogramme `info` en `gris-texte` ; en problème,
l’encadré d’erreur (`alert-grave`), cadre et pictogramme `alerte` rouges.
Libellés, consignes et familles de statuts sont ceux de la liste « Espaces ».
« Invitation transmise » et « Renouvellement refusé » n’ont pas de bandeau, et
l’onglet « Accès » ne répète pas une consigne déjà affichée dans le bandeau. Ce
statut est un état réel : il reste en clair, pas derrière `GaiaInfoButton`.
Tant que le provisionnement d’un espace n’est pas confirmé, sa fiche ne montre
sous les onglets que l’encadré qui le dit ; « Apparence » y ajoute les valeurs
demandées à la création.

Éviter les sauts de mise en page : réserver l’espace d’un élément qui apparaît ou
animer tout changement de hauteur à l’ouverture comme à la fermeture, y compris
pour un accordéon ou un message de validation. Avec `prefers-reduced-motion: reduce`,
un changement de hauteur normalement animé peut être immédiat.

Un bouton appuyé s’enfonce à 97 % (`appui`). Un dialogue entre en ressort, sans
rebond (`entree`) : le voile s’assombrit et la fenêtre passe de 96 % à 100 % de sa
taille. Il sort plus vite par le même chemin (`sortie`), en gardant ce qu’il
affichait ; le focus revient ensuite sur la commande qui l’a ouvert. Une
notification descend du haut (`entree`) et y remonte (`sortie`). Un menu, une liste
ou une explication ⓘ rejoint sa commande sur 4 px en fondu (`apparition`) et se
ferme d’un coup ; en mouvement réduit, il s’ouvre d’un coup. En mouvement
réduit, rien ne se déplace ni ne change de taille : le dialogue et la notification
apparaissent en fondu de 200 ms et partent en fondu de 150 ms, et l’anneau de
chargement pâlit et revient (`pulsation`) au lieu de tourner.

**Onglets à contenu asynchrone.** Garder le cadre et la navigation en place.
Sélectionner l’onglet immédiatement ; au premier chargement, afficher son titre et
un squelette CSS Gaia qui reprend la forme du contenu, plutôt qu’un texte seul.
Le soulignement glisse, le squelette pulse doucement et le contenu apparaît en fondu
de 150 ms. En mouvement réduit, les trois changements sont statiques.
Au retour, actualiser en arrière-plan sans masquer les données ni écraser un
brouillon. Ne jamais conserver à l’écran des données dont l’accès a été retiré.
Quand la session n’est plus valable (une interface répond 401), la page part sur
l’écran de connexion, qui dit « Votre session a expiré. Reconnectez-vous pour
continuer. » : ni erreur ni « Réessayer » dans la page, qui ne pourraient pas
marcher. Un brouillon en cours est perdu.
Dans la console, l’écran de connexion annonce aussi une session expirée à
l’ouverture d’une page.
Dans Crédits sans cycle actif, garder l’en-tête inchangé pendant cette actualisation ;
n’y proposer le pictogramme de reprise (nom accessible « Réessayer ») qu’en cas d’échec.

L’administration utilise une barre de liens. Dans Espaces, une recherche et un
sélecteur d’état filtrent immédiatement les lignes disponibles ; réserver le
squelette du tableau à l’attente de données, pas au changement de filtre.
Au survol d’un onglet inactif, le texte prend progressivement une teinte
intermédiaire et un second soulignement plus discret glisse vers cet onglet,
sans déplacer l’indicateur de sélection. Entre deux onglets inactifs, il glisse
directement de l’un à l’autre. En mouvement réduit, il apparaît sans glisser.
Au téléphone, les onglets restent sur une rangée qui défile au doigt ; le bord
vers lequel il reste des onglets s’efface sur 48 px.

Pendant une action, réserver la place du libellé et de l’indicateur. La commande
en attente reste la cible du pointeur et garde le focus ; un second appui ne
relance pas la demande. Un interrupteur en attente reste dans l’état confirmé : l’anneau
suit son libellé, à une place toujours réservée.
Dans tout formulaire, y compris dans un dialogue, afficher
l’erreur directement sous le champ concerné et l’associer à ce champ. Réutiliser
la place de l’aide ; sans aide, réserver une seule ligne de texte, jamais plusieurs
lignes vides pour anticiper le message le plus long. Si l’erreur affichée dépasse
une ligne, la laisser revenir à la ligne sans la tronquer. Elle reste visible
jusqu’à ce que la valeur soit valide. Dans un dialogue, rien
n’est réservé avant les actions : un message qui ne vise pas un champ apparaît
quand il existe. Une erreur non liée à un champ peut utiliser
une notification flottante (toast), sans y répéter une erreur de champ.
Pour un résultat de page, utiliser `ActionToast` : Gaia y isole la file et les
notifications RAC. La notification apparaît en haut, centrée sur la zone de travail
(à droite de la barre latérale, sur toute la largeur sur téléphone), sans déplacer le
focus. Une confirmation disparaît après un délai suspendu au focus clavier ;
une erreur reste jusqu’à sa fermeture ou au prochain essai.
F6 mène à la notification visible ; sa fermeture rend le focus à la commande
qu’on a quittée. Le lien et la fermeture offrent une cible d’au moins 32 px
(44 px pour la fermeture sur l’écran de connexion).

Sous un `TextField` RAC, utiliser `FieldFeedback` de `@gaia/ui`. Par exemple :
`<FieldFeedback reserveLine description={aide} error={invalid ? message : undefined} />`,
avec `isInvalid={invalid}` sur le champ ; `reserveLine` réserve la ligne du message. Seule
l’erreur active est annoncée et
affichée en `rouge-texte` (`#B9453B`), à la place de l’aide facultative (`description`).
Le libellé invalide peut avoir cette même couleur. Le texte suffit, sans pictogramme.
L’astérisque d’un champ obligatoire prend la couleur du libellé, pas celle d’une
erreur tant que le champ n’est pas invalide.
Quand un refus vaut pour tout un groupe de champs (par exemple les réglages du chat
d’un espace), utiliser `GaiaFieldGroup` de `@gaia/ui` : une seule phrase en
`rouge-texte`, sous le groupe, sur une ligne réservée. Chaque champ du groupe passe en
erreur et désigne cette phrase ; après le refus, le focus va au premier champ du groupe.
La phrase s’efface dès qu’on modifie le réglage.
Le texte d’aide d’une case à cocher suit son libellé à 4 px (`ligne-de-liste`), aligné sur lui.
Le rouge canonique (`#D4574E`) n’est jamais un texte : il dessine le contour du
bouton qui supprime ou qui coupe, et le pictogramme d’une entrée de menu qui supprime ou qui coupe,
d’un statut en problème de la liste « Espaces » ou d’un modèle disparu dans
« Service IA », ainsi que le cadre et le pictogramme de l’alerte de crédits du chat
(fiche `alert`).
`rouge-texte` est le seul rouge de texte : erreur sous un champ, bouton et entrée
de menu qui suppriment ou qui coupent, et, dans la console, problème à corriger,
comme le nom d’une route IA dont le modèle a disparu. Une erreur écrite en rouge
garde `rouge-texte` pour son cadre et son pictogramme : encadré d’erreur, champ
invalide, notification d’erreur, problème à corriger de la console.
La première étape de connexion rapproche « Continuer » du champ e-mail pour
compenser l’espace réservé au message de validation.

Dans le chat, un état de la conversation (« Génération arrêtée. ») est une ligne de
texte, sans cadre (`composer-status`) ; seule une erreur garde son cadre
(`alert-grave`). Si la liste des modèles ne se charge pas, « Modèles indisponibles. »
en `rouge-texte` prend la place du menu « Modèle », suivi de « Réessayer », bouton
tertiaire ; le menu revient à sa place quand la liste arrive.

Au-dessus de la zone de saisie, la conversation s’efface sur ses 32 derniers pixels au lieu d’être coupée net.
Dès qu’on est remonté dans la conversation, un bouton rond à pictogramme seul (`bas`, 36 px, blanc, contour
`gris-contour`, ombre flottante), nommé « Revenir en bas », se place au milieu, 12 px au-dessus de la zone de
saisie ; un appui ramène à la fin (fiche `button-to-end`). Pendant que Gaia écrit, la page ne suit la réponse
que si l’on est resté en bas.

Le choix entre les versions d’une réponse (« 1 / 2 ») suit « Régénérer », dans la même rangée. Dans le chat,
après une copie, le pictogramme `copier` devient `coche` pendant deux secondes ; « Copié » n’est pas affiché, il
est annoncé aux lecteurs d’écran.

Une conversation qui s’ouvre montre tout de suite son titre et un squelette à la place des messages ;
l’historique qui charge montre trois lignes de squelette (fiches `conversation-skeleton-bubble`,
`conversation-skeleton-line` et `history-skeleton-line`). « Vos conversations apparaîtront ici. » ne s’affiche
que pour un historique vide.

Le message en cours de modification est entouré d’un anneau `nuit` de 2 px, détaché de 2 px ; les messages qui
le suivent sont estompés comme un contrôle désactivé, puisque l’envoi refait la suite. Celui qui porte le focus
du clavier s’affiche en entier, pour que l’anneau de focus reste visible.

Sur un écran tactile, Entrée va à la ligne dans la zone de saisie et seul le bouton envoie.

Pendant que Gaia travaille, l’indicateur de travail (`work-indicator`) accompagne ce
qu’elle fait : l’anneau de Gaia, à plat, à 20 px, dans la couleur de l’espace. Avant
le premier mot de la réponse, « Gaia réfléchit… » : le petit arc prend son élan, saute
vers l’extérieur et retombe avec un rebond (`reflexion`). Dès le premier mot, la ligne
disparaît : le curseur suffit. Les autres états arriveront avec leur fonction :
« Gaia cherche dans vos documents… » (une partie de l’anneau s’allonge et se
raccourcit en tournant) ; « Gaia rédige… », réservé au moment où Gaia écrit un
document à part, comme un PDF (l’anneau s’écrit vite et le petit arc claque à sa
place) ; « Attend votre accord » (double battement). En mouvement réduit,
l’indicateur reste immobile, pâlit et revient (`pulsation`), comme l’anneau de
chargement. Quand une réponse qu’on a vue s’écrire va à son terme (ni arrêtée, ni en échec),
« Réponse terminée. » est annoncé aux lecteurs d’écran, sans s’afficher.

Dans la navigation, distinguer page courante et focus sans souligner au survol.
Dans le texte, garder le lien souligné : le trait suit la taille du texte, décalé de
0,15 em (environ 2 px pour un texte de 15 px). Pour agir sans naviguer avec le même
aspect, utiliser `ActionButton variant="ghost"` : il reste un bouton, souligné et sans
fond dans tous ses états. Les libellés de bouton sont en Geist 500. Au survol, le trait
passe à 2 px et le texte de Geist 500 à 650 ; la place du texte épais est réservée, si bien
que la largeur du bouton ne change pas. En attente, il passe à 65 %. Une action de tableau
qui est un lien fait de même.

Dans la console fournisseur, réduire le texte visible au strict minimum : un
paragraphe explicatif ou un texte d’information au-dessus d’un écran, d’un
formulaire ou d’une section passe derrière `GaiaInfoButton` de `@gaia/ui`
(bouton à pictogramme `info` qui ouvre le texte dans une explication flottante au survol,
au focus clavier ou au clic/appui). Y garder en clair les états réels, les états
vides, les messages de validation et les aides courtes de champ. Dans
l’application, décider au cas par cas : ses phrases d’explication restent en clair.

Le titre de l’onglet du navigateur nomme la page, puis le produit : « <page> · Gaia » dans l’application,
« <page> · Console Gaia » dans la console. Une page rangée sous une autre les nomme
toutes les deux (« Crédits · Administration · Gaia », « <espace> · <onglet> · Console Gaia ») ; le chat nomme la
conversation ouverte, ou « Nouvelle conversation ». L’icône d’onglet est l’anneau de Gaia, dans les deux applications.
Une adresse inconnue mène à « Page introuvable », avec un lien de retour (« Retour au chat », « Retour aux
espaces ») ; une erreur imprévue mène à une page d’erreur (« Espace indisponible », « Console indisponible »),
avec « Réessayer », qui recharge la page. Toutes sont en français.

<!-- impeccable:design-map -->
Name: Gaia — application
Colors: primary: nuit #263E6C; primary: nuit-doux #E5E8ED; secondary: rouge #D4574E; secondary: rouge-texte #B9453B; secondary: rouge-fond #FDF5F4; neutral: obsidienne #0F1115; neutral: blanc #FFFFFF; neutral: gris-texte #5B6270 (+15 more in the sidecar)
Fonts: Outfit (display, headline, title, subtitle, figure); Geist (body, body-tactile, body-strong, body-small, label, table-header); Geist Mono (code)
Spacing: ligne-de-liste 4px, entre-controles 8px, dans-un-encadre 12px, entre-echanges 18px, marge-de-page 24px, dans-un-dialogue 24px, dans-la-carte-de-connexion 32px
Radius: controle 999px, cercle 999px, saisie 34px, surface 26px, encadre 19px, element-de-menu 16px, bulle 28px, case 4px
North Star: "La page de travail"
Elevation:
- Flottant: 0 14px 34px rgba(15,17,21,.11), 0 2px 6px rgba(15,17,21,.05)
- Posé au premier plan: 0 18px 44px rgba(15,17,21,.10), 0 2px 6px rgba(15,17,21,.04)
- Ligne choisie: 0 1px 2px rgba(15,17,21,.20), 0 3px 8px rgba(15,17,21,.14)
- Carte de connexion: 0 0.75rem 2rem #182B4412
Don't:
- Don't écrire du texte en rouge, sauf pour les champs invalides, les boutons et les entrées de menu qui suppriment ou qui coupent, et les problèmes à corriger dans la console ; ce rouge est toujours `rouge-texte` (`#B9453B`).
- Don't couper ni abréger un libellé de bouton ou d’entrée de menu : il revient à la ligne. Pas de « … » en fin de commande ; « … » dit seulement qu’une action est en cours.
- Don't ajouter une couleur de succès ou d’avertissement.
- Don't mettre le logo ou un avatar devant les réponses de Gaia.
- Don't poser une ombre sur ce qui ne flotte pas, sauf la ligne en cours d’une barre latérale, la plaque d’un logo et la carte de connexion.
- Don't reprendre les effets du site web : titres brouillés, boutons aimantés, flous.
- Don't montrer un mode sombre : il n’est pas dessiné, et la marque n’en a pas encore.
- Don't utiliser de code suisse (croix, rouge « suisse », Alpes).
- Don't écrire en dur le nom « Gaia » de l’espace, le logo ou la couleur primaire dans un composant.
- Don't proposer un réglage d’arrondi par client.
- Don't appliquer l’angle continu à un cercle qui n’est pas un bouton (initiales, interrupteur, numéro de source).
- Don't cacher l’action principale d’une ligne derrière trois points.
- Don't étendre la couleur primaire au-delà du bouton principal, des marques de sélection et des nuances de marque de l’espace.
- Don't remplir le fond d’un bouton intégré à un champ, quel que soit son état ; pour l’œil du mot de passe, utiliser l’option explicite de fond transparent.
- Don't agrandir un pictogramme de bouton au survol.
- Don't afficher dans la console un paragraphe explicatif ou texte d’info en clair au-dessus d’un écran ou d’une section : le placer derrière `GaiaInfoButton` (`@gaia/ui`) ; dans l’application, décider au cas par cas.
Do:
- Do réserver la couleur primaire au bouton principal de la vue, à « Envoyer » et aux marques de sélection (onglet choisi, case cochée, interrupteur).
- Do mettre la réponse d’abord, puis ce que Gaia a fait et les sources.
- Do passer le nom, le logo et la couleur primaire par les paramètres de l’espace, les rayons par les variables du thème, et les tailles de texte par des `rem`.
- Do donner un angle continu à tout ce qui a des coins, et prévoir le rayon de repli.
- Do écrire la portée d’un réglage quand il existe à deux endroits (« pour cette conversation », « pour toutes vos conversations »).
- Do confirmer toute action réussie hors du chat par une notification à coche, en haut de la zone de travail.
- Do vérifier chaque nouvel écran avec une autre couleur que celle de Gaia, à 390 et à 1366 px.
- Do donner à tout signalement un pictogramme et une phrase, en plus de son cadre.
- Do garder le texte en obsidienne sur blanc, et le texte secondaire en gris texte.
- Do laisser un texte long revenir à la ligne ; là où une seule ligne tient, le finir par « … » et donner la valeur entière ailleurs.
- Do donner à tout ce qui se clique un vrai bouton ou un vrai lien, un nom lisible par un lecteur d’écran et l’anneau de focus.
- Do ouvrir un dialogue de suppression avec le focus sur « Annuler », et y mettre le bouton destructif (`button-destructive`).
Map: PRODUCT.md
Map: .impeccable/design.json
Map: apps/web
Map: apps/provider
Map: packages/ui/src/styles.css
Map: packages/ui/public/icons.svg
Map: packages/ui/src/index.ts
Map: packages/ui/public/
Full: .impeccable/design-full.md (read a section when you need its detail)
