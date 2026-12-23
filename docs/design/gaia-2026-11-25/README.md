# Interface de Gaia : livraison du 25.11.2026

*Ébauche, non validée par les associés. Écrite par Claude pour Mateo à la demande de Gilbert,
qui l'a relue le 25.11.2026. Elle accompagne `DESIGN.md` et les
maquettes du tour 10. Les règles fonctionnelles restent celles des tickets ; cette livraison ne
porte que sur l'aspect et l'affichage. Alain et Julien n'ont rien vu.*

*Ajouté le 23.12.2026 : la liste « Ce que les maquettes ne montrent plus », ci-dessous, et le tableau du
point 1. Le reste de la note date du 25.11.2026 et n’est pas mis à jour : pour l’état actuel, lire
[`DESIGN.md`](../../../DESIGN.md), puis le [guide complet](../../../.impeccable/design-full.md).*

## Ce que les maquettes ne montrent plus

Relevé du 23.12.2026. Les 18 écrans du tour 10 restent utiles pour l’intention et pour les écrans pas encore
codés, mais ces points ont changé depuis. `DESIGN.md` fait foi ; pour un écran à venir, la note
« Interface » de son ticket l’emporte aussi.

- **Actions destructives.** Un bouton qui supprime ou qui coupe est rouge pâle à texte rouge, plus noir. Dans un
  menu, l’entrée est en rouge, en dernier. Le dialogue s’ouvre avec le focus sur « Annuler ».
- **Erreur sous un champ.** La phrase est en rouge, sans pictogramme ; la maquette l’écrit en noir, avec un pictogramme
  rouge.
- **Points de suspension.** Une commande n’en porte plus (« Supprimer », pas « Supprimer… »). « … » dit seulement
  qu’une action est en cours.
- **Actions en texte.** « Modifier », « Renvoyer » et les autres sont en noir et soulignées, plus en bleu.
- **Hauteurs.** Les boutons à texte font 36 px (40 px au téléphone), dans les dialogues aussi, et 44 px à la connexion.
  Les lignes de tableau suivent leur contenu.
- **Barre latérale.** « Réglages » et « Administration » sont dans le menu du compte, et « Mémoire » y viendra
  (#47). En bas, la ligne du compte montre l’adresse, pas un nom ni l’entreprise. La barre se replie en une bande
  de 64 px. La conversation ouverte a aussi un contour et une ombre plus marquée.
- **Réglages.** La page ne montre que les connexions. « Supprimer toutes les conversations » est sous l’historique, et
  « Se déconnecter » dans le menu du compte.
- **Téléphone.** Tous les écrans existent à 390 px, avec les mêmes informations ; la barre y est un tiroir.
- **Marque de l’espace.** Le logo s’affiche seul ; le nom de l’entreprise n’apparaît que s’il n’y a pas de logo, ou
  si la console l’a demandé.
- **Couleur du client.** Elle est corrigée quand elle se verrait mal, et elle teinte la barre, la bulle, les bords
  des champs et les initiales.
- **Sous une réponse.** La ligne « Mémoire utilisée · Modèle » n’existe plus. Les sources seront repliées derrière un
  bouton « 3 sources » (#41), et la mémoire derrière « Mémoire » (#47).
- **Pendant que Gaia travaille.** L’orbe animée est remplacée par l’anneau de Gaia, avec « Gaia réfléchit… ».
- **Carte de confirmation.** Plus de bande grise ni d’étiquette « À confirmer » ; la carte reste entière une fois
  l’action faite (#48).
- **Mémoire dans la conversation.** L’interrupteur de la zone de saisie ne se verra qu’avant le premier message (#47).
- **Crédits.** Il n’y a plus de budget attribué à chacun : tous partagent l’enveloppe du cycle, et l’administrateur
  peut fixer une limite individuelle. Les limites se modifient dans le tableau, sans dialogue ni motif.
- **Catégorie d’une entrée de la mémoire.** Des boutons radio, chacun avec son explication, remplacent le contrôle à
  segments (#46).
- **Départ d’une personne.** On écrira son adresse e-mail, pas son nom (#55).
- **Notifications.** Elles descendent en haut de la zone de travail, plus en bas.
- **Chargement.** Un squelette de la même forme remplace la ligne « Chargement… ».
- **Renommer.** Le titre devient un champ là où il est affiché, dans l’historique aussi, sans boutons.
- **Dates et nombres.** « 21 décembre à 14:05 » dans une phrase, « 21 décembre, 14:05 » dans une liste ; « 12 000 »,
  « 42 % ».

## 1. Ce que contient la livraison

| Fichier | À quoi il sert |
|---|---|
| [`DESIGN.md`](../../../DESIGN.md) | La référence : les valeurs, les fiches des composants et les règles, pour l’application et la console. |
| [`.impeccable/design-full.md`](../../../.impeccable/design-full.md) | Le guide complet : l’intention, les sections citées plus bas (« Shapes », « Textes de l’interface »…) et la console fournisseur. |
| `.impeccable/design.json` | Le fichier que l'outil lit avec `DESIGN.md` : les mêmes règles, plus dix composants en HTML et CSS. Il ne se lit pas à la main. |
| `docs/design/gaia-2026-11-25/interface/tour-10-2026-11-25/` | Les 18 écrans en HTML, à ouvrir par double-clic après téléchargement, et leur `LISEZ-MOI.md` (ce qui a changé, ce qui a été vérifié). |
| `docs/design/gaia-2026-11-25/README.md` | Cette note. |

**Ordre d'autorité.** Les tickets d'abord. Puis `DESIGN.md`. Puis les maquettes, qui
illustrent : leur CSS porte l'historique de dix tours et ne se copie pas. Une valeur « ??? »
dans une maquette n'est pas décidée.

**Ce qui est remplacé.** Le tour 10 reprend tous les écrans du tour 9 : pour les écrans, il
remplace `docs/design/gaia-2026-11-24/interface/tour-9-2026-11-24/`. La note du 24.11 reste
utile pour l'historique ; là où elle et `DESIGN.md` diffèrent, `DESIGN.md` fait foi. Le logo et
les polices restent dans `docs/design/gaia-2026-11-24/brand/`.

L’essai d’angles continus, la critique archivée et l’export des tickets cités dans le
`LISEZ-MOI.md` ne font pas partie du dépôt.

## 2. Ce qui a changé depuis la note du 24.11

Décisions de Gilbert du 25.11, sauf mention.

1. **Connexion en deux pages** : l'adresse, puis le mot de passe. Ta réponse du 25.11 disait
   « un seul écran » et ton code est sur un écran. Gilbert maintient les deux pages.
2. **Plus de rayon d'arrondi par client** (Gilbert et toi, 25.11). Par espace restent le nom,
   le logo et la couleur.
3. **Angles continus partout** (`corner-shape: squircle`), avec un rayon de repli pour les
   navigateurs qui ne les dessinent pas. Les boutons, les champs et les sources ne sont plus des
   pastilles mais des rectangles aux coins doux ; un bouton qui n'a qu'un pictogramme est un
   carré aux coins doux. Valeurs et CSS : `DESIGN.md`, « Shapes ».
4. **Huit nouveaux écrans** : recherche, historique (renommer, supprimer), liste des modèles,
   toutes les sources, mémoire personnelle, mémoire de l'entreprise en lecture, réglages,
   journal.
5. **Crédits** : la consommation se répartit par modèle seulement (ta réponse 13).
6. **Mémoire** : pas d'épinglage (ticket n° 47) ; l'écran ne dit pas à quoi un souvenir a servi.
7. **Une seule couleur par client**, celle des actions.

## 3. Ce qui sort de tes tickets : à toi de dire

Ces points sont dessinés, mais aucun ticket ne les demande ou ne les précise.

| Point | Ce qui est dessiné | Ticket le plus proche |
|---|---|---|
| Recherche et filtre dans la mémoire | Un champ et un filtre (par provenance ; par catégorie pour la mémoire de l'entreprise) au-dessus du tableau | n° 46, 47 : rien |
| Mémoire éteinte pour toutes les conversations | L'interrupteur de la saisie est figé, une phrase mène à « Mémoire » | n° 47 : « OFF, global ou par conversation », sans plus |
| Menu du compte | Le bloc de l'utilisateur, en bas à gauche, ouvre « Réglages » et « Se déconnecter » | aucun |
| Confirmation d'une action réussie | Une ligne grise à coche, en bas de la zone de travail, quelques secondes | aucun |
| « Corriger » en clair dans la mémoire | Un bouton de texte au bout de chaque ligne | n° 47 : « corrigeable », sans plus |
| Compte tiers | Pas de ligne « Mot de passe » pour qui ouvre Gaia avec un compte tiers | n° 39 : à vérifier |

Trois questions :

1. Dans la liste des sources d'une réponse, un clic ouvre-t-il la source ? Rien n'est dessiné.
2. La recherche dans la mémoire peut-elle porter sur la provenance, en plus du texte ?
3. Combien de temps la confirmation d'une action reste-t-elle affichée ? Rien n'est fixé.

## 4. Écarts entre ton code et le design

Relevé du 25.11 dans `apps/web/app/globals.css`, branche principale. Lesquels sont voulus ?

| Dans le code | Dans le design |
|---|---|
| Adresse et mot de passe sur un écran | Deux pages |
| `--tenant-radius` réglable par espace ; `--field-radius: var(--radius)` | Plus de rayon par espace ; deux rayons fixes, voir « Shapes » |
| `--danger: #bd493f` | `#D4574E` |
| `--field-border: #757d89` | `#8A92A0` |
| Fond en dégradé `#dde4ec` vers `#f1f4f8` | Fond adouci : `#E6EBF1`, `#F3F5F8`, puis blanc |
| Champs et boutons de 48 px (`3rem`) | 44 px |
| Étiquettes en graisse 600 | 500 |
| Titre de la carte à 24 px | 26 px |
| Carte de 448 px (`28rem`) | 420 px |
| Pictogrammes en caractères (« ⚠ », « ✓ ») | Dessins au trait |

## 5. Règles du pilote

- [#29](https://github.com/hypersimple-ch/gaia/issues/29) : nom, logo et couleur par espace ;
  les arrondis relèvent du thème.
- [#31](https://github.com/hypersimple-ch/gaia/issues/31) : ventilation de la consommation
  par modèle seulement ; le suivi des budgets individuels reste en place.
- [#43](https://github.com/hypersimple-ch/gaia/issues/43) et
  [#45](https://github.com/hypersimple-ch/gaia/issues/45) : titre des sources sans date
  ni version affichée. Signaler si leur actualité ne peut pas être vérifiée.
- [#48](https://github.com/hypersimple-ch/gaia/issues/48) : la confirmation du brouillon
  montre le compte Gmail utilisé, distinct du destinataire.

## 6. Mots de l'interface et glossaire

Les maquettes disent « Mémoire personnelle » et « Mémoire de l'entreprise » ; le glossaire dit
« Mémoire utilisateur » et « Mémoire entreprise ». La table complète est dans `DESIGN.md`,
« Textes de l'interface ». Les mots de l'interface sont des propositions.

Les « ??? » des maquettes ne sont pas des libellés à livrer. Les tickets de réalisation
nomment Google pour les outils de documents et de messagerie.

## 7. Ce qui n'est pas dessiné

La personnalisation par client (aucun écran n'a été essayé avec le nom, le logo et la couleur
d'un client) ; le mode sombre ; les tailles de texte ; les petits écrans (moins de 900 px) ; le
survol et l’appui des boutons ; les transitions ; la section « Documents ». La console du
fournisseur n’a pas de maquette dans ce tour ; sa section dans `DESIGN.md` décrit le code actuel.

## 8. Vérifications faites le 25.11

- Les 18 écrans ouverts dans Chromium 159 à 1440 px et à 900 px : aucun débordement mesuré.
- Angles continus dessinés par Chromium 159 et WebKit 27.2. Le repli est simulé dans Chromium ;
  il n'a été essayé ni dans un vrai Safari ni dans Firefox.
- Données difficiles (noms, adresses et mots très longs) et listes de plusieurs centaines de
  lignes sur la recherche, la mémoire, les réglages et le journal.
- Critique Impeccable du tour 10 avant les corrections : 28/40. Pas de nouvelle critique après.
- Pas fait : un essai par une personne ; un écran avec la couleur d'un client.
