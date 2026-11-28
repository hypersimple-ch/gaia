# Gaia

## Provisionner un espace d’entreprise

La console fournisseur lance le déploiement d’une instance et de son PostgreSQL, puis remet au fournisseur un lien à transmettre à l’adresse invitée. L’accès ne devient actif qu’après acceptation et choix du mot de passe. Une même adresse peut appartenir à deux entreprises sans partager ni mot de passe ni session.

Le navigateur utilise une origine par entreprise. Next.js sert le web ; `/api/*` appartient au backend Hono, qui gère Better Auth, le rôle et l’invitation. La console ne lit pas les bases des entreprises.

### Console locale interactive

Après `pnpm install --frozen-lockfile`, lancer `pnpm local:init` une fois. Cette commande crée à la racine deux fichiers ignorés par Git : `.env` (valeurs locales, mot de passe et clé générés) et `.env.example` (mêmes variables, sans secrets). Elle ne remplace pas les fichiers existants. Pour provisionner des espaces, construire une fois l’image avec `docker build -f infra/Dockerfile -t gaia-tenant:local .`.

À chaque session, **`pnpm console`** suffit. Ouvrir `http://localhost:3100` et utiliser `GAIA_PROVIDER_EMAIL` et `GAIA_PROVIDER_PASSWORD` du `.env`. Modifier ce fichier puis redémarrer la console pour changer un réglage. Ne pas régénérer `GAIA_PROVIDER_STATE_KEY` pour un inventaire existant. L’inventaire et l’autorité de certification locale persistent dans `.gaia-local/`, également ignoré. Le frontend `pnpm dev` ne charge pas ces secrets fournisseur.

Pour une installation existante, modifier uniquement `GAIA_PROVIDER_ORIGIN` dans `.env` pour lui donner la valeur `http://localhost:3100`, puis relancer `pnpm console`.

Pour travailler sur le frontend, lancer **`pnpm dev`** puis ouvrir l’URL HTTPS habituelle de chaque espace. Les espaces locaux en cours d’exécution passent au rechargement à chaud dès qu’ils sont prêts, y compris ceux provisionnés après le lancement. Un espace arrêté n’est pas redémarré par la commande. Les changements dans `apps/web` et les sources de `@gaia/ui` et `@gaia/provisioning` sont pris en compte sans relancer la commande ; après un changement de dépendances, relancer `pnpm dev`. Chaque espace conserve son backend, sa session et sa base. La console peut continuer à consulter l’espace, à modifier son apparence et à gérer son invitation pendant la session.

Sans espace actif, `pnpm dev` lance aussi Next.js en mode autonome et continue à surveiller les nouveaux espaces. `Ctrl-C` remet chaque espace encore actif sur l’image web exacte qu’il utilisait avant la session, même si son tag a changé. Pour y conserver les changements après la session, exécuter `pnpm local:update-web <slug>`.

La console reste au thème Gaia, indépendamment de l’apparence des espaces clients. Elle reprend le tour 10 de l’interface, décrit dans la [section Console fournisseur de `DESIGN.md`](DESIGN.md#console-fournisseur) ; le serveur fournit lui-même le logo et les polices Geist/Outfit, sans CDN.

### Exploiter la console fournisseur

Utiliser un navigateur qui prend en charge les commandes déclaratives de `<dialog>` (`command` et `commandfor`), par exemple Chrome 135 ou plus récent.

Sur le contrôleur, configurer l’adaptateur d’infrastructure décrit dans [`infra/README.md`](infra/README.md), puis lancer `pnpm --filter @gaia/provider start` avec :

| Variable | Valeur |
| --- | --- |
| `GAIA_PROVIDER_ORIGIN` | Origine publique exacte de la console derrière un reverse proxy HTTPS. HTTP réservé au loopback local. |
| `GAIA_PROVIDER_HOST`, `PORT` | Adresse et port d’écoute (par défaut `127.0.0.1:3100`). |
| `GAIA_PROVIDER_EMAIL`, `GAIA_PROVIDER_PASSWORD` | Identifiants du super administrateur ; secret d’au moins 24 caractères, injecté hors du dépôt. |
| `GAIA_PROVIDER_STATE_DIR` | Chemin absolu d’un répertoire `0700` persistant, utilisé par un seul processus. |
| `GAIA_PROVIDER_STATE_KEY` | Clé de 32 octets en hexadécimal (`openssl rand -hex 32`). La générer une seule fois et la conserver hors de l’inventaire. |

Après création, actualiser le suivi, afficher le lien et le transmettre **uniquement à l’adresse invitée** par le canal convenu. Aucun e-mail n’est envoyé automatiquement. En cas de déploiement incertain, contrôler l’état chez l’hébergeur avant de reprendre ; ne pas créer une deuxième instance.
Le lien reste copiable au clavier. Après l’envoi, choisir **Confirmer la transmission** ; l’affichage et la copie ne changent pas le suivi.

Pour activer l’accès, ouvrir le lien : l’écran « Bienvenue » vérifie l’invitation et affiche son adresse en lecture seule. Saisir deux fois le même mot de passe (8 à 128 caractères) ; chaque champ peut être affiché ou masqué séparément. Une erreur de saisie ne consomme pas l’invitation. Un lien invalide, remplacé, expiré ou déjà utilisé n’affiche pas d’adresse.

Avant acceptation, le fournisseur peut **renouveler** le lien pour la même adresse ou **corriger l’adresse e-mail** depuis l’inventaire. Dans les deux cas, seul le nouveau lien fonctionne. Transmettre ce lien à l’adresse indiquée sur l’écran de remise. Après activation, aucune de ces actions ne peut modifier le compte.
Si la correction échoue mais reste possible, la console conserve l’adresse sur une page dédiée. Un renouvellement refusé par l’espace ne propose pas de nouvel essai.

Pour se connecter, saisir une adresse e-mail complète puis le mot de passe. Le premier écran vérifie le format localement : `camille@menuiserie` doit être corrigé avant de continuer. « Modifier » ramène à l’adresse sans conserver le mot de passe. L’adresse n’est pas ajoutée à l’URL et le compte n’est vérifié qu’à la soumission du mot de passe.

**Modifier l’apparence** change le nom affiché, le logo et la couleur principale d’un espace existant. La couleur enregistrée teinte le haut du dégradé et l’ombre des panneaux sans modifier le fond neutre, le blanc des panneaux ni les couleurs d’erreur. Les libellés, les contours et le focus gardent leur contraste, même avec une couleur très claire. Les espaces existants reprennent leur couleur sans nouveau réglage ni migration. La console fournisseur reste au bleu nuit Gaia (`#263E6C`), même lorsque le formulaire affiche la couleur d’un client.

L’aperçu montre les valeurs enregistrées, pas les saisies en cours. La console ne charge pas le logo de l’espace dans l’aperçu.

L’identifiant, l’origine, l’invitation, les sessions, les arrondis et la charte documentaire restent inchangés.

**Vérifier l’apparence** apparaît dans « À traiter » si le dernier changement n’a pas été confirmé. Ouvrir le formulaire compare les valeurs renvoyées par l’espace à la demande enregistrée, sans envoyer de modification. Le signalement disparaît si les valeurs correspondent.

Pour mettre à jour un espace déjà provisionné depuis une version qui exposait le rayon, mettre à jour le backend et le web avec la console fournisseur pendant la même intervention. Le backend retire l’ancienne colonne au démarrage ; la console conserve les opérations en attente, sans le rayon. `pnpm local:update-web` seul ne suffit pas à cette mise à jour.

La nouvelle interface d’invitation nécessite le backend qui fournit `POST /api/invitations/preview`. Mettre à jour le backend avant le web ou déployer les deux ensemble ; aucune migration n’est nécessaire pour cette route.

### Essayer la console fournisseur Next.js

`pnpm console` garde la console existante par défaut jusqu’à la bascule (#69). La console Next.js partage le formulaire de connexion en deux étapes avec les espaces clients, mais utilise ses propres routes et sessions. Le build `pnpm --filter @gaia/provider-next build` ne lit pas les secrets fournisseur.

Pour essayer la connexion et le suivi des espaces, lancer le serveur sur la boucle locale avec des identifiants fictifs et un inventaire jetable :

```sh
state_dir=$(mktemp -d)
GAIA_PROVIDER_ORIGIN=http://127.0.0.1:3101 \
GAIA_PROVIDER_HOST=127.0.0.1 PORT=3101 \
GAIA_PROVIDER_EMAIL=provider@example.test \
GAIA_PROVIDER_PASSWORD=mot-de-passe-fictif-pour-essai \
GAIA_PROVIDER_STATE_DIR="$state_dir" \
GAIA_PROVIDER_STATE_KEY="$(openssl rand -hex 32)" \
GAIA_TENANT_ORIGIN_SUFFIX=localhost GAIA_PROVISION_COMMAND=/bin/false \
pnpm --filter @gaia/provider-next start
```

Ouvrir `http://127.0.0.1:3101`. Après connexion, « Tous » affiche l’inventaire SQLite et « À traiter » donne la priorité aux espaces qui demandent une intervention. « Actualiser le suivi » relit l’inventaire et conserve le filtre choisi.

Dans la console Next.js, « Afficher le lien » récupère le lien et son destinataire à la demande. « Copier le lien » ne modifie pas le suivi ; après l’envoi, choisir « Confirmer la transmission ». Pour changer d’adresse, utiliser « Corriger l’adresse e-mail… ». Si la demande est refusée avant le renouvellement, l’adresse saisie reste dans le formulaire pour permettre un nouvel essai.
« Nouvel espace » ouvre le formulaire de création (identifiant, apparence et adresse e-mail du premier administrateur). Après validation, la console lance le provisionneur configuré et ouvre la ligne correspondante dans l’inventaire. Dans l’exemple ci-dessus, `/bin/false` sert uniquement à essayer le suivi sans déployer. Pour une recette de création réelle, utiliser le [provisionneur local](infra/README.md#recette-locale-jetable-linux) et sa CA avec un état jetable.

Ne pas charger le `.env` ni réutiliser l’inventaire de la console existante. Si une autre console tourne déjà, utiliser un nom d’hôte distinct : les cookies ne sont pas isolés par port. Le serveur vérifie l’origine publique, les identifiants et la configuration SQLite avant d’écouter. Les pages et réponses fournisseur ne sont pas mises en cache ; les scripts des pages requièrent un nonce propre à chaque réponse. Les formulaires d’opération exigent la même origine, une session valide et son jeton CSRF ; leur corps est limité à 16 Kio (32 Kio pour la création).

### Recette locale, données fictives

Prérequis : Node.js 22.18+ ou 24, pnpm 12.9.1, Docker avec Compose v2, Chrome 135+, OpenSSL et `flock`. `recette-alpe.localhost` et `recette-jura.localhost` doivent se résoudre en loopback. Depuis la racine :

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
docker build -f infra/Dockerfile -t gaia-tenant:local .
pnpm replay
```

`replay` ouvre une console fournisseur éphémère sur loopback et crée deux entreprises fictives. Il vérifie la copie du lien et les confirmations au clavier, la reprise d’une correction refusée, les liens remplacés et utilisés, le contraste des actions et la stabilité du formulaire de connexion lorsque les polices tardent à charger. Il connecte la même adresse aux deux espaces avec des mots de passe différents, modifie l’apparence des Alpes sans fermer sa session et vérifie qu’une déconnexion du Jura n’affecte pas les Alpes. Le [scénario Playwright CLI](scripts/recette.js) détruit uniquement ses propres instances locales et son inventaire à la sortie. `GAIA_REPLAY_PORT` change le port de la console si nécessaire.

Pour lancer uniquement Next.js, sans surveiller ni modifier les espaces locaux, utiliser `pnpm --filter @gaia/web dev` depuis la racine. Configurer `BACKEND_URL` pour joindre le backend voulu.

Les régressions HTTP utilisent un serveur PostgreSQL jetable. Le rôle indiqué par `TEST_DATABASE_URL` doit pouvoir créer des bases ; la suite crée puis supprime ses propres bases de test.

```sh
pnpm --filter @gaia/backend build
TEST_DATABASE_URL=postgresql://utilisateur:motdepasse@localhost:5432/postgres pnpm test
```

Chaque pull request déclenche deux [jobs GitHub Actions](.github/workflows/verify.yml) indépendants : vérification des types, build et tests avec PostgreSQL jetable ; puis, dans l’autre job, construction de l’image du code testé et recette navigateur. Aucun accès à Infomaniak n’est nécessaire.

### Hébergement suisse

Voir [`infra/`](infra/) pour préparer le déploiement Infomaniak Public Cloud. La recette Docker locale vérifie le parcours et l’isolation, **pas** la résidence suisse. La recette hébergée nécessite un projet suisse autorisé et une décision de dépense ; n’utiliser aucune donnée client pour la qualification.
