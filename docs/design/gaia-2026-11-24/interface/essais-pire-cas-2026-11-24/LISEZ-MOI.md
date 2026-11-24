# Essais « pire cas » — chat et tableau des crédits

*24.11.2026. Bancs d'essai faits par Claude avec la méthode « break-ui », à la demande de
Gilbert, sur les maquettes du tour 8. Ce ne sont pas des maquettes : ce sont les mêmes écrans,
avec le même CSS, remplis par des données qu'on change avec la bascule en bas de la page. Tout le
contenu est fictif.*

## Fichiers

| Fichier | États de la bascule |
|---|---|
| `chat.html` | Données de démo, Pire cas, Un seul, Vide, 1 000 conversations |
| `credits.html` | Données de démo, Pire cas, Un seul, Vide, 1 000 utilisateurs |

L'état choisi est dans l'adresse (`?donnees=pire`). Seuls changements par rapport au CSS du
tour 8 : la page prend la taille de la fenêtre au lieu d'être figée à 1440 × 900, et le fil
défile.

Vérifié sur capture : 1440 × 900 pour les cinq états, 1024 × 768 pour les données de démo.
Déduit du CSS, pas vu : zoom à 200 %, fenêtre de moins de 1000 px, texte sans aucun point de
coupure. Mode sombre et écriture de droite à gauche : hors sujet pour l'instant.

L'échappement du HTML, les pluriels (« 1 source lue ») et le format des nombres (12'345'678)
tiennent parce que le banc d'essai les code : ce sont des exigences pour Mateo, pas des preuves.

## Ce qui casse

| # | Gravité | Champ | Valeur du pire cas | Ce qui se passe | Correction |
|---|---|---|---|---|---|
| 1 | Cassé | Sources d'une réponse | 14 sources aux noms longs | Les pastilles se compriment sur une ligne ; le texte en sort et recouvre la ligne suivante | `.lus` : `flex-wrap:wrap` ; par pastille, largeur maximale et « … » ; au-delà de quelques-unes, « 11 autres » |
| 2 | Cassé | Nom du modèle dans la saisie | « mistral-large-2411-instruct (hébergé en Suisse, région de Genève) » | « Mémoire personnelle » et le bouton d'envoi sortent de la saisie | `.opt` : `min-width:0` et « … » sur le nom ; `.envoi` : `flex-shrink:0` ; un nom court d'affichage par modèle |
| 3 | Cassé | Liste des conversations | 1 000 conversations | « Mémoire », « Réglages » et le profil sortent de l'écran | Zone qui défile entre le haut et le bas de la barre ; regrouper par date ; charger par tranches |
| 4 | Cassé | Tableau des crédits | Fenêtre de 1024 px, même avec les données de démo | « Budget reconduit » et « Modifier » sortent de l'écran, sans défilement | Retirer `overflow:hidden` de `.contenu` ; colonne du nom rétrécissable avec « … » ; ou une colonne de moins |
| 5 | Cassé | Nom dans le tableau | Adresse de 63 caractères à la place du nom | Même effet à 1440 px | « … » sur la cellule du nom, valeur complète au survol |
| 6 | Laid | Titre d'une conversation dans la barre | Titre de 90 caractères | Coupé net au milieu d'une lettre, sans « … » | `display:flex` sur le lien annule `text-overflow` : mettre le texte dans un `span` en `overflow:hidden; text-overflow:ellipsis` |
| 7 | Laid | Répartition de la consommation | Nom de modèle ou de module long | Le nom passe par-dessus la jauge | Colonne du nom rétrécissable avec « … », ou le nom au-dessus de la jauge |
| 8 | Laid | Titre d'une conversation | Vide | Une ligne blanche cliquable dans la barre | Repli « Sans titre » |
| 9 | Laid | Pied de la barre | Nom et entreprise longs | Deux lignes chacun ; la pastille des initiales rétrécit | `flex-shrink:0` sur la pastille ; une ligne et « … » |
| 10 | Laid | Listes vides | 0 conversation, 0 utilisateur, 0 modèle | Les titres « Conversations » et « Répartition de la consommation » et l'en-tête du tableau restent seuls | Dessiner ces états vides |
| 11 | Fragile | Initiales | « Jo », adresse seule, « 🦊 Fox », « … Montgomery III », « dana » | J, b, un caractère cassé, CI, d | Écrire la règle : deux lettres au plus, en capitales, découpe par caractère entier, pictogramme de repli |
| 12 | Fragile | Pourcentages et crédits | Enveloppe à 0 ; consommation à 142 % ; 250 000,5 crédits | Division par zéro ; « restant » négatif ; décimales | Enveloppe à 0 : un tiret ; plafonner à 100 % (n° 5 : le débit est plafonné au budget) ; crédits entiers |
| 13 | Fragile | Texte sans point de coupure | Adresse web sans tiret dans une demande | Déborderait de la bulle [déduit, pas vu] | `overflow-wrap:anywhere` sur la bulle, les champs de la carte et les listes |
| 14 | Fragile | Colonne du fil | Fenêtre étroite ou zoom à 200 % | À 1024 px la colonne touche les deux bords ; plus étroit, elle serait coupée [déduit] | `max-width:720px` et des marges, au lieu de `width:720px` |
| 15 | Fragile | Tailles de texte | Réglage « taille du texte » de l'utilisateur | Tout est en px : rien ne suivra | Tailles en `rem` |
| 16 | Fragile | Toutes les longueurs | — | Aucune limite connue pour un titre, un nom, un nom de modèle | À fixer avec Mateo, les mêmes dans le formulaire et dans la base |

Emplacements dans `tour-8-2026-11-24/` : `.lus`, `.opt`, `.envoi`, `.barre a`, `.pied i`, `.fil`
et `.saisie` dans `chat.html` ; `.contenu`, `td`, `.part` dans `administration-credits.html`.

## Décisions à prendre

1. **Beaucoup de sources :** tout montrer sur plusieurs lignes, ou quelques-unes puis « 11
   autres ». Recommandé : quatre, puis « 10 autres », pour que la réponse reste au premier plan.
2. **Titre de conversation long :** une ligne coupée par « … », dans la barre et dans l'en-tête.
3. **Texte long dans la carte de confirmation :** tout afficher, ou limiter la hauteur avec « Tout
   afficher ». Recommandé : limiter, pour que « Créer le brouillon » reste à l'écran.
4. **Beaucoup de conversations :** regroupées par date dans une zone qui défile.
5. **Tableau des crédits dans une fenêtre étroite :** défilement horizontal, ou une colonne de
   moins. Recommandé : sortir « Budget reconduit » du tableau et le montrer dans la fenêtre
   « Modifier ».
6. **Initiales :** la règle du point 11.

## Ce qui a tenu

- Une demande de 1 000 caractères : la bulle grandit, le texte se replie.
- 14 numéros de sources à la suite d'une phrase : ils passent à la ligne.
- Un nom de fichier de 90 caractères dans une liste : coupé aux tirets.
- La carte de confirmation avec quatre destinataires et un objet de deux lignes.
- La jauge à 100 % et à 142 % : elle ne déborde pas.
- Le titre de la conversation, long, tient sur une ligne à 1440 px.
- « ok », « ? », « Jo » : les éléments très courts ne déforment rien.

## Suite

Rien n'est corrigé dans les maquettes : ce rapport liste, Gilbert décide.

## Après correction (tour 9, 24.11.2026)

`chat-tour-9.html` et `credits-tour-9.html` rejouent les mêmes données sur les écrans du tour 9.
`chat.html` et `credits.html` restent l'état d'avant, pour comparer.

| # | État | Remarque |
|---|---|---|
| 1 à 5 | Corrigé, vu sur capture | 1440 × 900 et 1024 × 768 |
| 6 à 10 | Corrigé, vu sur capture | Les états vides sont dessinés dans les planches du tour 9 |
| 11 | Règle écrite dans le banc d'essai | Deux lettres, capitales, découpe par caractère entier, suffixes ignorés ; à reprendre par Mateo |
| 12 | Traité dans le banc d'essai | Tiret si l'enveloppe est à zéro, jauge plafonnée à 100 %, restant jamais négatif ; à reprendre par Mateo |
| 13 | Corrigé dans le CSS | `overflow-wrap:anywhere` ; pas revu sur capture avec un texte sans aucune coupure |
| 14 | Corrigé, vu à 1024 px | En dessous de 900 px : pas dessiné |
| 15, 16 | Pour Mateo | Tailles en `rem` ; longueurs maximales |
