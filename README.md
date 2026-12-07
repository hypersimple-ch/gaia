# Gaia

## Provisionner un espace d’entreprise

La console fournisseur lance le déploiement d’une instance et de son PostgreSQL, puis remet au fournisseur un lien à transmettre à l’adresse invitée. L’accès ne devient actif qu’après acceptation et choix du mot de passe. Une même adresse peut appartenir à deux entreprises sans partager ni mot de passe ni session.

Le navigateur utilise une origine par entreprise. Next.js sert le web ; `/api/*` appartient au backend Hono, qui gère Better Auth, le rôle et l’invitation. La console ne lit pas les bases des entreprises.

### Administrer les accès de l’entreprise

Dans un espace actif, les administrateurs ouvrent **Administration → Utilisateurs** pour voir les membres et l’état des invitations. Une invitation est liée à l’adresse indiquée, reste valable 14 jours et ne sert qu’une fois. Après création, transmettre le lien **uniquement à cette adresse**, par le canal convenu ; Gaia ne livre pas le courriel à votre place. Renvoyer une invitation produit un nouveau lien valable 14 jours et invalide immédiatement le précédent. Pour corriger une adresse, annuler l’invitation puis en créer une nouvelle.

Les droits prévus se modifient sans remplacer le lien ; Gaia applique les droits en vigueur lors de l’acceptation. L’accès commence avec un budget de zéro. Le rôle d’administrateur et l’autorisation designer se règlent indépendamment : un changement n’écrase pas un réglage distinct modifié en parallèle. On peut nommer plusieurs administrateurs, mais on ne peut pas retirer le rôle du dernier. Les droits s’appliquent aussi aux sessions déjà ouvertes, dès la prochaine demande au serveur.

Dans **Administration → Journal**, seuls les changements d’administration de cet espace sont visibles, pendant 90 jours. Le journal n’affiche ni liens d’invitation, ni contenus privés, ni détails d’impersonation. Le backend purge les événements échus, et les exports pris en charge n’incluent jamais le journal. Voir [Conservation du journal d’administration](infra/README.md#conservation-du-journal-dadministration).

### Répartir les crédits IA

Dans **Administration → Crédits**, l’administrateur voit l’enveloppe du cycle, les crédits attribués, la consommation de chaque membre et la ventilation par modèle. « Modifier les budgets » permet de baisser un budget et de réattribuer les crédits ainsi libérés dans le même enregistrement. Gaia refuse l’ensemble si le total dépasse l’enveloppe, si un budget descend sous la consommation passée ou si un budget édité a changé entre-temps. Chaque enregistrement exige un seul motif budgétaire (160 caractères au maximum, sans données privées). Le journal, réservé aux administrateurs, reprend le motif pour chaque budget modifié, avec l’auteur et la date.

L’écran d’accueil affiche seulement le pourcentage du budget individuel consommé. Chaque alerte à 80 % indique les dates du cycle concerné et reste visible jusqu’à ce que son destinataire la marque comme lue, même après expiration et sans cycle en cours. Les administrateurs reçoivent séparément les alertes de l’enveloppe de l’entreprise, que chacun marque comme lues pour soi. Gaia ne déclenche qu’une alerte par seuil concerné et par cycle, sans envoyer d’e-mail.

**Initialiser le premier cycle.** Dans la console fournisseur, ouvrir **Crédits IA** pour l’espace et saisir les dates et l’enveloppe convenues ; aucun montant n’est attribué par défaut. L’opérateur peut aussi faire cet appel authentifié sur l’origine HTTPS de l’instance, avec le `PROVISION_SECRET` de cet espace. Avec `curl`, `jq` et Bash :

```sh
payload=$(jq -n --arg startsOn "${GAIA_CREDIT_STARTS_ON:?}" \
  --arg endsOn "${GAIA_CREDIT_ENDS_ON:?}" --argjson envelope "${GAIA_CREDIT_ENVELOPE:?}" \
  '{startsOn: $startsOn, endsOn: $endsOn, envelope: $envelope}') &&
curl --fail-with-body --header @- --header 'Content-Type: application/json' \
  --data "$payload" "${PUBLIC_ORIGIN:?}/api/credits/initialize" \
  <<<"Authorization: Bearer ${PROVISION_SECRET:?}"
```

Les dates `AAAA-MM-JJ` délimitent le cycle à minuit UTC : début inclus, fin exclue. Le premier cycle doit inclure la date courante et ne peut pas dépasser un mois à compter de sa date de début. La réponse contient `cycleId`. Rejouer exactement les mêmes paramètres renvoie le même identifiant ; des paramètres différents sont refusés. Mettre à jour le backend et le web ensemble. Sans cycle initialisé, aucune inférence payante ne peut être autorisée.

**Ajuster l’enveloppe.** Dans la console fournisseur, le niveau récurrent augmente immédiatement et diminue au prochain renouvellement. Un supplément ponctuel est ajouté immédiatement après un achat convenu hors application, sans changement du niveau récurrent, et expire à la prochaine échéance. Le fournisseur voit les deux enveloppes et doit indiquer un motif ; son identité de connexion figure au journal de l’entreprise. Une modification envoyée depuis un état devenu obsolète est refusée.

**Renouveler et préparer les budgets.** L’instance matérialise le renouvellement à la première opération de crédits après l’échéance prévue. La date mensuelle reste ancrée au jour prévu (dernier jour disponible dans les mois plus courts). Il n’y a ni report des crédits restants ou ponctuels ni cumul des allocations ou consommations. Dans **Administration → Crédits → Prochain cycle**, l’administrateur voit l’enveloppe et les budgets prévus, réduits proportionnellement par défaut si nécessaire. Il peut ajuster uniquement la répartition future, avec un motif, dans la limite de la prochaine enveloppe. Les alertes du nouveau cycle sont réarmées. Ni la console ni l’application d’entreprise ne facturent ou ne rechargent automatiquement les crédits.

**Imputer une étape IA côté serveur.** Le parcours [#33](https://github.com/hypersimple-ch/gaia/issues/33) appelle `creditsStore(database).startStep(userId)` avec l’identité effective avant chaque étape payante. Sans résultat, il ne démarre pas l’étape. Pour imputer une quantité strictement positive déjà pondérée, il appelle `recordUsage(step, { id, model, weightedCredits })` avec le cycle issu de `startStep`, un UUID stable par événement imputable et le nom configuré du modèle qui a exécuté l’étape. Réutiliser le même UUID et les mêmes données en cas de rejeu. Une remontée après expiration débite le solde du cycle qui a autorisé l’étape, jamais celui du cycle suivant. Le résultat indique les crédits débités (`charged`, plafonnés au solde de ce cycle) et l’épuisement de ce budget (`exhausted`). L’adaptateur du parcours décide quelles étapes sont imputables, traite le partiel et demande l’arrêt ; aucune route HTTP ne permet d’injecter de la consommation.

**Vérification ciblée** : après `pnpm --filter @gaia/backend build`, définir `TEST_DATABASE_URL` comme ci-dessous puis lancer `node --test --test-name-pattern='company envelope bounds|durable threshold notices|capped, deduplicated usage|usage completed after expiry|provider adjustments|next cycle applies|month-end renewals' apps/backend/test/admission.test.mjs`. Ces scénarios observent les refus, le journal, les budgets, les agrégats, les ajustements et le renouvellement via HTTP sur PostgreSQL, sans inférence payante. Pour la recette web, ouvrir **Crédits** dans un espace fictif, ajuster l’enveloppe depuis la console et répartir les budgets actuels et futurs ; vérifier le journal. Sur une session distincte de collaborateur, aucun montant en crédits ne doit être visible.

### Chat privé — recette de développement

Le chat et l’administration partagent la navigation de l’espace : **Rechercher**, **Nouvelle conversation**, puis l’historique privé du membre connecté. Sur petit écran, ouvrir **Navigation** pour retrouver ces commandes. La déconnexion se trouve sous l’adresse du compte, en bas de la navigation.
Les liens `/?new=1`, `/?search=1` et `/?thread=<id>` ouvrent respectivement un brouillon vide, la recherche ou une conversation du membre, sans créer de conversation à la lecture. L’historique regroupe les fils par date de modification (Europe/Zurich). Une recherche non vide peut afficher un extrait du message correspondant, y compris dans une autre variante ; la liste sans recherche n’affiche pas de contenu de message.

Le backend propriétaire d’AgentController stocke l’historique canonique dans PostgreSQL (`gaia_chat`, schéma géré par Mastra), isolé par membre. Le web reçoit des projections de cet historique en SSE ; fermer la page n’arrête pas la génération. L’arrêt explicite conserve les messages enregistrés et décompte l’usage attesté par le fournisseur. Si le fournisseur ne confirme pas l’usage d’un arrêt, Gaia ne facture pas une estimation. Le tarif de développement provisoire est d’un crédit par token d’entrée et deux par token de sortie. Un échec technique sans résultat terminé ne débite pas l’utilisateur.
Seul le domaine mémoire de Mastra est durable sur ce parcours sans outils, score, notifications ni observabilité. La suppression de l’historique et de ses variantes passe par les API de session et de mémoire Mastra, sans requête SQL dans leurs tables. Lors de l’arrêt, une réponse partielle doit être retrouvée dans le stockage canonique avant de publier le statut d’arrêt réussi ; l’usage confirmé reste imputé même si cette persistance échoue.

Les variantes [#34](https://github.com/hypersimple-ch/gaia/issues/34) utilisent les fils et signaux natifs Mastra : modifier ou régénérer conserve la variante précédente et clone seulement le préfixe du fil sélectionné. La sélection durable est indépendante de la navigation web ; après une interruption du backend, un run non terminé est affiché comme échoué et n'est pas relancé. Le client identifie chaque demande par un UUID stable pour éviter tout double démarrage en cas de rejeu. La recette ne déclenche pas d’écriture externe : les outils ne sont pas encore disponibles sur ce parcours.

Le seul modèle conversationnel actuellement activable est le tuple de développement autorisé dans [#22](https://github.com/hypersimple-ch/gaia/issues/22). Le tuple auxiliaire de développement distinct (`qwen/qwen3.8-flash-20260826`, `alibaba/us-east-1`) peut être approuvé séparément pour la condensation Mastra ; il n’est pas proposé au sélecteur conversationnel. Les routes clients restent désactivées. L’activation requiert `NODE_ENV=development` et `GAIA_DEV_OPENROUTER_KEY` (clé dédiée de développement, jamais une clé navigateur ni une variable du frontend). Ne pas l’activer sur une instance client. Le chat reste sans outils ni génération de titre payante. La recette déterministe utilise exclusivement un serveur HTTP fictif sur loopback dans `NODE_ENV=test`.
Le contrat de reçu du tuple de développement autorise également les identités de réponse exactes `deepseek/deepseek-v4.1-flash` et `qwen/qwen3.8-flash` pour leurs routes respectives ; toute autre identité est refusée. L’identité remontée et le modèle daté demandé sont conservés séparément.

Dans la console fournisseur, ouvrir **Catalogue IA** pour un espace. Les noms et descriptions visibles, le modèle par défaut, le coût relatif, l’ordre des secours conversationnels et l’approbation de la route de condensation sont propres à cet espace. Le fournisseur voit l’identité exacte et le tarif de chaque route autorisée pour l’environnement. L’approbation explicite enregistre une révision datée ; une modification concurrente du catalogue ou une modification de l’épingle de route depuis son affichage invalide la demande. Une réattribution ne modifie pas les réponses précédentes. Le sélecteur du collaborateur vaut pour les prochains messages de sa conversation ; chaque réponse affiche le modèle et conserve son moteur/version et le tarif utilisé.

**Contexte et secours (#38).** Au seuil de rappel de vingt messages, ou si la taille du contexte dépasse la limite de texte Gaia (128 Kio par requête d’inférence de développement), le backend résume le préfixe de la variante via `summarizeConversation` de Mastra, garde les échanges récents et injecte le résumé dans la seule inférence conversationnelle. Le résultat de condensation est consultable et attribué à son propre moteur et tarif ; l’historique complet reste canonique, sans mémoire de long terme. La condensation nécessite un budget et une approbation distincts, sans secours auxiliaire. Sans route admissible, le brouillon subsiste et l’incompatibilité est affichée. Le secours conversationnel, s’il existe, choisit au plus une autre route distincte approuvée dans l’ordre configuré, uniquement avant appel ou après le refus explicite du gateway attestant qu’il n’a trouvé aucun endpoint. Aucune reprise sur panne ambiguë, partiel ou effet externe possible. Il est signalé, conserve la préférence et est facturé au tarif réel plafonné. Sans autre route admissible, le sélecteur revient au défaut d’entreprise et le brouillon est conservé. Le catalogue réel de développement n’a actuellement qu’une route conversationnelle distincte ; le secours n’est donc exercé que par le serveur fictif. Aucun de ces tuples ou résultats ne vaut qualification du pilote.
Un refus certain avant inférence retire la tentative de l’historique canonique et du contexte ultérieur ; seul le brouillon reste. Une préférence retirée du catalogue reste affichée comme telle pour permettre au serveur de décider d’un secours, sans changer implicitement la préférence. Un arrêt pendant la condensation règle son reçu confirmé dans le cycle qui a autorisé cette étape. Après renouvellement, une exhaustion du cycle précédent ne peut interrompre une étape autorisée par le nouveau cycle.

**Activer le catalogue dans un espace de développement fictif.** Dans un worktree de développement distinct sans données client, après `pnpm install --frozen-lockfile`, démarrer le développement en précisant le slug réservé `catalogue-fictif` et en injectant la clé dédiée, uniquement après autorisation explicite de dépense :

```bash
(
  export GAIA_DEV_OPENROUTER_TENANT=catalogue-fictif
  read -r -s -p 'Clé OpenRouter de développement : ' GAIA_DEV_OPENROUTER_KEY
  printf '\n'
  export GAIA_DEV_OPENROUTER_KEY
  pnpm dev
)
```

Créer l’espace `catalogue-fictif` depuis la console. Attendre le backend de développement, puis ouvrir **Catalogue IA** sur cette ligne ; seul le modèle conversationnel de développement est disponible, avec une approbation séparée facultative pour la condensation. La clé n’est transmise qu’au conteneur backend de développement du slug demandé, jamais au web, à la console, à l’image ou à la composition de production. Elle n’est pas inscrite dans le fichier de l’espace. Après avoir accepté l’invitation fictive, initialiser un cycle depuis **Crédits IA**, attribuer un budget fictif puis ouvrir le chat ; utiliser uniquement des données fictives. Arrêter avec Ctrl-C et relancer sans les deux variables pour désactiver l’inférence. Sans autorisation de dépense, n’exécuter que les régressions locales avec serveur fictif.

Pour vérifier les règles du catalogue sans coût, compiler le backend et exécuter `node --test apps/backend/test/model-catalogue.test.mjs` avec `TEST_DATABASE_URL` jetable ; la suite vérifie les épingles et réattributions, l’inactivité client, la condensation native effectivement transmise, la conservation de l’historique après restart/variante/suppression, le secours certain, le non-secours ambigu ou auxiliaire, les brouillons et le débit plafonné. `GAIA_CATALOGUE_WEB_RECIPE=yes node --test apps/backend/test/model-catalogue.test.mjs` vérifie également les modèles, notices de condensation et secours, et le retour du sélecteur au défaut avec brouillon conservé dans un navigateur. `node --test apps/provider/test/catalogue-command.test.mjs` vérifie le contrôle de session et de CSRF du formulaire d’approbation. La recette `pnpm test:dev-docker` utilise une valeur de clé fictive sans effectuer d’appel d’inférence, pour vérifier l’activation limitée à un seul espace de développement.
Les régressions HTTP synthétiques couvrent aussi les reçus exacts/étrangers, le renouvellement pendant la génération et entre condensation et conversation, l’arrêt auxiliaire avec ou sans reçu et la présence du brouillon hors contexte. Les deux parcours Chromium du catalogue couvrent à la fois le collaborateur (préférence retirée, retour au défaut après refus, brouillon de budget préservé entre onglets) et le fournisseur (validation des champs, confirmations stables, actualisation et reprise après échec). Ils utilisent uniquement la base jetable, un backend fictif loopback et, pour la console fournisseur, un certificat TLS de test local généré par `openssl`.

Après compilation du backend, avec `TEST_DATABASE_URL` pointant vers un PostgreSQL jetable où le rôle peut créer des bases :

```sh
node --test --test-name-pattern='private chat|stopping one chat|incomplete technical failure' apps/backend/test/admission.test.mjs
GAIA_CHAT_WEB_RECIPE=yes node --test --test-name-pattern='web recipe:' apps/backend/test/admission.test.mjs
node --test apps/backend/test/chat-variants.test.mjs
GAIA_CHAT_WEB_RECIPE=yes node --test apps/backend/test/chat-variants.test.mjs
```

Scénario réel facultatif, exclusivement sur données fictives et avec une autorisation de dépense valide : vérifier la clé dédiée et le tuple avant activation ; lancer `GAIA_REAL_DEV_RECIPE=yes GAIA_DEV_OPENROUTER_KEY=… node --test --test-name-pattern='recipe: translate synthetic' apps/backend/test/admission.test.mjs` en injectant le secret depuis son stockage local protégé (ne jamais le copier dans un historique de commandes). Cette recette vérifie la traduction fictive, la réponse enregistrée et le débit observable. Elle ne qualifie pas le fournisseur pour le pilote.

<a id="console-locale-interactive"></a>

### Développement local : console, web et backend

Après `pnpm install --frozen-lockfile`, lancer `pnpm dev` directement. Dans le checkout principal, les réglages locaux manquants sont générés dans `.env` sans remplacer les valeurs existantes ; `.env.example` sert de référence sans secrets. Les surcharges ponctuelles du shell (par exemple `PORT=3199`) ne modifient pas les valeurs enregistrées. `pnpm local:init` reste disponible pour préparer la configuration sans démarrer le développement.

**Lancer `pnpm dev` depuis la racine.** Avec Docker en marche, la commande prépare l’image locale et démarre la console fournisseur ([localhost:3100](http://localhost:3100) par défaut dans le checkout principal). Utiliser `GAIA_PROVIDER_EMAIL` et `GAIA_PROVIDER_PASSWORD` du fichier d’identifiants indiqué au démarrage (`.env` dans le checkout principal). La console recharge ses pages, composants et styles ; une modification du serveur Node ou de son code d’initialisation redémarre son processus. Les secrets de la console ne sont pas transmis aux services des espaces.

Dans un terminal interactif avec **Zellij ≥ 0.46.1**, utiliser **← / →** en mode normal pour changer d’onglet. **Vue d’ensemble** affiche le démarrage et les états Docker, dont celui du proxy HTTPS Caddy. **Console fournisseur** sépare les journaux du frontend Next.js et du backend en deux panneaux. Chaque espace a aussi son onglet, avec un panneau **Frontend** et un panneau **Backend**. Le premier espace découvert est sélectionné automatiquement ; les suivants s’ouvrent en arrière-plan. Appuyer sur **c** pour afficher les identifiants de la console, puis sur **Échap** pour les masquer. `GAIA_DEV_VIEW=plain pnpm dev` conserve les flux simples, également utilisés sans Zellij compatible, hors terminal interactif, en CI ou dans une session Zellij existante.

Pour passer à cette version depuis une installation existante, garder le `.env`, l’origine, l’adresse d’écoute, l’inventaire SQLite et sa clé `GAIA_PROVIDER_STATE_KEY`, ainsi que l’état du provisionneur et la CA locale. Une nouvelle installation utilise `.gaia-local/`, ignoré par Git ; un checkout principal déjà configuré sans `GAIA_LOCAL_STATE_DIR` conserve l’ancien emplacement `~/.local/state/gaia-local`. Ne pas générer une nouvelle clé pour un inventaire existant.

Ouvrir l’URL HTTPS de l’espace. Au démarrage, les espaces locaux déjà provisionnés sont remis en service, même après un arrêt manuel ou incomplet. Les conteneurs de développement abandonnés sont remplacés par leur version de référence si leur composition et l’absence de session active sont vérifiées. Le frontend Next.js recharge les pages et le backend redémarre sur modification de ses sources TypeScript. La commande suit aussi les espaces provisionnés pendant la session. Si l’inventaire est vide, ouvrir la console pour créer le premier espace ; sa création attend la fin de la construction initiale de l’image. En dehors d’un worktree lié, `BACKEND_URL` dans l’environnement permet au frontend autonome de démarrer en l’absence d’espace actif.

**Images et données.** À l’entrée en développement, le backend applique ses migrations sur la base locale existante. Le backend et le web servent les sources de ce checkout, modifications non commitées comprises. À l’arrêt, les observateurs remettent ces services sur les images de référence construites au lancement, puis le superviseur arrête les services des espaces en ligne. Les volumes, les secrets et les origines sont conservés. Relancer `pnpm dev` pour intégrer une nouvelle migration ou des dépendances modifiées à la version de référence. Ne pas utiliser sur un espace de production.

**Worktrees liés.** Après installation des dépendances, lancer `pnpm dev` sans créer de `.env`. `pnpm dev` et `pnpm local:init` utilisent le profil privé `.gaia-local/worktree/` de ce checkout, indépendamment de son `.env`. Ne pas copier le `.env` d’un autre checkout. Chaque profil a son inventaire, ses identifiants, sa CA et un nom d’hôte `*.wt-<id>.localhost` distinct. Le lancement affiche l’origine effective et le chemin de `provider.env`. Si le port choisi est occupé, un autre port disponible est sélectionné. Deux worktrees peuvent tourner simultanément, même avec le même slug ; un nouveau worktree ne contient aucun espace. Conserver `provider.env` avec l’inventaire : si sa clé est perdue ou incorrecte et que les données chiffrées ne peuvent plus être lues, le démarrage échoue au lieu de remplacer la clé ou d’annoncer une console prête.

**Relancer le même checkout.** `pnpm dev` affiche la session en cours (chemin, PID, console et espaces en ligne) avant de proposer son remplacement. Entrée, `n` ou `Ctrl-C` laissent la session intacte. Sans terminal interactif, le doublon sort avec le code `75`. Pour demander explicitement le remplacement depuis un script : `pnpm dev --restart`. Le nouveau lancement attend la fin du nettoyage ; il ne tue pas le processus qui écoute sur un port.

Si une ancienne console utilise encore le même inventaire SQLite, arrêter cette console avant de relancer `pnpm dev`. Changer le port ne libère pas le verrou SQLite ; ne pas supprimer l’inventaire ni sa clé.

Utiliser `Ctrl-C` (mode normal dans Zellij) ou `/skill:stop-dev` pour arrêter le développement de ce checkout. Fermer ou détacher la vue Zellij arrête aussi son superviseur. Les URL de ses espaces ne répondent plus ; les autres worktrees restent en ligne. Au prochain lancement, les espaces locaux provisionnés de ce seul checkout sont remis en service, même si `.gaia-local/dev-resume.json` ne les mentionne pas. La console et les espaces ne sont annoncés disponibles qu’après confirmation de leur démarrage respectif.

**Recette Docker de `pnpm dev`.** Lancer `pnpm test:dev-docker` depuis la racine après avoir installé les dépendances. Ce test d’intégration est volontairement séparé de `pnpm test` : il exige Git, un daemon Docker local avec réseau fonctionnel (contexte `default` ou `DOCKER_HOST` pointant vers un socket Unix), l’accès nécessaire aux étapes de construction des images, ainsi que des ports de boucle locale et des sous-réseaux Docker disponibles pour trois compositions. Il clone le commit courant dans un dépôt temporaire doté d’un worktree lié, crée des identifiants et espaces jetables, vérifie les deux consoles et les réponses HTTPS pendant la reprise et l’arrêt, puis supprime exclusivement ses compositions et volumes. Les caches d’images Docker restent disponibles. Pour rejouer la recette sur une révision locale antérieure : `GAIA_DEV_ACCEPTANCE_REF=<commit> pnpm test:dev-docker`.

La console reste au thème Gaia, indépendamment de l’apparence des espaces clients. Elle reprend le tour 10 de l’interface, décrit dans la [section Console fournisseur du guide complet](.impeccable/design-full.md#console-fournisseur) ; le serveur fournit lui-même le logo et les polices Geist/Outfit, sans CDN.

### Exploiter la console fournisseur

Utiliser un navigateur qui prend en charge les commandes déclaratives de `<dialog>` (`command` et `commandfor`), par exemple Chrome 135 ou plus récent.

Sur le contrôleur, installer les dépendances (`pnpm install --frozen-lockfile`) et construire la console avec `pnpm --filter @gaia/provider build`. Le build ne nécessite aucun secret fournisseur. Configurer l’adaptateur d’infrastructure décrit dans [`infra/README.md`](infra/README.md) et injecter les variables ci-dessous dans l’environnement du service, puis lancer `pnpm --filter @gaia/provider start`. L’image des espaces clients ne contient pas la console fournisseur.

| Variable | Valeur |
| --- | --- |
| `GAIA_PROVIDER_ORIGIN` | Origine publique exacte de la console derrière un reverse proxy HTTPS. HTTP réservé au loopback local. |
| `GAIA_PROVIDER_HOST`, `PORT` | Adresse et port d’écoute (par défaut `127.0.0.1:3100`). |
| `GAIA_PROVIDER_EMAIL`, `GAIA_PROVIDER_PASSWORD` | Identifiants du super administrateur ; secret d’au moins 24 caractères, injecté hors du dépôt. |
| `GAIA_PROVIDER_STATE_DIR` | Chemin absolu d’un répertoire `0700` persistant, utilisé par un seul processus. |
| `GAIA_PROVIDER_STATE_KEY` | Clé de 32 octets en hexadécimal (`openssl rand -hex 32`). La générer une seule fois et la conserver hors de l’inventaire. |
| `NODE_EXTRA_CA_CERTS` | Si le provisionneur utilise une CA privée, chemin du certificat de cette CA, défini avant le démarrage de Node. |

Se connecter en deux étapes, comme dans les espaces clients, avec les identifiants et la session propres au fournisseur. « Tous » affiche l’inventaire SQLite en plaçant en tête les espaces qui demandent une intervention. « À traiter » n’affiche que ces espaces. Le filtre est inscrit dans l’URL et se retrouve en revenant par l’historique. À côté de l’heure du dernier relevé, le bouton à flèche circulaire (nom accessible « Actualiser le suivi ») relit l’inventaire sans changer le filtre et efface l’éventuel avis d’erreur de reprise. Pendant l’attente, un indicateur de chargement remplace la flèche sans déplacer le bouton, dont l’activation est bloquée. Ces commandes ne rechargent pas la page. « Nouvel espace » demande l’identifiant, l’apparence et l’adresse e-mail du premier administrateur, puis lance le provisionneur configuré.
Resélectionner l’onglet courant « Nouvel espace » conserve le brouillon ; le lien reste ouvrable dans un autre onglet.

L’inventaire reprend le tableau « Membres » : le suivi et les actions figurent sous le nom de chaque espace lorsque la largeur disponible est inférieure à 46 rem. « Afficher le lien » est une action directe ; les commandes secondaires se trouvent dans « Autres actions » à droite de la ligne.

Si le déploiement n’est pas confirmé, vérifier d’abord dans l’outil d’exploitation que l’instance du bon espace existe et répond. Dans l’inventaire, choisir « Renseigner le déploiement vérifié… ». Le dialogue rappelle le nom de l’espace. Y saisir le secret de provisionnement de **cette instance** et, si elle est demandée, son origine HTTPS sans barre oblique finale.

Si l’instance est déjà connue et que l’invitation reste en préparation, choisir « Reprendre l’invitation ». Si le secret enregistré est incorrect, choisir « Corriger le secret de provisionnement… » dans le menu de la ligne : le dialogue ne redemande pas l’origine. Annuler efface la saisie sans modifier le suivi. Ne pas recréer l’espace ni journaliser le secret.

Quand le lien est prêt, « Afficher le lien » récupère le lien et son destinataire à la demande. Le lien reste copiable au clavier. Le transmettre **uniquement à l’adresse indiquée**, par le canal convenu ; Gaia n’envoie pas d’e-mail automatiquement. Après l’envoi, choisir « Confirmer la transmission ». L’affichage et la copie ne changent pas le suivi. La fermeture du dialogue ou le départ de l’inventaire efface les informations affichées ; revenir par l’historique ne les rétablit pas.

Pour activer l’accès, ouvrir le lien : l’écran « Bienvenue » vérifie l’invitation et affiche son adresse en lecture seule. Saisir deux fois le même mot de passe (8 à 128 caractères) ; chaque champ peut être affiché ou masqué séparément. Une erreur de saisie ne consomme pas l’invitation. Un lien invalide, remplacé, expiré ou déjà utilisé n’affiche pas d’adresse.

Avant acceptation, le fournisseur peut **renouveler** le lien pour la même adresse ou **corriger l’adresse e-mail** depuis l’inventaire. Dans les deux cas, seul le nouveau lien fonctionne. Transmettre ce lien à l’adresse indiquée sur l’écran de remise. Après activation, aucune de ces actions ne peut modifier le compte.
Si la correction échoue mais reste possible, l’adresse saisie reste dans le dialogue pour permettre un nouvel essai. Un renouvellement refusé par l’espace ne propose pas de nouvel essai.

Au clavier, ouvrir « Autres actions » avec Entrée, parcourir les options avec ↑ et ↓, puis valider avec Entrée. Échap ferme le menu et rend le focus à « Autres actions ».

Pour se connecter, saisir une adresse e-mail complète puis le mot de passe. Le premier écran vérifie le format localement : `camille@menuiserie` doit être corrigé avant de continuer. « Modifier » ramène à l’adresse sans conserver le mot de passe. L’adresse n’est pas ajoutée à l’URL et le compte n’est vérifié qu’à la soumission du mot de passe.

**Modifier l’apparence** change le nom affiché, le logo et la couleur principale d’un espace existant. La couleur enregistrée teinte le haut du dégradé et l’ombre des panneaux sans modifier le fond neutre, le blanc des panneaux ni les couleurs d’erreur. Les libellés, les contours et le focus gardent leur contraste, même avec une couleur très claire. Les espaces existants reprennent leur couleur sans nouveau réglage ni migration. La console fournisseur reste au bleu nuit Gaia (`#263E6C`), même lorsque le formulaire affiche la couleur d’un client.

L’aperçu montre les valeurs enregistrées, pas les saisies en cours. La console ne charge pas le logo de l’espace dans l’aperçu.

L’identifiant, l’origine, l’invitation, les sessions, les arrondis et la charte documentaire restent inchangés.

**Vérifier l’apparence** apparaît dans « À traiter » si le dernier changement n’a pas été confirmé. Ouvrir le formulaire compare les valeurs renvoyées par l’espace à la demande enregistrée, sans envoyer de modification. Le signalement disparaît si les valeurs correspondent.

Pour mettre à jour un espace déjà provisionné depuis une version qui exposait le rayon, mettre à jour le backend et le web avec la console fournisseur pendant la même intervention. Le backend retire l’ancienne colonne au démarrage ; la console conserve les opérations en attente, sans le rayon. `pnpm local:update-web` seul ne suffit pas à cette mise à jour.

La nouvelle interface d’invitation nécessite le backend qui fournit `POST /api/invitations/preview`. Mettre à jour le backend avant le web ou déployer les deux ensemble ; aucune migration n’est nécessaire pour cette route.

Le serveur vérifie l’origine publique, les identifiants et la configuration SQLite avant d’écouter. Si deux consoles doivent tourner en parallèle, leur donner des noms d’hôte distincts : les cookies ne sont pas isolés par port. Les pages et les réponses API du fournisseur ne sont pas mises en cache ; les scripts des pages requièrent un nonce propre à chaque réponse. En production, Next.js sert les ressources de build avec un cache immuable. Les deux applications préchargent les polices locales Geist et Outfit sous des URL versionnées ; une police reçue trop tard ne remplace pas la police de repli déjà affichée. Les formulaires d’opération exigent la même origine, une session valide et son jeton CSRF ; leur corps est limité à 16 Kio (32 Kio pour la création).

### Aperçu jetable d’un espace

Après `pnpm install --frozen-lockfile`, lancer `pnpm preview:tenant` avec Docker local en marche. La commande construit l’espace à partir du checkout courant, modifications non commitées comprises, sans `.env` ni console fournisseur. Elle affiche l’URL HTTPS de connexion lorsqu’elle est prête et, dans un terminal graphique, l’ouvre dans un nouveau Chromium sans profil personnel. Le navigateur fourni par Playwright est téléchargé automatiquement si nécessaire. En cas d’absence ou d’échec d’interface graphique, utiliser l’URL et l’option Chromium de confiance affichées (limitée à la clé du certificat de cet aperçu), dans un contexte navigateur vierge ; la CA locale est également indiquée.

Pour accéder à une invitation en attente, lancer `pnpm preview:tenant --fixture pending-invitation`. L’aperçu fournit le véritable lien d’invitation à une identité fictive (`ada@example.test`), sans accès actif avant acceptation ni envoi d’e-mail.

Chaque lancement a ses propres données, secrets et origine. `Ctrl-C` arrête cet aperçu et supprime ses ressources sans toucher aux autres aperçus ni à `pnpm dev`. Pour la régression Docker et navigateur : `pnpm test:preview-docker`.

`pnpm preview:tenant --fixture signed-in-admin` prépare une entreprise fictive et ouvre directement `/administration` avec `admin@example.test`, sans activation manuelle. En mode non interactif, la commande indique le chemin d’un état de session Playwright privé : lancer Chromium avec l’option de confiance affichée, créer un contexte avec `browser.newContext({ storageState: cheminIndiqué })`, puis ouvrir l’URL annoncée. Ne pas partager ce fichier ; il est supprimé avec l’aperçu.

### Recette locale, données fictives

Prérequis : Node.js 22.18+ ou 24, pnpm 12.9.1, Docker avec Compose v2, Google Chrome 135+ installé, `curl`, OpenSSL et `flock`. `recette-alpe.localhost` et `recette-jura.localhost` doivent se résoudre en loopback. Depuis la racine :

```sh
pnpm install --frozen-lockfile
docker build -f infra/Dockerfile -t "${GAIA_LOCAL_IMAGE:-gaia-tenant:local}" .
pnpm replay
```

`pnpm replay` construit la console fournisseur et la démarre sur loopback avec un inventaire jetable. Pour utiliser une image client dédiée, exporter `GAIA_LOCAL_IMAGE` avant de construire l’image et de lancer la recette. `GAIA_REPLAY_PORT` change le port de la console si nécessaire.

Prévoir quatre sous-réseaux Docker disponibles simultanément : deux par espace. Si Docker refuse d’allouer un sous-réseau, consulter la [procédure de rétablissement de capacité et de qualification de la reprise](infra/README.md#refus-dallocation-de-réseau-docker). Ne pas supprimer les réseaux d’autres projets ou d’espaces simplement arrêtés.

À 390 et 1366 px, la recette soumet puis corrige des champs invalides dans « Nouvel espace » et « Apparence ». Elle contrôle l’association entre chaque erreur et son champ ainsi que la position des commandes. Pour l’apparence, elle retarde aussi les réponses de vérification et d’enregistrement afin de contrôler le focus et l’absence de doubles envois.

Le scénario crée deux espaces fictifs. Il simule une réponse de déploiement perdue pour l’un et un secret incorrect pour l’autre. Avec `inspect`, il récupère les informations des instances existantes et vérifie les deux reprises depuis l’inventaire, sans redéploiement. Il vérifie le focus initial et son retour au déclencheur, l’annulation sans envoi, l’effacement du secret et la préparation de l’invitation après confirmation.

La recette vérifie aussi l’affichage à la demande, la copie et l’effacement du lien d’invitation au retour par l’historique. Le clavier reste dans le dialogue puis revient au déclencheur ; le renouvellement en cours ne peut pas être fermé ou soumis à nouveau pendant l’attente. Le scénario vérifie aussi la reprise d’une correction refusée, l’invalidation des liens remplacés et la confirmation de la transmission.

Dans le tableau Membres, Échap ferme le dialogue « Modifier les droits » et rend le focus au bouton du membre concerné, pas à sa ligne.

Dans l’onglet Crédits sans cycle actif, la recette retarde une réponse `502` et vérifie que les dernières données restent visibles. Elle utilise « Réessayer » après l’erreur ; elle n’attend pas de bouton d’actualisation pendant le rechargement automatique.

À 320 pixels de large, la recette laisse la notification d’erreur de connexion entrer à l’écran. Elle exige que le texte et le bouton de fermeture soient visibles sans se recouvrir, avec une cible d’au moins 44 × 44 pixels.

Le scénario compare la connexion en deux étapes de la console et des espaces clients. Il active les deux accès à la même adresse avec des mots de passe distincts, change l’apparence des Alpes et vérifie l’isolation des trois sessions en déconnectant le fournisseur et chacun des deux espaces. La recette couvre aussi l’accès sur écran large et étroit, les commandes au clavier et le chargement des ressources sous CSP. Dans Chrome, elle vérifie les polices effectivement rendues et leur réutilisation sans transfert réseau après une navigation complète dans les deux applications. Elle retarde aussi les polices pour vérifier le repli et contrôle que le filtre et l’actualisation ne demandent ni document ni police. Le [scénario navigateur](scripts/recette.mjs) tourne dans une session Chrome sans interface ; le lanceur supprime ses propres instances locales et son inventaire à la sortie.

**Rejouer le parcours nominal avec Playwright CLI.** Après les mêmes étapes d’installation et de construction de l’image, depuis la racine :

```sh
pnpm replay:cli
```

Cette commande réutilise le lanceur jetable de `pnpm replay`, avec le provisionneur local normal, sans les pannes simulées. Elle ouvre Chrome en profil vierge avec `pnpm exec playwright cli`, se connecte à la console puis exécute le [parcours CLI](scripts/recette-cli.mjs) via `run-code --filename`. Pour chacun des [deux espaces fictifs](scripts/recette-tenants.json), le parcours vérifie que le logo et la couleur correspondent aux réglages du fournisseur et que les boutons d’invitation gardent les arrondis du thème Gaia. Les invitations sont acceptées à la même adresse avec des mots de passe distincts. Déconnecter le Jura ne doit déconnecter ni les Alpes ni le fournisseur.

Pour rejouer seulement le parcours transversal des crédits après le provisionnement des deux espaces fictifs : `GAIA_REPLAY_CREDITS_ONLY=1 pnpm replay:cli`. Le scénario fixe un budget actuel, programme une baisse récurrente, crédite un achat ponctuel depuis la console et modifie la répartition du prochain cycle depuis l’administration de l’entreprise. Il vérifie que le budget courant est conservé et le supplément exclu de la future enveloppe.

Les deux recettes rejouent aussi l’administration : annuler une invitation à une adresse erronée, inviter à l’adresse corrigée, remplacer le lien, modifier les droits avant acceptation, puis nommer l’utilisateur activé administrateur. Elles vérifient les liens invalidés sur l’écran d’acceptation, l’autorisation designer sans accès d’administration, la protection du dernier administrateur, la prise d’effet et le retrait du rôle sans reconnexion, et l’absence de ces événements dans le journal de l’autre espace.
La recette retient également les premières réponses des onglets Administration, puis les libère dans le désordre. Elle vérifie le maintien du cadre, le titre et la sélection pendant l’attente, la concordance avec l’historique et le rechargement direct, ainsi que l’absence d’animation en mouvement réduit. Le glissement du soulignement, la pulsation et le fondu restent à apprécier visuellement, sans chronométrage automatisé.

`OK (Playwright CLI)` s’affiche après le nettoyage. Si la fermeture de la session CLI échoue, la commande le signale et renvoie un code non nul, mais tente quand même de réinitialiser les deux instances. `GAIA_LOCAL_IMAGE` et `GAIA_REPLAY_PORT` s’appliquent également à ce mode. La recette de régression CI reste `pnpm replay`.

Pour lancer uniquement Next.js, sans surveiller ni modifier les espaces locaux, utiliser `pnpm --filter @gaia/web dev` depuis la racine. Configurer `BACKEND_URL` pour joindre le backend voulu.

**Tests backend isolés.** Après `pnpm install --frozen-lockfile`, avec Docker local démarré, `pnpm test:backend` construit les sources et leurs dépendances puis exécute toutes les suites backend sur PostgreSQL 17 jetable. `pnpm test:backend admission` ou `pnpm test:backend google-login` sélectionne exactement une suite. Aucune configuration `.env` ni base de développement n'est nécessaire ; le conteneur et son volume sont supprimés à la fin, y compris après échec ou interruption. `pnpm test:backend-command` vérifie ce contrat dans un clone temporaire du commit courant.

Les régressions HTTP utilisent un serveur PostgreSQL jetable. Le rôle indiqué par `TEST_DATABASE_URL` doit pouvoir créer des bases ; la suite crée puis supprime ses propres bases de test.

```sh
pnpm build
TEST_DATABASE_URL=postgresql://utilisateur:motdepasse@localhost:5432/postgres pnpm test
```

**Vérification du design.** `pnpm check:design` compare le code d’interface du paquet `@gaia/ui`, de l’application et de la console fournisseur avec l’en-tête de `DESIGN.md`, sans compilation, navigateur, base ni réseau. Chaque écart est une ligne « fichier:ligne [règle] » suivie du nombre d’écarts par règle. Elle avertit sans échouer ; `--strict` la fait échouer dès le premier écart. Elle accepte la racine à inspecter (par défaut, celle du dépôt). Une référence `var(--x)` est acceptée (la propriété est vérifiée là où elle est définie), mais sa valeur de secours (`var(--x, 12px)`) est vérifiée comme une valeur écrite. Règles :

- `import` : un import direct de `react-aria-components` hors de `@gaia/ui`.
- `couleur` : une couleur absente de la palette (`colors`), dans une feuille de style ou dans le style d’un composant (attributs `fill`, `stroke`… du SVG, objet `style`), mais pas dans le texte affiché, quelle que soit sa notation (hexadécimal, nom, `rgb()`, `hsl()`, `oklch()`…). La transparence, les mots-clés (`transparent`, `currentColor`…), les couleurs système et les propriétés du thème de l’apparence de l’espace sont acceptés. Une valeur qui ne se calcule pas sans affichage (`var()` dans une fonction de couleur, `display-p3`…) n’est pas signalée.
- `accent` : nuit écrit en dur, ailleurs qu’en valeur de secours de `--gaia-accent` : il resterait nuit pour chaque client.
- `rayon` : un rayon (`border-radius`, ses variantes, ou une propriété personnalisée dont le nom contient `radius`) absent de `rounded`, rayons de repli compris, pour chaque partie d’un rayon à plusieurs valeurs. `0`, `50%`, les mots-clés et les références `var()` sont acceptés ; une valeur qui dépend de l’affichage (`calc()`, `em`) n’est pas signalée.
- `taille` : une taille de texte (`font-size`, ou la taille du raccourci `font`) absente de l’échelle `typography` (`fontSize` de chaque style). Les mots-clés et les références `var()` sont acceptés ; une taille relative (`em`, `%`) ou calculée n’est pas signalée.
- `ombre` : une ombre (`box-shadow`, `text-shadow`, `drop-shadow()`) autre que `none` (ou un mot-clé comme `inherit`) dans l’application ou la console fournisseur. `@gaia/ui` peut définir des ombres ; leurs couleurs restent vérifiées.
- `style` : un objet `style={{…}}` écrit dans un composant, même dans une condition (`open ? {…} : undefined`). Le thème de l’apparence de l’espace (`style={theme}`, ou ses propriétés `--gaia-…`) est accepté.
- `exception` : une valeur de la liste `exceptions` de `DESIGN.md` qui ne couvre plus aucun écart (voir ci-dessous).

Les valeurs arbitraires de Tailwind écrites à la main (`bg-[…]`, `text-[…]`, `border-[…]`, `rounded-[…]`, `shadow-[…]`, dans les classes d’un composant ou un `@apply`) suivent les mêmes règles `couleur`, `accent`, `rayon`, `taille` et `ombre`.

**Exceptions.** Un écart admis s’inscrit seulement dans la liste `exceptions` de l’en-tête de `DESIGN.md` (`fichier`, `valeurs`, `raison`) : il exempte ces valeurs, écrites comme dans le code (la casse et les espaces ne comptent pas), dans ce fichier, de toutes les règles. Aucun commentaire dans le code ne fait taire un écart. Une valeur d’exception qui ne couvre plus rien est signalée (`exception`), et une exception mal formée fait échouer la commande. Une exception qui donne `selecteur` au lieu de `fichier` appartient à la vérification à l’écran : celle-ci ne s’en sert pas, mais échoue aussi si elle est mal formée.

**Vérification du design à l’écran.** `pnpm check:design:screen` démarre l’application dans un espace d’entreprise jetable, préparé comme les aperçus isolés (Docker est nécessaire), ouvre chaque écran de l’application hors du chat privé dans chacun de ses états, dans Chromium, à 390 px et à 1366 px de large, sous cinq apparences de l’espace fictives, et une seconde fois sous *Gaia par défaut* en couleurs forcées, puis retire tout ce qu’elle a démarré, même après un échec ou Ctrl-C. Pour chaque élément désigné par les sélecteurs d’une fiche de `components`, elle compare le style calculé à chaque propriété de la fiche. Elle mesure aussi le contraste des textes, des contrôles, des indicateurs de sélection et de focus, et ce qui distingue l’action principale de l’action destructive et un contrôle désactivé du même contrôle actif ; elle signale une erreur sans phrase, un débordement ou un texte coupé à 390 px, un logo de l’espace illisible, déformé, trop grand ou en échec, et un bouton ou un champ sans contour en couleurs forcées. Chaque écart est une ligne « écran (état, apparence, largeur) fiche [règle] », avec la valeur trouvée et la valeur attendue, suivie du nombre d’écarts par règle. Elle avertit sans échouer ; `--strict` la fait échouer dès le premier écart. Elle enregistre une capture de chaque écran ouvert dans `captures/design-ecran/` (ignoré par Git, vidé à chaque passage), nommée écran, état (et sa variante), apparence (et couleurs forcées) et largeur (`connexion_repos_gaia-par-defaut_390px.png`, `administration-credits_attente-cycle-courant_jaune_1366px.png`, `invitation_repos_gaia-par-defaut_couleurs-forcees_1366px.png`), et indique ce dossier à la fin.

**Écrans et états** (`scripts/check-design/screens.mjs`, une seule liste : ajouter un écran, c’est y ajouter une entrée). Écrans : connexion, invitation, et les trois onglets de l’administration (utilisateurs, crédits, journal). États : repos, chargement, attente, erreur sous un champ, vide, réussite, accès retiré, dialogue ouvert, menu ouvert. Chaque écran dit, pour chacun des neuf états, comment l’atteindre ou pourquoi il ne peut pas le prendre ; la commande affiche ce tableau à la fin, et refuse de démarrer si un écran oublie un état. L’espace est préparé une fois par ses interfaces habituelles : l’administrateur `admin@example.test` connecté, la connexion Google activée, un cycle de crédits où il a un budget, une invitation en attente pour `ada@example.test` (aucun e-mail n’est envoyé). Un état s’atteint par l’adresse de l’écran et les gestes d’un utilisateur ; le chargement et l’attente sont figés en retenant dans le navigateur la réponse du serveur, inspectés pendant qu’elle est retenue. Ce que l’espace préparé ne donne pas de lui-même (une liste vide, un accès retiré, une action réussie) est répondu par le navigateur à partir des données de l’espace. Aucun état ne modifie l’espace : toute autre requête qui le pourrait est refusée et fait échouer la commande, de sorte que l’ordre des états ne compte pas. Un écran ou un état qui n’est pas atteint (ou dont la requête retenue n’a pas été faite) fait échouer la commande dans tous les modes, en nommant l’écran et l’état.

**Apparences fictives** (`scripts/check-design/apparences.mjs`) : *Gaia par défaut* (nuit `#263E6C`, sans logo), *Jaune* (`#F2C94C`, logo en large bannière), *Presque noir* (`#111111`, logo carré), *Rouge* (`#D0453B`, logo blanc sur fond transparent) et *Gris* (`#8A8A8A`, adresse de logo en échec, nom « Fiduciaire et Gérance du Léman SA »). Entre deux passages, l’apparence de l’espace jetable change par l’interface de marque qu’utilise la console fournisseur (`PATCH /api/branding`). Un écran n’est vérifié que s’il affiche le nouveau nom, le nouveau logo (chargé, ou en échec pour *Gris*) et la nouvelle couleur primaire ; sinon la commande échoue. Les logos sont servis par la commande elle-même, qui intercepte les requêtes du navigateur vers leur adresse fictive (`https://logos.invalid/…`, réponse 404 pour *Gris*) ; toute autre requête hors de l’espace est refusée et fait échouer la commande : rien ne sort de la machine.

Dans les fiches, `{colors.nuit}` désigne la couleur primaire de l’espace affiché, et `{colors.nuit-doux}` la teinte pâle que le module d’apparence en tire (`brandShades`, dans `packages/provisioning`) ; les autres couleurs de la palette restent littérales. Règles :

- `fond`, `texte` : la couleur de fond (`backgroundColor`) et celle du texte (`textColor`), opaques et égales au jeton.
- `rayon` : le rayon (`rounded`), comparé au jeton principal tel qu’il est dessiné : sur un contrôle, tout rayon d’au moins la moitié de la hauteur vaut le jeton de 999 px. Les rayons de repli ne servent pas : Chromium dessine les angles continus.
- `typographie` : la police (la première de la liste), la taille, la graisse, l’interligne et l’interlettrage du style de `typography`.
- `hauteur`, `largeur`, `dimensions` (`size`) : la boîte de l’élément, bordure comprise ; `hauteur-min` : sa hauteur minimale ; `marge-interne` : son `padding`.
- `apparence` : sous une autre apparence que *Gaia par défaut*, une couleur rendue, opaque, égale à nuit ou à nuit-doux (fond, dégradé, texte, contour, contour extérieur, soulignement, ombre, remplissage ou trait SVG, y compris ceux des pseudo-éléments `::before` et `::after`). Une couleur de texte n’est vérifiée que sur l’élément dont le texte propre l’affiche.
- `sans-fiche` : un élément interactif (rôle bouton, lien, champ de texte, case à cocher, onglet, élément de menu, liste déroulante ou interrupteur) qu’aucun sélecteur ni aucune exception ne désigne. Les blocs de mise en page et de texte sans fiche sont ignorés.

Contraste et distinction, sur tous les éléments, avec ou sans fiche, aux rapports de contraste de WCAG (jamais arrondis vers le haut : 4,499:1 s’écrit 4,49:1) :

- `contraste-texte` : un texte sous 4,5:1 contre son fond. Le fond est celui de l’ancêtre peint le plus proche, transparences et opacités composées jusqu’au blanc de la page ; sur un dégradé, la couleur la moins favorable compte ; sur une image, rien n’est mesuré. La valeur d’un champ et, s’il est vide, son texte indicatif sont des textes.
- `contraste-controle` : un élément interactif dont la marque la plus nette (fond, contour, contour extérieur ou anneau, le sien ou celui de ce qu’il contient) reste sous 3:1 contre ce qui est derrière lui. Un contrôle qui ne peint rien de distinct de son fond (lien, bouton sans fond, ombre portée seule) se reconnaît à son texte : il n’est pas signalé. Un contrôle masqué visuellement (case à cocher de React Aria) est mesuré sur son libellé.
- `contraste-selection` : un élément sélectionné, coché, pressé ou courant (`aria-selected`, `aria-checked`, `aria-pressed`, `aria-current`, `:checked`, `data-selected`) dont la marque la plus nette reste sous 3:1 ; ses pseudo-éléments, ce qu’il contient et les pseudo-éléments de son parent (le trait qui glisse sous l’onglet courant) comptent. Une icône de la couleur du texte ne compte pas : elle suit le texte. Un contrôle sélectionné n’est jugé que par cette règle.
- `contraste-focus` : avec le focus du clavier sur l’élément, la marque la plus nette de ce qui change (sur lui, ce qu’il contient ou ses ancêtres) reste sous 3:1, ou rien ne change. Avant chaque focus, une touche Tab est annoncée au document, comme le ferait le clavier : React Aria n’affiche son anneau (`data-focus-visible`) qu’après une touche. Chaque contrôle est vu au repos pendant que le focus est ailleurs (une fenêtre modale reprend le focus qu’elle perd). Les transitions sont coupées le temps de la mesure ; le focus est ensuite remis où il était.
- `distinction-destructive` : le fond d’une action principale (fiches `button-primary…`) à moins de 1,5:1 du fond de la fiche `button-destructive`, pris dans la fiche tant que l’action destructive est `prevue`. Le nuit de *Gaia par défaut* contre l’obsidienne (1,79:1) n’est pas signalé ; le *Presque noir* l’est.
- `distinction-desactive` : un contrôle désactivé dont le changement le plus net avec le même contrôle actif, sous la même apparence, reste sous 1,5:1. Le contrôle actif est mesuré en retirant un instant `disabled`, `aria-disabled` et `data-disabled`, remis ensuite tels quels. Une action en attente (`data-pending`), qui le dit par son libellé, n’est pas mesurée.

Chaque écart de contraste nomme les deux couleurs, le rapport trouvé et le rapport attendu. Un contrôle désactivé, ce qu’il contient, un élément exempté et ce qu’il contient, et ce qui est hors d’atteinte (`inert`, `aria-hidden`, comme le dessous d’une fenêtre modale) ne sont pas mesurés.

Erreurs, débordement et couleurs forcées :

- `erreur-sans-phrase` : un champ marqué invalide (`aria-invalid`) sans phrase d’erreur visible et non vide qui lui soit reliée par `aria-describedby` ou `aria-errormessage`. Une phrase cachée, ou réservée aux lecteurs d’écran, ne compte pas : l’erreur n’est alors signalée que par la couleur. Un champ désactivé n’est pas vérifié.
- `debordement` : à 390 px, le document défile horizontalement, ne serait-ce que d’un pixel ; l’écart nomme les éléments qui dépassent à droite. Ce qui est dans une région qui défile d’elle-même (un tableau large) ou qui coupe son contenu ne fait pas défiler le document ; une page tenue immobile en largeur (`overflow: hidden` sur la racine ou le corps, comme sous une fenêtre modale) ne défile pas : ce qu’elle coupe est un texte coupé.
- `texte-coupe` : à 390 px, une ligne de texte dépasse la boîte qui la coupe (`overflow: hidden` ou `clip`, points de suspension compris) de plus d’un demi-pixel en largeur, ou de plus d’un quart de sa hauteur en hauteur ; sur le corps de la page, le bord de l’écran coupe en largeur. En hauteur, une ligne a la hauteur de sa police, qui garde de la place au-dessus et au-dessous des lettres : un interligne serré, ou une ligne placée un pixel trop haut dans sa boîte, ne coupe aucune lettre. Un texte dans une région qui défile, un texte masqué visuellement et la valeur d’un champ ne sont pas vérifiés.
- `couleurs-forcees` : sous *Gaia par défaut*, chaque écran est rendu une seconde fois en émulant les couleurs forcées de Windows (les fonds et les ombres disparaissent), aux deux largeurs, avec ses propres captures ; un bouton ou un champ (bouton, champ de texte, liste déroulante, case à cocher, interrupteur) dont le contour le plus net, le sien ou celui de ce qu’il contient (pour un champ, aussi celui de la boîte juste autour, pas plus haute qu’une fois et demie le champ, comme le champ e-mail suivi de « Modifier »), reste sous 3:1 ou qui n’en a pas est signalé. Seule cette règle s’applique dans ce passage.

Logo de l’espace, sous les apparences qui en ont un (*Gaia par défaut* n’en a pas) : chaque image dont l’adresse est celle du logo de l’apparence. Un logo caché ou exempté n’est pas vérifié.

- `logo-contraste` : les pixels les plus nets du logo restent sous 3:1 contre la barre derrière lui (son fond et ceux de ses ancêtres, comme pour un texte). Les pixels transparents ne comptent pas ; un pixel en partie transparent est composé sur la barre. Pour lire ses pixels, la commande recharge le logo en demandant le droit de le lire, que ses logos fictifs accordent : un logo illisible fait échouer la commande.
- `logo-proportions` : le logo n’est pas dessiné à ses propres proportions, de plus d’un demi-pixel sur son petit côté (`object-fit: contain` garde les proportions dans une boîte qui ne les a pas).
- `logo-place` : le logo dépasse de plus d’un demi-pixel la boîte qui le contient (la barre, bordure exclue), ou sa propre boîte coupe son image (`object-fit: cover` ou `none`).
- `logo-echec` : le logo ne se charge pas et prend encore de la place : une boîte (icône d’image cassée ou place vide, même invisible), une marge, ou l’écart d’une barre en `flex` ou `grid` avec ses voisins. Un logo en échec qui n’est pas rendu (`display: none`) laisse le nom de l’entreprise seul, sans trou : il n’est pas signalé.

Les longueurs sont comparées en pixels. Un élément caché n’est pas vérifié.

Sur l’ensemble du passage, elle signale aussi, sur la ligne de `DESIGN.md` qui les nomme, une fiche dont les sélecteurs ne désignent aucun élément des écrans ouverts (`non-affichee`) et une exception par sélecteur qui ne désigne rien (`exception`) ; elle liste pour information les fiches `prevue`, qui ne sont pas des écarts. Tant que tous les écrans ne sont pas ouverts, les fiches des écrans manquants sont signalées `non-affichee`.

**Exceptions à l’écran.** Une entrée de `exceptions` qui donne `selecteur` et `raison` (sans `fichier` ni `valeurs`) exempte les éléments que ce sélecteur désigne de toutes les règles à l’écran ; c’est le cas du bouton de connexion Google, dont Google impose l’aspect. Pour qu’il s’affiche, l’espace jetable active la connexion Google, avec un service Google fictif qui n’est jamais contacté. Une exception qui donne à la fois `fichier` et `selecteur`, ni l’un ni l’autre, ou pas de `raison`, fait échouer les deux vérifications dans tous les modes.

**Sélecteurs.** La clé `selecteurs` de l’en-tête de `DESIGN.md` relie chaque fiche de `components` aux sélecteurs CSS des éléments qui la portent, ou la marque `prevue` tant qu’aucun écran ne la montre. La commande échoue dans tous les modes, avant de démarrer quoi que ce soit, si l’en-tête est illisible, si `selecteurs` nomme une fiche inconnue, oublie une fiche, ou donne autre chose qu’une liste de sélecteurs ou `prevue` ; elle échoue aussi si l’application ne démarre pas ou si un écran ne peut pas être atteint.

Chaque pull request lance en parallèle les [vérifications GitHub Actions](.github/workflows/verify.yml) : types, vérification du design (en avertissement sur les lignes concernées), infrastructure et purge du journal ; vérification du design à l’écran (tâche « Design à l’écran », en avertissement nommant l’écran et le sélecteur, captures jointes à l’exécution pendant 7 jours) ; lanceur `pnpm test:backend` et suite HTTP complète ; recette navigateur complète et tests de la console ; aperçus jetables répartis sur quatre runners. Chaque scénario d’isolation garde ses deux espaces sur le même runner. Seuls les dépendances et les artefacts de compilation sont réutilisés, jamais les données des espaces ni leurs sessions. Aucun accès à Infomaniak n’est nécessaire.

### Hébergement suisse

Voir [`infra/`](infra/) pour préparer le déploiement Infomaniak Public Cloud. La recette Docker locale vérifie le parcours et l’isolation, **pas** la résidence suisse. La recette hébergée nécessite un projet suisse autorisé et une décision de dépense ; n’utiliser aucune donnée client pour la qualification.
