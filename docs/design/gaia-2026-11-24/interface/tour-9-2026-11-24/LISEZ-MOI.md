# Tour 9 — corrections après la critique et les essais « pire cas »

*Ébauche, non validée. 24.11.2026. Maquettes de Claude ; tout le contenu est fictif. Aucune de
ces fonctions n'existe encore. Ce dossier est l'état de référence de tous les écrans dessinés ;
les tours 1 à 8 gardent l'historique.*

Demande de Gilbert (24.11) : corriger d'abord les cinq « cassé » des essais, puis tout le reste
de ce qui peut se faire sans Mateo ; ce qui dépend de son code ou d'une décision à deux reste en
« ??? » ou part dans la note pour lui. Pour le rouge : on le garde partout, et le niveau grave
reçoit un signe de plus.

## Fichiers

| Écran | Fichiers |
|---|---|
| Chat | `chat.html`, `chat-vide.html`, `chat-etats.html` |
| Connexion | `connexion-1-adresse.html`, `connexion-2-mot-de-passe.html`, `connexion-etats.html` |
| Administration | `administration-utilisateurs.html`, `administration-credits.html`, `administration-memoire.html`, `administration-etats.html` |

Nouveau : les écrans du chat et de l'administration suivent la taille de la fenêtre (à partir de
900 px de large) au lieu d'être figés à 1440 × 900.

## Les cinq « cassé » des essais

| # | Ce qui cassait | Ce qui est fait |
|---|---|---|
| 1 | 14 sources aux noms longs se chevauchaient | Les sources passent à la ligne, un nom long est coupé par « … », et au-delà de quatre on lit « 10 autres » |
| 2 | Un nom de modèle long poussait l'envoi hors de la saisie | Le nom se coupe par « … » ; l'interrupteur et l'envoi ne bougent plus |
| 3 | 1 000 conversations poussaient « Mémoire » et « Réglages » hors de l'écran | La liste défile seule, groupée par date ; le bas de la barre reste en place |
| 4 | Le tableau des crédits débordait à 1024 px | Colonne « Budget reconduit » retirée (elle reste dans la fenêtre « Modifier ») ; largeurs fixées par colonne ; la page défile |
| 5 | Un nom très long poussait « Modifier » hors de l'écran | Le nom se coupe par « … », valeur entière au survol |

Vérifié en rejouant les mêmes données : `../essais-pire-cas-2026-11-24/chat-tour-9.html` et
`credits-tour-9.html`.

## Le reste des essais

- Titres de conversation coupés par « … » ; une conversation sans titre s'appelle « Sans titre ».
- Pied de la barre : nom et entreprise sur une ligne chacun.
- Répartition de la consommation : noms longs coupés, jamais par-dessus la jauge.
- États vides dessinés : aucune conversation, aucune invitation, mémoire de l'entreprise vide,
  pas encore de consommation (un tiret à la place du pourcentage).
- Un texte sans espace ne sort plus de sa boîte (bulle, carte, encadrés).
- Carte de confirmation : texte limité à huit lignes, avec « Tout afficher ».
- La colonne du fil et la saisie se resserrent dans une fenêtre étroite.

## Le reste de la critique

- **Rouge, niveau grave :** en plus du fond, un cadre de 2 px et un titre plus gras.
- **« Limites atteintes » et alerte à 80 % :** la ligne dessous dit quand le budget reprend et à
  qui s'adresser ; la date et le nom sont en « ??? ».
- **Crédits :** personnes classées par consommation, la plus élevée d'abord ; « Budget du
  cycle » ; « Attribuer » et « Modifier » ont le même aspect ; la répartition a deux titres,
  « Par modèle » et « Par type d'usage ».
- **Mémoire, un seul vocabulaire :** « mémoire personnelle » et « mémoire de l'entreprise » ; sous
  une réponse, « Mémoire utilisée » ; dans le panneau, la provenance de chaque ligne.
- **Aide :** une bulle nomme les pictogrammes seuls et explique l'interrupteur, même allumé ;
  l'écran vide dit où Gaia peut chercher ; les droits sont expliqués sous le tableau des
  utilisateurs.
- **Clavier :** anneau bleu nuit de 2 px sur tout ce qui se clique ; les contrôles de la saisie
  sont de vrais boutons, avec un nom.
- **Cohérence :** dans un signalement, l'action est toujours un bouton en contour.
- **Retours :** une ligne discrète confirme un changement enregistré.
- **Divers :** un seul titre par écran d'administration ; départ définitif en liste ; « Lien
  envoyé » propose de s'adresser à l'administrateur ; « Publiée » en gris, « Brouillon » et
  « Modification non publiée » en noir ; textes utiles à 13,5 px au moins.

## Pas fait, parce que cela dépend de Mateo ou d'une décision à deux

Tout est repris dans `../pour-mateo-2026-11-24.md`, § 10.

- Tailles en `rem` pour suivre le réglage « taille du texte » : à faire dans le code.
- Longueurs maximales d'un titre, d'un nom, d'un nom de modèle.
- Règle des initiales, pluriels, format des nombres, plafond à 100 %, crédits entiers.
- Chargement d'une longue liste de conversations par tranches.
- Date de reprise du budget et nom de l'administrateur dans « Limites atteintes ».
- Corriger le brouillon dans la carte de confirmation avant de confirmer.
- Raccourcis clavier, actions sur plusieurs personnes à la fois.
- État des connexions visible avant qu'elles soient coupées ; consommation visible avant 80 %.
- Lien d'aide : aucune page d'aide n'existe encore.

## Propositions de Claude dans ce tour, à valider par Gilbert

Seuil de quatre sources ; groupes « Aujourd'hui », « Cette semaine », « Plus ancien » ; « Mémoire
utilisée » à la place de « 1 souvenir utilisé » ; « Budget du cycle » ; classement par
consommation ; la phrase sous « Limites atteintes » ; la ligne « Gaia peut chercher dans… » de
l'écran vide ; tous les textes des états vides et des bulles.

## Choix

**24.11.2026, Gilbert :** « tes propositions me vont ».

- Acceptées, telles que Claude les lui a listées : le seuil de quatre sources avant « N autres » ;
  les groupes « Aujourd'hui », « Cette semaine », « Plus ancien » ; « Mémoire utilisée » à la place
  de « 1 souvenir utilisé » ; le classement des crédits par consommation ; la ligne « Gaia peut
  chercher dans vos documents, votre messagerie » sur l'écran vide ; les textes des états vides et
  des bulles.
- Décrites dans le compte rendu sans être dans cette liste, et sans remarque de Gilbert :
  « Budget du cycle » et la phrase sous « Limites atteintes ».
- Gilbert n'a fait aucune autre remarque sur ce tour. Il reste l'état de référence.

Ce choix est un premier choix : pour la structure et les parcours, l'essai par des utilisateurs
tranche (`../CLAUDE.md`). Les textes restent des propositions pour Mateo, sauf « Limites
atteintes » (ticket n° 5).
