# Interface de Gaia : éléments pour le code

*Ébauche, non validée par les associés. Écrite par Claude pour Mateo à la demande de Gilbert ;
mise à jour le 24.11.2026 après le tour 9 (corrections tirées d'une critique et d'essais avec des
données difficiles). Les maquettes sont des pages
fixes à contenu fictif, pas une spécification complète. Les règles fonctionnelles restent celles
des tickets ; ce document ne porte que sur l'affichage. Les choix de Gilbert sont des premiers
choix : l'essai par des utilisateurs peut les faire évoluer.*

## 1. Les maquettes

Tout est dans `tour-9-2026-11-24/` ; les tours 1 à 8 ne servent plus qu'à l'historique. Ouvrir
par double-clic. Les écrans du chat et de l'administration suivent la taille de la fenêtre, à
partir de 900 px de large. Le CSS de ces pages est lisible ; les valeurs
ci-dessous en viennent.

| Écran | Fichiers |
|---|---|
| Chat | `chat.html` (une réponse et une action à confirmer), `chat-vide.html`, `chat-etats.html` (planche des états) |
| Connexion | `connexion-1-adresse.html`, `connexion-2-mot-de-passe.html`, `connexion-etats.html` |
| Administration de l'entreprise | `administration-utilisateurs.html`, `administration-credits.html`, `administration-memoire.html`, `administration-etats.html` |

Les neuf animations Thinking Orbs : `tour-3-2026-11-24/orbes.html`. Les planches d'états et
cette page demandent une connexion à internet pour afficher les orbes.

## 2. Ce que Gilbert a décidé (24.11)

- **Marque Gaia seule pour l'instant** (couleurs, polices, logo). La personnalisation par client
  viendra plus tard : passer par des variables dès maintenant, sans la construire.
- **Quand une de ses idées contredit un de tes tickets, on suit le ticket.** Les maquettes
  gardent donc le choix du modèle, le modèle sous chaque réponse et l'interrupteur de mémoire, et
  n'ont pas de dossiers.
- **Chat :** la réponse d'abord ; dessous, ce que Gaia a fait pour l'obtenir et les sources. Pas
  de logo devant les réponses. Saisie arrondie et flottante. La demande de l'utilisateur dans une
  bulle plus foncée. Écran vide avec la saisie au milieu.
- **Connexion en deux étapes :** l'adresse, puis le mot de passe.
- **Une seule règle d'arrondi** et **un rouge pour les erreurs et les signalements**, à deux
  niveaux (§ 4).

## 3. Thème : variables de HeroUI aux valeurs de Gaia

Noms des variables relevés dans la documentation de HeroUI (heroui.com, pages « Theming » et
« Colors », lues le 24.11.2026 ; version 3.2.8 affichée). [à vérifier] dans le fichier
`variables.css` de la version installée.

```css
:root {
  --background: #FFFFFF;          /* zone de travail */
  --foreground: #0F1115;          /* obsidienne : texte */
  --surface: #FFFFFF;
  --overlay: #FFFFFF;
  --default: #F1F4F8;             /* fond neutre : en-tête de carte, champ non modifiable */
  --default-foreground: #0F1115;
  --muted: #5B6270;               /* texte secondaire (6,12:1 sur blanc) */
  --border: #E2E7ED;              /* filets */
  --separator: #E2E7ED;
  --accent: #263E6C;              /* « nuit » : réservée aux actions */
  --accent-foreground: #FFFFFF;   /* 10,56:1 sur nuit */
  --focus: var(--accent);
  --link: var(--accent);
  --danger: #D4574E;              /* rouge des erreurs : cadre et pictogramme (3,98:1 sur blanc) */
  --field-border: #8A92A0;        /* bordure des champs (3,13:1 sur blanc) */
  --field-border-width: 1px;
  --field-placeholder: #5B6270;
  --radius: 1rem;                 /* surfaces : 16 px */
  --field-radius: 999px;          /* champs d'une ligne en pastille */
}
```

Hors des variables de HeroUI, dans les maquettes : fond pâle des signalements graves `#FDF5F4`,
bulle de l'utilisateur `#DDE4EC`, barre de gauche en dégradé `#EEF2F6` vers `#F7F9FB`.

- **`--accent` est la variable que la couleur d'un client remplacera plus tard.** Elle ne sert
  qu'aux actions : bouton principal, liens, onglet choisi, interrupteur, numéros des sources,
  anneau du champ actif. Pas de décor.
- **Le rouge ne colore jamais du texte :** à cette clarté, un petit texte rouge ne serait pas
  assez lisible. Texte en noir, cadre et pictogramme en rouge.
- **Mode sombre :** pas encore dessiné. Ne pas le montrer pour l'instant.
- **Succès et avertissement :** pas de couleur propre ; un fait accompli est une coche grise.
- **Polices :** Geist pour tout le texte, Outfit (graisse 600) pour les titres. Fichiers `woff2`
  et licences (SIL OFL 1.1) dans `brand/polices/`. La documentation lue ne nomme pas la variable
  de police de HeroUI. [à vérifier]
- **Tailles :** texte 15 px, interligne 1,55 ; titre d'écran 20 px ; titre de section 26 px ;
  informations secondaires 13,5 px ; en-têtes de tableau 13 px. Les exprimer en `rem` : elles
  suivront le réglage « taille du texte » de l'utilisateur.
- **Pictogrammes :** trait de 1,5 px sur une grille de 24 px, affichés à 16 ou 18 px.
- **Logo :** `brand/logo/kit/gaia-logo-horizontal.svg`.

## 4. Deux règles pour toute l'interface

**Arrondis**

| Quoi | Rayon |
|---|---|
| Tout ce qu'on clique ou remplit sur une ligne : boutons, champs, recherche, lignes de la barre de gauche, sources, étiquettes | pastille (999 px) |
| Surfaces : carte de connexion, dialogues, menus, carte de confirmation, zones de texte de plusieurs lignes | 16 px |
| Saisie du chat | 22 px |
| Petits encadrés dans une surface : signalements, fichiers joints, souvenirs transmis | 12 px |

Tes tickets prévoient un rayon d'arrondi réglable par client (n° 13) : avec des contrôles en
pastille, ce réglage ne porterait plus que sur les surfaces. À voir ensemble.

**Signalements**

| Niveau | Aspect | Cas dessinés |
|---|---|---|
| On peut continuer | cadre rouge 1 px, fond blanc, pictogramme rouge | alerte à 80 % (budget, enveloppe), session expirée, baisse d'enveloppe annoncée, fichier refusé, source non lue, service non consulté |
| Grave, bloquant ou irréversible | cadre rouge de 2 px, fond `#FDF5F4`, titre en graisse 600 | « Limites atteintes », réponse échouée, résultat incertain, modèle qui ne lit pas un fichier, mauvais compte Google, dernier administrateur, départ définitif |
| Champ en erreur | bordure rouge 1,5 px, indication courte dessous avec pictogramme rouge | adresse incomplète, adresse ou mot de passe incorrect, mots de passe différents, budget impossible |

Les boutons d'action destructrice (« Retirer définitivement », « Supprimer ») restent noirs.

## 5. Chat

| Zone | Mesures | Contenu |
|---|---|---|
| Barre de gauche | 280 px, filet à droite `#EBEEF2` | Logo, « Rechercher », « Nouvelle conversation », conversations groupées par date dans une zone qui défile seule ; en bas « Mémoire », « Administration » (administrateurs seulement), « Réglages », l'utilisateur et son entreprise |
| En-tête | 56 px, filet dessous | Titre de la conversation, menu des autres actions |
| Fil | colonne de 720 px au plus, centrée | Les échanges |
| Saisie | même colonne, flottante, à 26 px du bas, avec une ombre | Le texte ; dessous, « + » (joindre), choix du modèle, « Mémoire personnelle », envoyer ou arrêter |

1. **Demande de l'utilisateur :** bulle à droite, fond `#DDE4EC`, rayons 18 px sauf l'angle en bas
   à droite (4 px), 560 px au plus.
2. **Réponse :** texte sans bulle ni avatar. Chaque fait tiré d'un document porte le numéro de sa
   source.
3. **Ce que Gaia a fait**, sous la réponse, après un filet :
   - seulement quand Gaia a consulté ou modifié quelque chose ; rien pour la simple rédaction ;
   - une phrase au passé, le nombre de sources, puis les sources numérotées : « A cherché dans
     vos documents et votre messagerie · 2 sources lues » ;
   - pendant le travail, la même ligne est à la place de la réponse, au présent, et les sources
     s'ajoutent à mesure. Quand la réponse arrive, la ligne passe dessous. [Proposition de
     Claude, à essayer : le déplacement peut gêner.]
4. **Indicateur de travail :** bibliothèque React `thinking-orbs`
   (github.com/Jakubantalik/thinking-orbs ; licence MIT, version 0.3.1, relevées le 24.11.2026 ;
   canvas 2D, tailles 20 et 64 px, une seule couleur, respecte « moins de mouvement »). Taille 20,
   état `breathing` pour « Réfléchit », `searching` pour « Cherche dans… ».
5. **Ligne d'information** sous la réponse : copier, refaire, « Mémoire utilisée » (ouvre ce que
   Gaia savait pour cette réponse, avec la provenance : mémoire personnelle ou mémoire de
   l'entreprise, n° 15), modèle de la réponse (n° 6).
6. **Carte de confirmation** avant toute action qui crée ou modifie (n° 9, 10) : bordure
   `#5B6270`, en-tête sur fond `--default` avec la pastille « À confirmer », le contenu, puis
   « Créer le brouillon », « Annuler » et le rappel que Gaia n'envoie pas l'e-mail.
7. **Source non lue :** encadré à part sous les sources lues : nom du document, raison, ce que
   cela change, « Réessayer » (relance la même demande) et « Joindre le fichier ».
8. **Saisie figée** quand les limites sont atteintes ; **« Arrêter »** à la place d'envoyer
   pendant une réponse ; mémoire éteinte : une phrase le rappelle sous la saisie.

## 6. Connexion

- Carte blanche de 420 px au milieu ; fond en dégradé vertical `#E6EBF1`, `#F3F5F8` à 38 %, blanc
  à 78 %. Champs et boutons de 44 px.
- **Étape 1 :** adresse, « Continuer » ; « Continuer avec Google » seulement si l'entreprise l'a
  activé (n° 16). **Étape 2 :** l'adresse rappelée avec « Modifier », le mot de passe, « Mot de
  passe oublié ? », « Se connecter ».
- Le « G » des maquettes est un repère : le vrai bouton suit les règles de Google.
- Les états (mot de passe oublié, invitation, première connexion) et les règles des tickets
  n° 13 et 16 sont listés dans `tour-5-2026-11-24/LISEZ-MOI.md`.

## 7. Administration de l'entreprise

- Quatre onglets : Utilisateurs, Crédits, Mémoire d'entreprise, Journal (le dernier, secondaire).
- Tableaux sans cartes : en-têtes de 13 px en gris, lignes de 52 px séparées par un filet,
  chiffres à droite en chiffres tabulaires.
- Jauges de consommation en gris (`#5B6270` sur `#E2E7ED`), noires à partir de 80 %, avec un
  pictogramme rouge. Personnes classées par consommation, la plus élevée d'abord. Colonnes :
  utilisateur, budget du cycle, consommé, restant ; le budget reconduit se lit dans la fenêtre
  « Modifier ». Largeurs fixées par colonne, le nom prend le reste et se coupe par « … ».
- Dialogues de 520 px. Tous les nombres de crédits sont « ??? » dans les maquettes.
- Les règles des tickets n° 5 et 13 sont listées dans `tour-6-2026-11-24/LISEZ-MOI.md`.
- On dit « mémoire de l'entreprise » partout (les tickets disent « mémoire entreprise »).

## 8. Ce qui porte « ??? » ou n'est pas dessiné

- **« ??? » :** nom des modèles (n° 27) ; nom du service de documents et de messagerie ; limites
  d'une pièce jointe ; nombres de crédits et dates du cycle ; durée d'une session et du lien de
  mot de passe ; règles du mot de passe.
- **Pas dessiné :** mode sombre ; tailles de texte ; petits écrans ; recherche, renommer et
  supprimer une conversation ; liste des modèles ouverte ; écran « Mémoire » ; réglages
  personnels ; charte et modèles de documents ; console de l'équipe Gaia (prévue avec les
  composants HeroUI tels quels).
- **Textes :** tous des propositions, sauf « Limites atteintes » (n° 5).

## 9. Vérifications faites le 24.11

- **Critique d'ergonomie** (outil Impeccable, tour 8) : 28/40. Les problèmes relevés sont
  corrigés dans le tour 9 quand ils ne dépendaient que des maquettes ; le reste est au § 10.
- **Essais avec des données difficiles** (noms et adresses très longs, titres en allemand,
  14 sources, 1 000 conversations, listes vides) : `essais-pire-cas-2026-11-24/`. Les pages
  `chat-tour-9.html` et `credits-tour-9.html` ont une bascule en bas pour changer les données.

## 10. Ce qui te revient

**Règles d'affichage que les maquettes supposent**

- Texte long : une ligne coupée par « … » pour un titre de conversation, un nom de personne, un
  nom de source, un nom de modèle ; valeur entière au survol. Un texte sans espace (adresse web)
  doit pouvoir se couper n'importe où dans une bulle ou une carte.
- Sources : quatre visibles, puis « N autres » qui ouvre la liste. Le seuil est une proposition.
- Carte de confirmation : texte limité à huit lignes, « Tout afficher » pour le déplier.
- Conversation sans titre : « Sans titre ».
- Initiales : deux lettres au plus (premier et dernier mot), en capitales, découpées par
  caractère entier (un émoji ou une lettre accentuée ne doit pas se casser), sans compter
  « III », « Jr » ; à défaut de nom, à partir de l'adresse ; sinon un pictogramme.
- Pluriels : « 1 source lue », « 2 sources lues », « 1 crédit ».
- Nombres : séparateur de milliers selon la langue de l'utilisateur ; crédits entiers.
- Pourcentages : jamais plus de 100 % à l'écran (n° 5 : le débit est plafonné au budget) ;
  enveloppe à zéro : un tiret, pas de division.
- Tout ce qui se clique est un vrai bouton ou un vrai lien, avec un nom lisible par un lecteur
  d'écran, et porte un anneau `--accent` de 2 px quand on y arrive au clavier.
- Tailles en `rem`, pour suivre le réglage « taille du texte ».
- Long historique : la liste des conversations défile seule ; au-delà de quelques centaines, la
  charger par tranches.

**À décider ensemble, ou qui dépend de ton code** (« ??? » dans les maquettes)

- Longueurs maximales : titre de conversation, nom de personne, nom affiché d'un modèle. Les
  mêmes dans le formulaire et dans la base.
- « Limites atteintes » : peut-on afficher la date de reprise du budget et le nom d'un
  administrateur ? Le titre reste celui du ticket n° 5.
- Corriger le brouillon dans la carte avant de confirmer : prévu ou non ?
- État des connexions visible avant qu'elles soient coupées ; consommation visible avant 80 %.
- Raccourcis clavier ; actions sur plusieurs personnes (invitations, budgets).
- Aide : aucune page d'aide n'existe ; les maquettes n'ont que des bulles au survol.

## 11. Questions pour Mateo


**Générales**

1. La PME pilote garde ses fichiers et ses e-mails chez Infomaniak, pas chez Google (message de
   Gilbert du 17.11, sans réponse au 24.11). Passe-t-on à Infomaniak pour le pilote, et est-ce
   faisable avec leurs API ?
2. Ce que Gaia conserve est-il sur un serveur dédié à chaque client ? Le ticket n° 16 le dit
   (serveur, instance et base par entreprise chez Infomaniak Public Cloud) : toujours vrai ?
3. Pour quelle date te faut-il la suite, et dans quel ordre ?
4. Arrondi par client : limité aux surfaces, d'accord ?

**Chat**

5. Le harness donne-t-il, pendant qu'un outil travaille, de quoi afficher « Cherche dans… » et
   les sources déjà lues ?
6. Le système sait-il dire pourquoi un document n'a pas été lu (protégé, trop gros, format,
   accès refusé) ?
7. Combien de modèles au pilote ? Idée de Gilbert, pour plus tard : faire choisir d'après la
   tâche plutôt que d'après le nom du modèle.
8. Idées de Gilbert mises de côté : dossiers de projets ; graphe pour l'écran « Mémoire » (le
   moteur de mémoire donne-t-il les liens entre souvenirs ?).

**Connexion**

9. Connexion en deux étapes : simple à faire avec la bibliothèque d'authentification retenue ?
   Les gestionnaires de mots de passe la remplissent-ils bien ?
10. Compte retiré : le même message que pour un mot de passe faux, pour ne pas révéler si un
    compte existe ?
11. Règles du mot de passe, durée du lien de mot de passe oublié, durée d'une session ; blocage
    après plusieurs essais ratés ?
12. Pendant l'accueil, quels services propose-t-on de connecter ?

**Administration**

13. Quels modules existent au pilote pour la répartition de la consommation, et sous quels noms ?
14. Un administrateur peut-il s'attribuer un budget à lui-même ?
15. L'administrateur peut-il faire un ajout ponctuel au budget d'une personne (n° 13), ou l'ajout
    ponctuel est-il réservé à l'équipe Gaia pour l'enveloppe (n° 5) ?
