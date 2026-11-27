# Tour 10 — les écrans qui manquaient, puis les corrections

*Ébauche. Proposition de Claude du 25.11.2026, à la demande de Gilbert (« finir l'interface
aujourd'hui, sans la partie personnalisable »). **Adopté par Gilbert le 25.11.2026 (« j'adopte
le tour 10 »). Corrigé le même jour après la critique, à sa demande : il a décidé les grandes
lignes des corrections, il n'en a pas encore vu le résultat. Pas encore vu par Mateo, ni par
Alain et Julien.** Thème Gaia seul ; contenu fictif ; « ??? » pour toute valeur pas fixée. Les
numéros renvoient aux tickets de Mateo (export du 25.11,
`../../research/github/tickets-gaia-2026-11-25.json`).*

Ce dossier contient tous les écrans : les dix du tour 9 et huit nouveaux. C'est l'état de
référence, à la place du tour 9. Les 18 fichiers portent les corrections du 25.11.

## Ce qui est nouveau par rapport au tour 9

| Fichier | Ce qu'il montre | Tickets |
|---|---|---|
| `recherche.html` | La recherche dans les conversations : le champ de la barre de gauche, les résultats à la place du chat, le mot cherché surligné | n° 35 |
| `chat-historique-etats.html` | Recherche en cours, recherche sans résultat ; actions sur une conversation ; renommer sur place ; supprimer une conversation et sa confirmation ; liste des modèles ouverte ; toutes les sources d'une réponse | n° 35, 37, 43 |
| `memoire.html` | Mémoire personnelle : les souvenirs, d'où ils viennent, quand ; l'interrupteur qui vaut pour toutes les conversations ; la recherche et le filtre | n° 47 |
| `memoire-entreprise.html` | Mémoire de l'entreprise, en lecture pour tout le monde, avec recherche et filtre | n° 46 |
| `memoire-etats.html` | Actions d'une ligne, corriger, échec de l'enregistrement, confirmation, supprimer, provenance, chercher, filtrer, rien ne correspond, mémoire éteinte, mémoire vide | n° 46, 47 |
| `reglages.html` | Réglages personnels : connexion du compte d'outils, suppression des conversations, compte | n° 35, 40 |
| `reglages-etats.html` | Pas connecté, à réautoriser, déconnecter et sa confirmation, mauvais compte, outils non activés, tout supprimer, menu du compte, changer le mot de passe, connexion par un compte tiers | n° 35, 40 |
| `administration-journal.html` | Le journal de l'administration, quatrième onglet | n° 30 |

`administration-credits.html` : la colonne « Par type d'usage » est retirée ; la consommation
se répartit par modèle seulement (réponse 13 de Mateo, 25.11). La connexion reste en deux pages
(Gilbert, 25.11).

## Choix adoptés par Gilbert le 25.11 (tour 10)

1. **Recherche :** les résultats remplacent le chat, comme une section. L'autre possibilité
   serait de filtrer la liste de la barre de gauche, sans extrait.
2. **Mémoire :** un tableau (souvenir, provenance, date), du plus récent au plus ancien, avec
   deux onglets. Pas de graphe (après le pilote, selon Mateo) ni d'épinglage (exclu par le
   ticket n° 47).
3. **Mémoire éteinte :** un encadré gris, pas rouge. Cela ajoute un niveau « information » aux
   signalements, à côté des deux niveaux rouges.
4. **Supprimer :** une conversation ou un souvenir, un dialogue simple ; toutes les
   conversations, un signalement grave dans le dialogue. Pas de mot à taper, sauf pour le départ
   d'une personne (tour 9).
5. **Renommer :** sur place, dans l'en-tête, sans dialogue.
6. **Réglages :** une seule colonne, trois parties (Connexions, Conversations, Compte), sans
   onglets.
7. **Textes :** tous des propositions. Gaia y est « elle ».

## Corrections du 25.11, après la critique

Décidées par Gilbert le 25.11 (« fais toutes celles des problèmes prioritaires […] et tu peux
aussi faire celles des observations mineures »). Elles touchent les 18 fichiers.

**Formes (choix de Gilbert après l'essai `../essai-angles-continus-2026-11-25/`).**
Tous les angles sont continus (`corner-shape: squircle`). Les surfaces passent à 26 px, la
saisie à 34 px, les encadrés à 19 px, les éléments de menu à 16 px. Les boutons à texte, les
champs, les sources et les lignes de la barre de gauche gardent un rayon égal à la moitié de
leur hauteur : avec l'angle continu, ce sont des rectangles aux coins doux, plus des pastilles.
Les boutons qui n'ont qu'un pictogramme (envoyer, arrêter, « + », trois points, effacer)
suivent la même règle : des carrés aux coins doux (Gilbert, 25.11, après la comparaison
`pictogrammes.png` de l'essai). Ce qui est un cercle sans être un bouton reste un cercle
(initiales, interrupteur, numéro de source, pictogramme d'une connexion). Un navigateur qui ne dessine pas les angles continus reçoit des
arcs de cercle plus petits (10 px pour un bouton, 16 px pour une surface), pour garder la même
famille de formes.

**Problèmes prioritaires de la critique.**

| Problème | Correction | Où la voir |
|---|---|---|
| P1 : deux interrupteurs « Mémoire personnelle » de portée différente | Chacun écrit sa portée : « Mémoire personnelle pour cette conversation » dans la saisie ; « Mémoire personnelle / Pour toutes vos conversations » dans l'écran « Mémoire ». Nouvel état : mémoire éteinte partout, interrupteur de la saisie figé et lien vers « Mémoire » | `chat.html`, `memoire.html`, `chat-etats.html`, `memoire-etats.html` |
| P2 : rien ne confirme une action réussie hors du chat | Un seul motif : la ligne grise à coche du tour 9 (« Changement enregistré »), posée en bas de la zone de travail, qui disparaît seule. Plus : l'échec d'un enregistrement dans un dialogue, et la ligne « Recherche… » quand une liste tarde | `memoire-etats.html`, `reglages-etats.html`, `chat-historique-etats.html`, `administration-etats.html` |
| P2 : « Corriger » caché derrière trois points | « Corriger » en clair au bout de chaque ligne ; « Voir d'où il vient » et « Supprimer… » derrière les trois points | `memoire.html`, `memoire-etats.html` |
| P2 : « Se déconnecter » seulement dans les réglages | Le bloc de l'utilisateur, en bas de la barre de gauche, est un bouton : il ouvre un menu (« Réglages », « Se déconnecter ») | tous les écrans ; menu ouvert dans `reglages-etats.html` |
| P2 : ni recherche ni filtre dans la mémoire | Un champ de recherche et un filtre au-dessus du tableau, dans les deux onglets. Le journal n'en reçoit pas (Gilbert : « pour la mémoire ») | `memoire.html`, `memoire-entreprise.html`, `memoire-etats.html` |

**Observations mineures.**

- « Vous êtes connectée sur cet appareil » devient « Session ouverte sur cet appareil. »
- « Dernier changement : ??? » est retiré de la ligne « Mot de passe ».
- Nouvel état : une personne qui ouvre Gaia avec un compte tiers n'a pas de ligne « Mot de
  passe » (`reglages-etats.html`).
- L'état vide du journal est dessiné (`administration-etats.html`).
- La croix de la recherche et les trois points d'une conversation font 32 px.
- Les trois points et le bloc de l'utilisateur sont de vrais boutons dans les maquettes.
- Pas corrigé : « rien ne dit si une source s'ouvre au clic ». Les tickets ne disent pas si elle
  s'ouvre : question pour Mateo.

**Défauts trouvés en vérifiant, qui dataient du tour 9 ou du tour 10.**

- De 900 à 1100 px de large, trois tableaux d'administration étaient illisibles : les noms
  disparaissaient dans les crédits, les boutons des invitations sortaient de l'écran, les
  entrées de mémoire tenaient sur un mot par ligne. Le journal du tour 10 écrasait sa colonne
  « Détail ». Corrigé : les colonnes secondaires se replient ou s'effacent, la colonne
  principale reste. Les contrôles précédents n'avaient ouvert que deux écrans à 900 px.
- Dans `administration-memoire.html`, un trait parasite au-dessus de « Publiée ». Corrigé.
- Dans `chat-vide.html`, à 900 px, la saisie et les suggestions sortaient de la zone de travail.
  Corrigé : les suggestions passent à la ligne.
- Dans `administration-etats.html`, l'aperçu du journal débordait de son cadre. Il reprend
  maintenant les colonnes de l'écran « Journal ».

## Ce qui reste à confirmer

- L'interrupteur figé quand la mémoire est éteinte partout : retenu par Gilbert le 25.11 ; à
  confirmer avec Mateo, le ticket n° 47 dit seulement que le réglage est global ou par
  conversation.
- La recherche et le filtre dans la mémoire : demandés par Gilbert, pas prévus par les tickets.
- Le rayon de repli (navigateur sans angles continus) : un rectangle arrondi, pas une pastille.
  Proposition de Claude.
- La recherche dans la mémoire porte sur le texte du souvenir et sur sa provenance ; le filtre
  est la provenance (la catégorie pour la mémoire de l'entreprise).

## Ce qui n'est pas dans ce tour

- La personnalisation par client (nom, logo, couleur), remise à un autre jour par Gilbert ;
  avec elle, les préférences de l'utilisateur (taille du texte, clair ou sombre) et le mode
  sombre. L'arrondi ne se règle plus par client (Gilbert et Mateo, 25.11).
- Les petits écrans (moins de 900 px de large).
- La recherche et le filtre dans le journal ; les raccourcis clavier ; les actions groupées ;
  un lien d'aide (relevés par la critique, pas demandés).
- La section « Documents » (charte et modèles) : le ticket n° 50 y reprend l'interface du
  produit documentaire, elle ne se dessine pas ici.
- La console de l’équipe Gaia est décrite dans la
  [section Console fournisseur](../../../../../DESIGN.md#console-fournisseur), en dehors de
  ces maquettes.
- Les « ??? » sont réservés aux maquettes. Les tickets prévoient Google pour les outils.

## Vérifications faites

Avant les corrections (matin du 25.11) :

- Les huit nouvelles pages ouvertes dans Chromium à 1440 px, et deux à 900 px.
- Critique Impeccable : 28/40, aucun problème bloquant, un problème majeur et quatre mineurs.
  Faite dans un seul contexte, sans les deux agents isolés du tour 8. Archive :
  `../.impeccable/critique/2026-11-25T12-15-00Z__tour-10-2026-11-25.md`.

Après les corrections (après-midi du 25.11) :

- Les 18 pages ouvertes dans Chromium 159 à 1440 px et à 900 px : aucun débordement mesuré.
  Captures regardées pour les écrans modifiés et pour les quatre onglets de l'administration à
  900 px.
- `chat.html` ouvert dans WebKit 27.2 : les angles continus y sont dessinés.
- Repli sans angles continus, simulé dans Chromium sur `chat.html` et
  `connexion-1-adresse.html` : mêmes formes, en arcs de cercle. Pas essayé dans un vrai Safari
  ni dans Firefox.
- Données difficiles (noms, adresses et mots très longs) sur la recherche, la mémoire, les
  réglages et le journal, à 1440 et à 900 px : rien ne déborde.
- Listes de plusieurs centaines de lignes (souvenirs, journal, résultats, entrées) : la zone de
  travail défile seule, l'en-tête et la barre de gauche restent en place.
- Numéros de tickets : les planches du tour 9 citent les anciens tickets (n° 1 à 27, fermés) ;
  leur chapeau le dit maintenant. Les planches du tour 10 citent les tickets de réalisation
  (n° 29 à 58). Tickets relus le 25.11 dans l'après-midi : 58, aucun changement depuis l'export.
- Détecteur d'Impeccable : 209 signalements, aucun bloquant. 171 rayons et 16 gris viennent du
  CSS hérité des tours précédents, remplacé plus bas dans la feuille ; 15 « point qui pulse »
  sont l'indicateur de travail ; 6 « marge trop serrée » portent sur des lignes de réglage dont
  la bordure est retirée à l'affichage (mesuré : 0 px).
- Pas fait : une nouvelle critique après les corrections ; les planches d'états avec des
  données difficiles ; un essai par une personne.
