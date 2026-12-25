# Déploiement des espaces d’entreprise et conservation du journal (#29, #30)

Les deux commandes de provisionnement lisent `{"slug":"societe-a"}` sur stdin et, lorsque le web et `/api/branding` répondent via HTTPS, renvoient une seule ligne JSON `{"origin":"https://…","provisionSecret":"…"}` sur stdout. Les diagnostics vont sur stderr. Configurer `GAIA_PROVISION_COMMAND` avec le **chemin absolu de l’exécutable**, sans arguments. La console fournisseur appelle ensuite l’API de l’espace sur cette origine pour régler son apparence et créer son invitation.

En cas de refus de provisionnement **local**, la commande quitte avec le code 1 et renvoie sur stdout `{"error":"subnet_exhausted"}` si Docker/Compose a refusé l’allocation d’un sous-réseau du pool par défaut, ou `{"error":"provision_failed"}` pour une autre erreur. Ce résultat ne contient aucun diagnostic brut ni secret. Une réponse manquante ou non reconnue reste un déploiement non confirmé dans la console ; l’opérateur peut vérifier le déploiement et renseigner sa connexion une fois prêt. Le protocole d’erreur Infomaniak reste inchangé.

Un même slug, avec le même répertoire d’état, conserve son origine, sa clé de provisionnement, son secret de session et son mot de passe PostgreSQL. Les répertoires d’état doivent rester sur le contrôleur, avec permissions `0700` et sans partage entre utilisateurs ; ils contiennent des secrets et ne doivent être ni commités ni placés dans des journaux. Utiliser un seul contrôleur et un seul répertoire d’état par environnement.

En cas de réponse perdue, vérifier dans l’outil d’exploitation que l’instance attendue existe et répond. `inspect <slug>` renvoie le dernier couple origine/secret marqué prêt ; il ne contrôle pas la disponibilité de l’instance. Une fois l’instance vérifiée, reprendre depuis [l’inventaire de la console](../README.md#exploiter-la-console-fournisseur) avec ce couple, sans redéployer. Si l’adaptateur n’a pas marqué l’instance prête, reprendre l’opération d’infrastructure avec le même JSON et le même état. Ne pas supprimer les fichiers d’état à la main avant d’avoir fait le nettoyage.

## Connexion Google facultative (#169)

### Inventaire préalable à la bascule (#170)

Avant de remplacer le réglage historique, geler les changements de connexion Google et de provisionnement. Comparer l'inventaire fournisseur à la liste des déploiements réellement en service dans l'outil d'exploitation : tout espace absent de l'inventaire doit être réconcilié avant sa bascule. L'inventaire fournisseur seul ne prouve pas l'exhaustivité des déploiements.

Depuis le contrôleur autorisé, utiliser la base `provider.sqlite` de la console (avec celle-ci arrêtée proprement, car elle détient un verrou SQLite exclusif), ou une sauvegarde SQLite cohérente et actuelle, en lecture seule. Ne pas copier la base ouverte ni désactiver la validation TLS. Avec le suffixe des espaces configuré et les backends encore dans leur version historique :

```sh
node infra/google-login-inventory.mjs /chemin/absolu/provider.sqlite > inventaire-google.json
```

La commande ne lit que les identifiants et origines, puis interroge `GET /api/auth/methods` sur chaque origine enregistrée. Le rapport contient l'instant de lecture, `effectiveGoogle` (état effectif observé) et `settingToPreserve` (réglage à reprendre), sans secret. `true` et `false` sont tous deux des observations valides ; `null` avec une raison signifie non vérifié et bloque la bascule de cet espace. Un code de sortie non nul signale au moins un espace bloqué ou l'impossibilité de lire l'inventaire. Une origine manquante, un espace inaccessible ou une réponse invalide ne sont jamais interprétés comme désactivés. Conserver le rapport dans un emplacement opérateur privé, le renouveler avant toute bascule différée et appliquer uniquement les réglages vérifiés ; ne jamais substituer un rapport vide ou périmé à une observation.

État de la recette de migration : aucun relevé d'un environnement en service n'est fourni avec le code. L'inventaire réel et sa réconciliation restent donc un prérequis de bascule, pas une affirmation que tous les espaces sont désactivés.

### Retour commun

Préparer une fois un client OAuth Google de type application Web **réservé à la connexion**, distinct de celui des outils. Déclarer comme seule URI de redirection exacte `${GAIA_PROVIDER_ORIGIN}/api/google/callback` (par exemple `https://console.example.ch/api/google/callback`). Configurer `GOOGLE_LOGIN_CLIENT_ID` et `GOOGLE_LOGIN_CLIENT_SECRET` dans l’environnement privé du processus fournisseur ; ces valeurs ne doivent jamais être fournies aux espaces ni à leurs provisionneurs. Le retour commun ne demande que `openid` et `email` et ne conserve aucun jeton Google.

Le provisionneur appelé depuis la console HTTPS transmet automatiquement son origine publique aux nouveaux backends via `GAIA_GOOGLE_LOGIN_BROKER_ORIGIN`. Pour une recette locale, configurer cette variable avec l’origine de la console : les origines en boucle locale (`http://localhost:…`, `http://127.0.0.1:…`, `http://*.localhost:…`) sont automatiquement relayées entre les backends Docker et la console locale par `infra/provision-local.mjs` pour la connexion Google et les outils Google (via un socket Unix privé sous Linux et `host.docker.internal` sous macOS). Le réglage par espace est persistant dans sa base et désactivé par défaut. L’activation et la désactivation se font dans la console fournisseur, sans intervention sur les VM.

Avant la mise à niveau initiale des instances existantes, inventorier les espaces ayant l’ancien `GOOGLE_LOGIN_ENABLED=true`, conserver leurs bases et les identités déjà liées, retirer les anciens secrets OAuth et `google-login.env`, et configurer une fois le nouveau `GAIA_GOOGLE_LOGIN_BROKER_ORIGIN` dans le `.env` privé de la VM (en local, reprovisionner le même slug avec cette variable). Appliquer la nouvelle version du backend ; les espaces commencent désactivés. Réactiver depuis la console uniquement les espaces dont l’état effectif a été vérifié. Ne jamais réinitialiser les espaces.

Sur une VM existante, remplacer `/opt/gaia/compose.yaml` par la version de `infra/tenant.compose.yaml` correspondant à l'image mise à niveau (conserver `/opt/gaia/public.yaml`, le projet Compose, ses volumes et son `.env`). Vérifier que le service `backend` transmet `GAIA_GOOGLE_LOGIN_BROKER_ORIGIN` depuis `/opt/gaia/.env` et ne référence plus l'ancien fichier d'environnement Google. Après avoir mis à jour `GAIA_TENANT_IMAGE` et récupéré l'image, recréer uniquement le backend avec la même définition de projet :

```sh
docker compose --project-name gaia --project-directory /opt/gaia \
  --env-file /opt/gaia/.env -f /opt/gaia/compose.yaml -f /opt/gaia/public.yaml \
  up -d --no-deps backend
```

Une simple modification du `.env` sans mise à jour du Compose installé ne suffit pas. Vérifier ensuite la découverte HTTP puis procéder à la réconciliation ci-dessous.

Un invité peut choisir Google au moment de l’acceptation de son invitation : le backend vérifie l’adresse certifiée et conserve uniquement le sujet Google stable comme identité de connexion. Chaque acceptation est nominative, à usage unique ; un utilisateur ayant choisi le mot de passe ne peut pas rattacher Google ultérieurement. Les sessions restent locales à l’instance. Une panne du retour commun empêche une nouvelle connexion Google mais n’affecte ni la connexion par mot de passe ni les sessions existantes. Avant ouverture pilote, vérifier avec de véritables comptes fictifs l’acceptation, la reconnexion et la séparation de deux espaces ; les tests automatisés ne prouvent pas la configuration Google réelle.

### Réconciliation et feu vert pilote (#175)

Après la mise à niveau et l'application des réglages vérifiés depuis la console, arrêter proprement la console (ou prendre une sauvegarde SQLite cohérente) et relancer une observation HTTP indépendante :

```sh
node infra/google-login-inventory.mjs /chemin/absolu/provider.sqlite \
  --reconcile inventaire-google.json > reconciliation-google.json
```

Conserver le rapport initial et le rapport de réconciliation ; un code non nul bloque la décision. La comparaison exige les mêmes slugs, origines et réglages effectivement observés, même lorsqu'ils sont désactivés. Examiner tout espace absent, nouveau, déplacé ou non vérifié avec l'inventaire de déploiement avant de poursuivre. Ne pas modifier directement les bases ni effacer les comptes Google lors d'une divergence : corriger depuis la console puis refaire la comparaison. Pour chaque espace déjà activé, conserver sa base, sa clé de session et son sujet Google stable ; vérifier avec un membre déjà lié que sa reconnexion retrouve la même adhésion (sans nouvelle invitation). Ne pas consigner les jetons, les secrets, les liens d'invitation ni les identifiants de session dans les rapports.

**Recette automatisée locale :** depuis la racine, avec les dépendances installées, Docker local, OpenSSL, Chrome et les noms `recette-alpe.localhost` / `recette-jura.localhost` résolvant en loopback, lancer `pnpm replay:google`. Elle construit l'image et la console, puis le provisionneur local crée réellement deux compositions et deux bases PostgreSQL jetables. Le navigateur utilise le retour commun réel ; seuls les points d'accès Google externes (autorisation, échange du code, certificats) sont substitués par une fixture locale, avec des jetons signés vérifiés par le vérificateur de production. Le test d'inventaire se lance avec `node --test infra/test/google-login-inventory.test.mjs`.

Relevé local du 4 décembre 2026 : `pnpm replay:google` (1 scénario navigateur réussi avec le provisionneur réel, réconciliation A activé / B fermé, refus d'une adresse incorrecte, d'un e-mail non vérifié et de claims nonce/audience incompatibles, récupération d'un réglage concurrent non confirmé). Aucune configuration Google Cloud ni instance en service n'a été vérifiée.

**Feu vert opérationnel : EN ATTENTE.** Aucun espace pilote, compte Google réel ni relevé de production n'a été fourni. L'opérateur autorisé doit compléter et conserver les preuves suivantes avant ouverture :

- Inventaire exhaustif comparé aux déploiements, rapport initial horodaté et réconciliation sans blocage, confirmation de la conservation des adhésions et sujets préexistants.
- Client OAuth de connexion et URI exacte du retour commun vérifiés dans Google Cloud ; date, opérateur, version déployée et origines des deux espaces pilotes relevés, sans secrets.
- Sur A : activation depuis la console, état après rechargement, essai avec un vrai compte Google correspondant à une invitation nominative, retour enregistré sur A, accès à A, déconnexion puis reconnexion du même membre. Vérifier le refus d'une adresse Google différente sans consommation de l'invitation. Sur B : état fermé, absence de connexion Google et absence de session créée par le parcours A.
- Fermer A après lecture de l'avertissement, confirmer une session déjà ouverte encore active et une nouvelle tentative refusée ; réactiver puis confirmer le retour du même membre. Pour vérifier le retour enregistré sur les deux origines, répéter le parcours avec B activé et A fermé (sans changer les réglages Google Cloud), puis restaurer les réglages convenus et refaire la réconciliation.
- Consigner pour chaque étape le résultat réel (succès/refus attendu, origine de départ, origine de retour, date), les anomalies et la décision explicite de l'opérateur. Toute preuve manquante ou échec maintient le feu vert en attente. Le résultat automatisé local n'est pas une preuve de configuration Google Cloud.

## Recette locale jetable (Linux)

Prérequis : Node.js 22.18+ ou 24, pnpm 12.9.1, Docker Engine 28+ local avec Compose v2, `openssl`, `flock` (util-linux) et loopbacks IPv4 et IPv6. Le résolveur du processus fournisseur doit résoudre `*.localhost` vers les loopbacks ; sur un système qui ne le fait pas, ajouter les noms des espaces fictifs à la configuration locale (`/etc/hosts`), pas à un DNS public.

Depuis la racine du dépôt :

```sh
docker build -f infra/Dockerfile -t gaia-tenant:local .
export GAIA_LOCAL_STATE_DIR="$(mktemp -d)"
export NODE_EXTRA_CA_CERTS="$(infra/provision-local.mjs ca)"
export GAIA_PROVISION_COMMAND="$PWD/infra/provision-local.mjs"
export GAIA_TENANT_ORIGIN_SUFFIX=localhost
```

Installer et construire la console (`pnpm install --frozen-lockfile`, puis `pnpm --filter @gaia/provider build`). Ajouter à cet environnement la [configuration fournisseur](../README.md#exploiter-la-console-fournisseur) avec un inventaire jetable, puis lancer `pnpm --filter @gaia/provider start`. Node lit `NODE_EXTRA_CA_CERTS` **au démarrage**. Pour la recette automatisée à deux espaces, suivre les [prérequis de `pnpm replay`](../README.md#recette-locale-données-fictives) ; le lanceur configure son propre environnement jetable.

Pour utiliser un navigateur sans exception HTTPS, importer le certificat désigné par `NODE_EXTRA_CA_CERTS` comme autorité locale de confiance dans un profil de recette dédié. Ne jamais diffuser `ca.key`. Ce certificat et cette clé servent uniquement aux espaces fictifs locaux. Les origines `https://<slug>.localhost:<port>` ont des noms d’hôte distincts, pas seulement des ports distincts ; les cookies de session restent propres à leur espace. Seul Caddy publie un port, sur les loopbacks du poste. Chaque projet Compose possède son backend, son web, son réseau applicatif, son réseau de base de données et son volume PostgreSQL. Ces conteneurs partagent toutefois le même hôte physique : cette recette ne démontre pas l’isolation par VM ni l’hébergement suisse.

Pour développer la console **et** les espaces locaux depuis un checkout, suivre le [lancement unifié `pnpm dev`](../README.md#développement-local--console-web-et-backend). Il prépare la version de référence qui applique les migrations avant le rechargement à chaud ; une sauvegarde préalable est recommandée si la base locale n’est pas jetable.

Au démarrage de `pnpm dev`, après confirmation du démarrage de la console fournisseur, les espaces déjà provisionnés et prêts dans l’inventaire local sont remis en service même si `.gaia-local/dev-resume.json` est vide ou absent. Les conteneurs existants sont redémarrés seulement si leur projet Compose et leur répertoire de travail correspondent à l’espace ; les volumes, origines et identifiants sont conservés. Cela couvre aussi l’arrêt manuel du web et du backend avec la passerelle et PostgreSQL encore actifs. Un espace n’est annoncé accessible que si sa page HTTPS et `/api/branding` répondent normalement avec la CA locale. En cas d’échec, consulter le diagnostic du worktree et de l’espace concerné ; une composition étrangère ou impossible à identifier reste intacte.

La récupération s’effectue une seule fois au lancement, pas en boucle : un composant arrêté manuellement pendant la session reste arrêté jusqu’à une action explicite ou au prochain démarrage de `pnpm dev`. Quitter proprement la session avec Ctrl-C conserve le journal de reprise des services mis en pause.

Pour reconstruire et remplacer **uniquement le web** d’un espace local déjà provisionné :

```sh
pnpm local:update-web societe-a
```

Cette commande retrouve l’espace dans le profil privé d’un worktree lié, ou via `GAIA_LOCAL_STATE_DIR` (environnement ou `.env`) dans le checkout principal. Pour un espace passé par `pnpm dev`, elle utilise un tag web distinct : l’image de référence du backend et du web n’est pas déplacée. Sinon elle reconstruit le tag local enregistré. Compose ne recrée que le web et vérifie `/connexion` avec la CA locale. PostgreSQL, le backend, la passerelle, les secrets et les invitations ne sont pas modifiés.

Pour vérifier ou réinitialiser un espace fictif, avec **le même** `GAIA_LOCAL_STATE_DIR` :

```sh
infra/provision-local.mjs inspect societe-a  # sortie sensible : ne pas la journaliser
infra/provision-local.mjs reset societe-a    # supprime aussi les volumes de cet espace
infra/provision-local.mjs reset societe-b
```

Après une **réinitialisation volontaire**, effacer aussi les entrées des espaces fictifs dans l’inventaire fournisseur (ou disposer de son état jetable), fermer les sessions du navigateur, retirer la CA du profil, puis supprimer `GAIA_LOCAL_STATE_DIR` si aucun espace ne l’utilise. `reset` n’est pas une étape du lancement unifié ni une procédure de mise à jour qui conserve les données.

`reset` ne supprime que depuis le répertoire propriétaire enregistré ; les conteneurs présents, y compris arrêtés, doivent confirmer ce répertoire par leurs labels Compose. Un état historique sans répertoire enregistré peut être nettoyé si ses conteneurs prouvent cette propriété. Un état ou une configuration manquants interrompent le nettoyage, sauf pour un état de provisionnement non terminé du propriétaire enregistré dont l’inventaire de conteneurs, réseaux et volumes est vide. Un répertoire d’espace absent est un succès sans action.

### Refus d’allocation de réseau Docker

Si la console ou la recette identifie un espace pour lequel Docker ne peut plus allouer de sous-réseau (`all predefined address pools have been fully subnetted`), le problème concerne la capacité à créer **un nouveau réseau**, pas les adresses disponibles dans le réseau existant. Un espace déjà accessible peut continuer à fonctionner. Un moteur peut être partagé par plusieurs projets et worktrees ; cet incident ne démontre pas une fuite Gaia.

Sur le moteur concerné, relever le contexte Docker (et vérifier les éventuelles variables `DOCKER_HOST`/`DOCKER_CONTEXT`) puis inventorier les réseaux et leurs projets :

```sh
docker context show
docker network ls --no-trunc
docker network inspect --format '{{.Id}} {{.Name}} {{json .IPAM.Config}} {{index .Labels "com.docker.compose.project"}} {{index .Labels "com.docker.compose.network"}}' <id-reseau>
docker ps -a --filter network=<id-reseau> --format '{{.ID}} {{.Names}} {{.Status}} {{.Label "com.docker.compose.project"}}'
```

Remplacer `<id-reseau>` par un ID exact relevé dans l’inventaire. Corréler avec l’inventaire des espaces, le répertoire d’état original (projet Compose dans `state.json`), les worktrees et les propriétaires des autres projets. Ne pas publier les fichiers d’état, `.env`, sorties `inspect` du provisionneur ou les paramètres de conteneurs : ils peuvent contenir des secrets.

Deux remèdes, à choisir après cette vérification :

- **Ressource résiduelle dont l’abandon est prouvé :** vérifier que le propriétaire a bien supprimé le projet ou terminé sa recette, qu’aucune opération de provisionnement/reprise n’est en cours et que l’ID correspond à cette opération. Un nom commençant par `gaia-local-`, des labels Compose ou l’absence de conteneurs actifs ne suffisent pas. Un espace arrêté mais conservé garde volontairement ses réseaux. Si l’état original existe encore et que la suppression volontaire de cet espace est confirmée, effectuer son `reset` avec ce même état ; cette commande détruit également ses volumes. S’il ne reste qu’un réseau abandonné identifié précisément, l’opérateur peut le retirer avec `docker network rm <id-reseau>` après avoir confirmé qu’aucun conteneur (même arrêté) ni projet ne le réclame. Si l’appartenance est incertaine ou si Docker refuse, s’arrêter et enquêter, sans forcer.
- **Occupation légitime :** demander à l’opérateur Docker d’ajuster les `default-address-pools` dans la configuration de **ce moteur**. Choisir des couples `base` (plage globale CIDR) / `size` (préfixe de chaque sous-réseau attribué) offrant le nombre de réseaux nécessaire et une taille suffisante par réseau ; chaque espace local exige deux réseaux. Tenir compte des sous-réseaux Docker déjà alloués, des interfaces et routes locales, des réseaux d’entreprise, des VPN actuels et de ceux susceptibles d’être connectés ultérieurement. Voir la [configuration officielle de dockerd](https://docs.docker.com/reference/cli/dockerd/#daemon-configuration-file). Prévoir la validation de la configuration et, si nécessaire, une fenêtre de maintenance autorisée pour son application par l’opérateur ; les réseaux existants ne sont pas redimensionnés par ce changement.

Ne pas lancer `docker network prune`, `docker system prune`, une suppression par préfixe, ni modifier ou relancer automatiquement Docker. Une fois la capacité rétablie, relancer la recette avec son inventaire temporaire normal. En cas de nettoyage incomplet, conserver son répertoire d’état pour une reprise ciblée plutôt que l’effacer.

### Qualification de la reprise après saturation

À exécuter **uniquement sur un moteur Docker local, privé et jetable**, dans une VM dédiée ou dans des namespaces réseau et montage distincts, avec son propre socket, sa configuration, son containerd et son stockage. Le lanceur, Chrome et les conteneurs doivent disposer des mêmes loopbacks et résoudre les noms `*.localhost`. Ne jamais connecter cette procédure au moteur de travail ni à un runner partagé. Vérifier que toutes les commandes, y compris les processus enfants de `pnpm replay`, ciblent ce moteur privé. Installer un pool automatique réduit sur une plage libre de toute route ou réseau local ; par exemple `{"default-address-pools":[{"base":"10.178.0.0/24","size":27}]}` avec un bridge par défaut hors de cette plage. Il offre huit sous-réseaux /27, sous réserve des autres allocations et routes. Préparer les images sur ce moteur avant l’essai.

1. Garder un réseau étranger témoin et les deux réseaux d’un espace fictif simplement arrêté. Noter leurs ID et leur configuration IPAM, et les conserver pendant les deux essais.
2. Réserver des sous-réseaux du pool avec des réseaux de qualification créés explicitement par l’opérateur (`docker network create --label gaia.qualification=reservation qualification-reservation-1`, par exemple ; conserver l’ID retourné). Dimensionner le pool et les réservations pour laisser trois sous-réseaux libres au départ : les deux du premier espace et le premier du second. Ne pas simuler le refus avec un faux provisionneur. Relever les ID des réseaux avant l’essai (`docker network ls --no-trunc --format '{{.ID}}' | sort`).
3. Lancer `pnpm replay` depuis la racine. Vérifier l’accessibilité HTTPS du premier espace avant le nettoyage normal et le refus réel d’allocation par Docker au second. Le motif et le slug du second espace doivent apparaître dans la console et dans la sortie en erreur de la recette avant l’expiration du délai d’invitation. Après la sortie, comparer les ID des réseaux : aucun réseau des deux projets de recette (même partiellement créés) ne doit subsister ; les témoins et les réservations doivent être inchangés.
   Les deux variantes (`pnpm replay` et `pnpm replay:cli`) indiquent `Provisionnement refusé : <slug> — Sous-réseaux Docker épuisés.` suivi du résultat d’une navigation HTTPS vers le premier espace, avant de déclencher le nettoyage. Un échec de nettoyage est signalé séparément, sans remplacer ce diagnostic.
4. Rétablir de la capacité en supprimant **uniquement** une réservation de qualification dont on a conservé l’ID et confirmé l’abandon. Vérifier que les réseaux témoins restent intacts. Aucun changement de configuration ni redémarrage du moteur n’est nécessaire pour cette preuve.
5. Relancer la même commande `pnpm replay`, avec une capacité maintenant suffisante. Constater les deux invitations et la sortie de succès ; vérifier à nouveau l’absence des réseaux propres à la recette après son nettoyage et la conservation des témoins. Noter les deux codes de sortie, le motif expurgé, les observations HTTPS et les différences d’inventaire des réseaux, sans journaliser de secrets ni de liens d’invitation.

Le premier essai n’est valide que si Docker a effectivement refusé l’allocation ; un simple délai d’invitation ou un nombre de réseaux observé ne constitue pas cette preuve.

Le script `scripts/qualify-network-lifecycle.mjs` automatise ces contrôles sur le moteur jetable déjà configuré. Exporter `GAIA_QUALIFICATION_DIR` (répertoire privé absolu), `DOCKER_HOST` (socket privé) et laisser `DOCKER_CONTEXT` vide. Depuis la racine du dépôt :

```sh
node scripts/qualify-network-lifecycle.mjs prepare       # une seule fois
node scripts/qualify-network-lifecycle.mjs ownership     # copies et inventaires incomplets
node scripts/qualify-network-lifecycle.mjs ambiguous
node scripts/qualify-network-lifecycle.mjs blocked
node scripts/qualify-network-lifecycle.mjs fill           # compte les sous-réseaux libres réels
node scripts/qualify-network-lifecycle.mjs run-partial    # ou run-partial --cli
node scripts/qualify-network-lifecycle.mjs assert-partial # exige le refus réel, pas seulement l’inventaire
node scripts/qualify-network-lifecycle.mjs release
pnpm replay                                             # ou pnpm replay:cli, doit réussir
node scripts/qualify-network-lifecycle.mjs assert-complete
```

`run-partial` exécute la recette normale et conserve uniquement son code de sortie, le diagnostic expurgé et les ID des réservations. `release` retire exclusivement les réservations créées par `fill`.

## Infomaniak Public Cloud — à exécuter uniquement après autorisation de dépense

**Aucun déploiement Infomaniak n’a été lancé par ce changement.** Le déploiement local ne constitue pas une preuve de recette en Suisse. Nova/Neutron et Designate sont utilisés dans une région suisse Infomaniak (`dc3-a` ou `dc4-a`) ; un espace correspond à une VM et à sa propre IP flottante, avec Caddy, web, backend et PostgreSQL dédiés. L’origine publique est `https://<slug>.<zone>`. Le web et le backend restent sur cette même origine ; seule la passerelle écoute publiquement, sur 80 (ACME/redirection) et 443. Le stockage de PostgreSQL réside sur le disque de la VM, pas dans la console fournisseur.

### Prérequis opérateur

1. Préparer dans le projet Infomaniak autorisé des [identifiants OpenStack](https://docs.infomaniak.cloud/getting_started/first_project/connect_project/) (`OS_CLOUD` et `clouds.yaml` privé, ou OpenRC). Le contrôleur doit avoir Node.js 22.18+ ou 24, `flock`, le client `python-openstackclient` et son plugin `python-designateclient`. Garder le profil OpenStack côté contrôleur ; il n’est pas transmis à la VM. Le programme force le point d’accès Keystone Infomaniak et la région choisie.
2. Préparer un [réseau privé IPv4 et son sous-réseau](https://docs.infomaniak.cloud/network/create_networks_and_subnets/), DHCP/DNS activés, avec un [routeur vers `ext-floating1`](https://docs.infomaniak.cloud/network/create_and_assign_a_floating_ip/) pour le SNAT Internet et les IP flottantes. Conserver l’isolation entre ports privés et ne pas autoriser d’entrée PostgreSQL. Préparer un groupe de sécurité avec egress fonctionnel (dépôts Ubuntu, registre OCI, DNS, ACME) et ingress IPv4 TCP 80/443 depuis Internet uniquement ; aucun accès SSH public n’est requis. Une IP supplémentaire peut déjà être facturée pour la passerelle du routeur et chaque IP flottante d’espace est facturable même lorsque sa VM est arrêtée. Voir [les tarifs Infomaniak](https://www.infomaniak.com/en/hosting/public-cloud/prices).
3. Préparer une zone publique dédiée de [Designate Infomaniak](https://docs.infomaniak.cloud/dns_service/reverse_dns/) sous un domaine contrôlé (par exemple `espaces.example.ch`), puis déléguer depuis le parent aux NS affichés par `openstack recordset list <zone-id>`. Attendre `ACTIVE` et vérifier la délégation depuis Internet. Réserver les noms de cette zone aux espaces ; ne pas ajouter de wildcard vers un service tiers et, si des CAA existent, autoriser l’autorité ACME utilisée par Caddy. Le provisionneur ajoute et supprime uniquement son propre enregistrement A. Designate est annoncé en bêta par Infomaniak ; vérifier sa disponibilité et sa tarification pour la région avant activation.
4. Sélectionner une image Ubuntu 26.04 LTS amd64 avec cloud-init et les dépôts `resolute`/`universe` actifs ; choisir un flavor amd64 qui dispose des ressources nécessaires (au moins 2 vCPU, 4 Gio RAM et 20 Gio de disque pour la recette). Construire l’image Gaia avec `infra/Dockerfile`, puis la publier dans un registre approuvé et renseigner sa référence **par digest**. L’image Gaia doit être accessible en lecture anonyme depuis la VM ou avoir été préchargée avec le même digest dans l’image de démarrage ; ce provisionneur ne transporte pas de jeton de registre. PostgreSQL et Caddy utilisent les images standard indiquées dans `tenant.compose.yaml`. La VM doit atteindre leurs registres et ceux des mises à jour Ubuntu.

Configurer le processus fournisseur avec :

| Variable | Valeur |
| --- | --- |
| `GAIA_PROVISION_COMMAND` | Chemin absolu vers `infra/provision-ch.mjs`. |
| `GAIA_TENANT_ORIGIN_SUFFIX`, `GAIA_CH_ZONE` | Même zone publique dédiée, sans point final ni port. Le provisionneur vérifie leur égalité avant tout appel OpenStack, y compris à la reprise. |
| `GAIA_CH_STATE_DIR` | Répertoire persistant privé du contrôleur (défaut `~/.local/state/gaia-ch`). |
| `GAIA_CH_REGION` | `dc3-a` (défaut) ou `dc4-a`. |
| `GAIA_CH_PROJECT_ID` | ID Keystone du projet (32 caractères hexadécimaux, pas le nom `PCP-…`). |
| `GAIA_CH_NETWORK_ID`, `GAIA_CH_SECURITY_GROUP_ID`, `GAIA_CH_ZONE_ID` | UUID du réseau et du groupe Neutron, et de la zone Designate dans le projet. |
| `GAIA_CH_UBUNTU_IMAGE_ID`, `GAIA_CH_FLAVOR_ID` | UUID de l’image de démarrage et ID du flavor. |
| `GAIA_CH_TENANT_IMAGE` | Référence OCI immuable `registre/organisation/gaia@sha256:…`. |
| `GAIA_CH_ALLOW_SPEND` | `yes` seulement après autorisation ; sans ce choix le provisionnement refuse toute allocation. |

Pour construire et démarrer la console sur le contrôleur, suivre les [instructions de démarrage en production](../README.md#exploiter-la-console-fournisseur) avec ces variables en plus de celles du fournisseur.

La commande attend DNS, le certificat ACME et les deux services HTTPS. Si l’attente échoue, elle ne détruit pas automatiquement les ressources allouées : relancer avec le même slug pour reprendre, ou inspecter le projet/la console Nova (`openstack console log show <instance-id>`) avant de réinitialiser. Le nom Nova est enregistré dans le fichier d’état, et la propriété `gaia_slug` associe l’instance au slug. Le user-data de cloud-init, récupérable par les administrateurs de cette infrastructure, et le `.env` root sur la VM contiennent les secrets de cet espace ; ils ne contiennent ni secret OpenStack ni secret d’un autre espace.

### Suppression d’une recette suisse

Dans le même projet, la même région et le même répertoire d’état : `infra/provision-ch.mjs reset societe-a`. **Destructif** : cette commande retire l’enregistrement DNS marqué, supprime la VM et avec elle le PostgreSQL, puis libère l’IP flottante. Elle ne touche pas à la zone, au réseau, au groupe de sécurité ou au routeur préexistants. Contrôler leur facturation séparément. Ne jamais l’utiliser pour modifier la version d’un espace client.

`reset` attend la disparition de l’enregistrement A et la fin de la mise à jour de la zone dans Designate (`ACTIVE`, sans action en cours), même si la suppression était déjà en cours. La VM est supprimée et sa disparition vérifiée d’après son UUID, même si son nom a changé. Si cet UUID n’avait pas été enregistré, le nom exact et la propriété `gaia_slug` doivent désigner une seule VM. Une erreur du client OpenStack ou un inventaire ambigu interrompt le nettoyage et conserve l’état. Après vérification du projet, relancer `reset` avec le même slug ; ne pas supprimer l’état à la main.

L’IP reste réservée au moins pendant le TTL de l’ancien enregistrement après la confirmation de propagation par Designate (60 secondes pour un enregistrement créé par Gaia, ou davantage si un TTL supérieur a été observé). Le provisionneur vérifie de nouveau le DNS avant de rendre l’IP. Ne pas modifier le TTL, recréer l’enregistrement ni publier d’autres noms pointant vers cette IP pendant la suppression. Si des serveurs DNS restent désynchronisés ou servent des réponses périmées, vérifier leur état séparément.

La régression du CLI se joue hors ligne depuis la racine : `node --test infra/test/*.test.mjs`. Elle utilise un exécutable OpenStack factice, un état isolé et une horloge simulée. Elle ne nécessite ni identifiants cloud ni autorisation de dépense.

### Preuve avant ouverture

Avec autorisation, provisionner deux espaces fictifs depuis la console fournisseur. Conserver, sans secrets, la région, les deux ID Nova, les deux ports/IP et noms DNS, le certificat valide de chaque origine et le résultat du parcours rejouable (même adresse invitée, mots de passe/sessions indépendants). Puis supprimer les deux espaces fictifs et vérifier dans le projet que les deux VM et les deux IP flottantes ont disparu. Le provisionnement configure sur chaque VM l’agent de sauvegarde chiffrée ; la planification quotidienne, le stockage objet suisse et la restauration isolée sont décrits dans [Sauvegardes quotidiennes et restauration isolée en Suisse (#32)](#sauvegardes-quotidiennes-et-restauration-isolée-en-suisse-32), sans haute disponibilité active-active.

## Sauvegardes quotidiennes et restauration isolée en Suisse (#32)

### Architecture et garanties

- **Export logique sélectif :** sur la VM de l’espace, `infra/export-tenant-backup.sh` vérifie d’abord que la base est migrée (`gaia_journal.gaia_admin_event` présente et `public.gaia_admin_event` absente), puis exécute `pg_dump --format=custom --no-owner --no-privileges --schema=public --exclude-table-data=public.session` et inclut `--schema=gaia_chat` lorsque ce schéma existe. Le schéma `gaia_journal` et les données de `public.session` sont strictement exclus. Ne pas utiliser `pg_dumpall`, de snapshot de VM ou de volume, de sauvegarde physique PostgreSQL ni d’archivage WAL/PITR.
- **Chiffrement asymétrique côté VM :** l’agent `infra/backup-agent.py` (unité `gaia-backup-agent.service`) tourne localement sur la VM, écoute exclusivement sur le socket Unix `/run/gaia-backup/agent.sock` (permissions `0600`, répertoire `/run/gaia-backup` en `0700`) derrière Caddy (`POST /_gaia/backup`), et vérifie un jeton Bearer (`backupSecret` dans `/opt/gaia/backup-agent.env`, mode `0600`) par comparaison à temps constant (`hmac.compare_digest` sur empreinte SHA-256). Les requêtes concurrentes reçoivent `409`. L’agent chiffre l’export dans un répertoire temporaire `0700` avec `age -r <backupAgeRecipient>` avant l’envoi HTTPS, renvoie les empreintes et métadonnées dans les en-têtes `X-Gaia-Backup-*`, puis supprime immédiatement ses fichiers temporaires. Seule la clé publique `backupAgeRecipient` est présente sur la VM ; la clé privée `backupAgeIdentity` ne quitte jamais l’état privé du contrôleur (`GAIA_CH_STATE_DIR/<slug>.json`).
- **Zéro identifiant cloud sur la VM :** aucune VM d’espace ne reçoit d’identifiant OpenStack, Swift ou S3 (ni pour la sauvegarde quotidienne ni pour les restaurations).
- **Contrôle avant dépôt S3 :** le contrôleur (`infra/backup-ch.mjs`) contrôle l’empreinte SHA-256 chiffrée, déchiffre localement dans un répertoire temporaire `0700` avec `backupAgeIdentity`, vérifie l’empreinte SHA-256 et la taille en clair, puis inspecte `pg_restore --list` pour refuser tout dump contenant `gaia_journal`, `gaia_admin_event` ou `TABLE DATA public session`. En cas d’écart, rien n’est téléversé sur S3.
- **Stockage objet S3 suisse et rétention bornée :** chaque espace utilise son compartiment dédié `gaia-backup-<resource>` dans Infomaniak Public Cloud Object Storage de la même région suisse (`dc3-a` → `https://s3.gva1.infomaniak.cloud`, `dc4-a` → `https://s3.gva2.infomaniak.cloud`), via `infra/s3-ch.mjs`. À chaque sauvegarde, le contrôleur configure et vérifie par lecture (`PUT ?lifecycle` avec `Content-MD5` puis `GET ?lifecycle`) les règles de cycle de vie du compartiment :
  - `expire-gaia-backups` sur `backups/` : expiration entre `1` et `90` jours (`30` par défaut) ;
  - `expire-gaia-restore-staging` sur `restore/` : expiration à `1` jour ;
  - `abort-incomplete-multipart` : annulation des envois fragmentés incomplets à `1` jour.

### Prérequis et variables du contrôleur

En plus des prérequis OpenStack de `infra/provision-ch.mjs`, le contrôleur doit disposer de `age`, `age-keygen` et `pg_restore` (`postgresql-client`).

| Variable | Rôle |
| --- | --- |
| `GAIA_CH_BACKUP_RETENTION_DAYS` | Durée de conservation S3 des archives `backups/`, en jours entiers de `1` à `90` (défaut `30`). |
| `GAIA_CH_S3_ACCESS_KEY`, `GAIA_CH_S3_SECRET_KEY` | Identifiants S3 explicites du contrôleur (à définir ensemble). S’ils sont absents, `infra/backup-ch.mjs` utilise les identifiants EC2 OpenStack du projet (`openstack ec2 credentials list`, créés automatiquement lors de `backup` si aucun n’existe), sans jamais persister la clé secrète S3 dans l’état JSON de l’espace. |
| `GAIA_CH_S3_SIGNING_REGION` | Région de signature AWS SigV4 (défaut `us-east-1`). |
| `GAIA_CH_ALLOW_SPEND` | Doit valoir `yes` pour `restore` (création d’une VM de remplacement). `backup`, `backup-all`, `list`, `verify` et `purge` n’allouent aucune VM ni IP flottante. |

### Planification quotidienne sur le contrôleur

Installer les unités systemd fournies (`infra/systemd/gaia-backup-ch.service` et `infra/systemd/gaia-backup-ch.timer`), en adaptant `WorkingDirectory`, `ExecStart` et `EnvironmentFile=` (contenant `GAIA_CH_PROJECT_ID`, `GAIA_CH_REGION`, `GAIA_CH_STATE_DIR` et les variables OpenStack / S3) dans un fichier privé sur le contrôleur :

```sh
sudo cp infra/systemd/gaia-backup-ch.service infra/systemd/gaia-backup-ch.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now gaia-backup-ch.timer
```

Le timer `gaia-backup-ch.timer` déclenche `infra/backup-ch.mjs backup-all` chaque jour à `02:30:00 UTC` (`RandomizedDelaySec=15m`, `Persistent=true`). `backup-all` traite chaque espace prêt et hors suppression sous verrou par slug (`flock`), journalise le bilan JSON sur stdout/journald et quitte avec le code `1` si au moins un espace échoue.

### Procédures opérateur (`infra/backup-ch.mjs`)

Toutes les commandes ci-dessous s’exécutent depuis le contrôleur avec le même `GAIA_CH_STATE_DIR`, `GAIA_CH_PROJECT_ID`, `GAIA_CH_REGION` et les identifiants OpenStack (ou S3) du projet ; elles ne doivent jamais être journalisées avec des secrets :

```sh
# Sauvegarder immédiatement un espace précis ou tous les espaces prêts
node infra/backup-ch.mjs backup <slug>
node infra/backup-ch.mjs backup-all

# Lister les sauvegardes S3 d’un espace (avec âge et indicateur withinRpo24h)
node infra/backup-ch.mjs list <slug>

# Vérifier l’intégrité, le déchiffrement, l’exclusion gaia_journal/public.session et le RPO <= 24h
node infra/backup-ch.mjs verify <slug> [backup-key]

# Restaurer sur une nouvelle VM isolée, sans SSH, sans impact sur les autres espaces
GAIA_CH_ALLOW_SPEND=yes node infra/backup-ch.mjs restore <slug> [backup-key]

# Purger irréversiblement toutes les sauvegardes et le compartiment S3 d’un espace
node infra/backup-ch.mjs purge <slug> --confirm-purge
```

Déroulement de `restore <slug> [backup-key]` :

1. Vérification complète de la sauvegarde ciblée (ou de la plus récente), y compris le contrôle RPO `<= 24 h` (`86400` s), le déchiffrement côté contrôleur et `pg_restore --list`.
2. Rechiffrement de l’export vérifié avec une paire de clés `age` éphémère à usage unique, dépôt temporaire sous `restore/<aléa>.pgdump.age` et génération d’une URL pré-signée en lecture seule valable `1800` secondes.
3. Création d’une nouvelle VM Nova isolée (`<resource>-restore-<suffix>`) configurée par cloud-init sans accès SSH et avec un nouveau `backupSecret` : la VM télécharge l’archive pré-signée, vérifie les empreintes SHA-256 chiffrée puis en clair, déchiffre et détruit immédiatement `/opt/gaia/restore.env` et la clé éphémère, réinitialise les schémas puis exécute `pg_restore`, démarre la pile Docker Compose et `gaia-backup-agent.service`, vérifie `/api/branding` en local puis écrit `GAIA_RESTORE_READY` (ou `GAIA_RESTORE_FAILED`) sur la console.
4. Ce n’est qu’après observation de `GAIA_RESTORE_READY` que le contrôleur bascule l’IP flottante de l’espace vers le port de la nouvelle VM, vérifie la disponibilité HTTPS (`waitForTenant`), supprime l’objet de staging `restore/…` puis détruit l’ancienne VM. Les espaces voisins et leurs données ne sont jamais touchés.
5. En cas d’échec avant la bascule, le contrôleur détruit la VM de remplacement et l’objet de staging tout en conservant intactes l’ancienne VM, son IP flottante, l’enregistrement DNS et les sauvegardes S3.

### Périmètre explicite et qualification

- **Périmètre couvert :** sauvegarde et restauration d’un **espace d’entreprise unique** (base PostgreSQL : schéma `public` sans les lignes `public.session`, et schéma `gaia_chat` lorsqu’il existe). Ne sont inclus ni `gaia_journal`, ni les fichiers externes Google Drive, ni les messages Gmail.
- **Suppressions métier :** la vérification de bout en bout garantissant que les suppressions de données métier (par exemple les conversations privées `#35`) ne réapparaissent pas après restauration sur les versions applicatives finales relève de la recette d’acceptation intégrée (`#58`), conformément à `#32`.
- **Preuve automatisée hors ligne / locale :** `node --test infra/test/s3-ch.test.mjs infra/test/provision-ch.test.mjs infra/test/backup-agent.test.mjs infra/test/backup-ch.test.mjs` et les tests d’intégration Docker/Caddy/PostgreSQL (`infra/test/backup-export.integration.mjs`, `infra/test/backup-restore.integration.mjs`).
- **Qualification réelle sur Infomaniak Public Cloud (`dc3-a`, `PCP-NSARKAC`) — 2026-12-14 :** exécutée avec autorisation explicite de dépense sur données fictives uniquement (aucun secret consigné, image OCI `ghcr.io/hypersimple-ch/gaia@sha256:64e0414307979ea4fd1bcb0e2ce97e4d3eb8b2375fe21d78262ec31ea5250f41`, zone Designate `espaces.agaia.ch.`).
  - **Deux espaces fictifs provisionnés :**
    - `societe-e` (`https://societe-e.espaces.agaia.ch`) : VM Nova initiale `6e0b69a9-7f32-4151-8e49-9315e6e616cc`, IP flottante `179.237.94.8` (`e74a4126-7acc-4874-8771-d2a7ca34c28a`), DNS `A` `b76e6d96-b5e9-4b10-b4d1-20afef060612`, TLS Let's Encrypt (`CN=YE1`), compartiment S3 `gaia-backup-gaia-485c157535ad12018449cabd` sur `https://s3.gva1.infomaniak.cloud`. Données initiales : `Société Echo (recette sauvegarde)` (`#1e4d7b`), invitation `membre-avant@example.test`, cycle de crédits (`envelope: 1000`), avis fictif et `2` événements dans `gaia_journal`.
    - `societe-f` (témoin, `https://societe-f.espaces.agaia.ch`) : VM Nova `bc6f7376-64fa-4338-b2bf-645069811fcb`, IP flottante `179.237.93.174` (`79a016d2-eaed-4826-9dd0-8cee516c84e6`), DNS `A` `71530c9a-6dc3-43fa-9e72-c31140cf1a8a`, TLS Let's Encrypt (`CN=YE2`), apparence `Société Foxtrot (témoin)` (`#2e6b4f`) et session administrateur ouverte.
  - **Sauvegarde et vérification (`societe-e` seul) :** `infra/backup-ch.mjs backup societe-e` a produit `backups/2026-12-14T13-03-02-000Z.pgdump.age` (`50082` o en clair, `50282` o chiffrés `age`, rétention S3 vérifiée à `30` j `<= 90` j) ; `list` (`1` entrée) et `verify` (`ok: true`, `ageSeconds: 6`, `withinRpo24h: true`, `gaia_journal` et `public.session` exclus) ont réussi.
  - **Mutation post-sauvegarde puis restauration isolée (`societe-e` seul) :** apparence modifiée en `Société Echo (MUTATION POST-SAUVEGARDE)` (`#7b1e1e`) et invitation `membre-apres@example.test` ajoutée (`3` événements dans `gaia_journal`). `infra/backup-ch.mjs restore societe-e` a provisionné la VM de remplacement `bc3b90bf-c80f-4408-9964-d9714d8d8f6d` (`rpoSeconds: 8`, `withinRpo24h: true`), stoppé et supprimé l’ancienne VM `6e0b69a9-7f32-4151-8e49-9315e6e616cc`, et revalidé HTTPS/TLS Let's Encrypt (`CN=YE2`).
  - **Contrôles après restauration :**
    - `societe-e` : apparence revenue à `Société Echo (recette sauvegarde)` (`#1e4d7b`), `membre-avant@example.test`, enveloppe `1000` et avis fictif récupérés ; `membre-apres@example.test` absent ; ancien cookie de session rejeté (`HTTP 401`, `public.session` exclue) et reconnexion par mot de passe réussie (`HTTP 200`) ; `GET /api/admin/journal` vide (`0` événement, `gaia_journal` exclu).
    - `societe-f` (témoin) : VM `bc6f7376-64fa-4338-b2bf-645069811fcb` et IP flottante `79a016d2-eaed-4826-9dd0-8cee516c84e6` inchangées, apparence `Société Foxtrot (témoin)` intacte, session préexistante toujours active (`HTTP 200`).
  - **Nettoyage complet :** `purge --confirm-purge`, `reset societe-e`, `reset societe-f` et suppression de l’identifiant EC2 temporaire ont laissé **0 VM**, **0 IP flottante**, **0 enregistrement `A`** dans `espaces.agaia.ch.`, **0 compartiment S3 `gaia-backup-*`** et **0 identifiant EC2** ; `GAIA_CH_ALLOW_SPEND` reste à `no`.

## Conservation du journal d’administration

L’API cesse de montrer un événement à 90 jours (`2160 hours`). Le backend supprime les lignes échues au démarrage, avant d’accepter des requêtes, puis toutes les 15 minutes tant qu’il tourne. En cas d’échec en cours de service, il journalise `Gaia journal purge failed` et réessaie au prochain passage. Un backend arrêté ne purge pas son volume actif ; le rattrapage a lieu au démarrage suivant. PostgreSQL récupère l’espace des lignes supprimées par son entretien normal.

La migration v4 déplace les événements de `public` vers `gaia_journal` sans perdre les événements encore valides. L’export pris en charge, `infra/export-tenant-public.sh`, refuse une base non migrée et ne sauvegarde que `public`, hors données de session. Le journal n’a donc aucune copie à expirer : même les événements qui n’ont pas encore 90 jours n’entrent jamais dans l’archive. Après restauration de `public` dans une base vide, le démarrage recrée un journal vide. L’export ne planifie ni sauvegarde, ni rotation, ni restauration.

Ne pas utiliser de dump global, de snapshot de VM ou de volume, de sauvegarde physique PostgreSQL, ni d’archivage WAL/PITR : ils contourneraient cette exclusion. Si une version de revue antérieure a créé un espace fictif local avec une sauvegarde automatique, le réinitialiser avec son ancien état Compose (avant reprovisionnement) et supprimer les copies d’archives éventuellement exportées. Ne pas conserver d’archives contenant `gaia_admin_event`.

## Suppression des conversations privées (#35)

Une suppression durable rend immédiatement indisponibles la conversation et toutes ses variantes, y compris si une génération est en cours. Le backend arrête la génération, attend que les écritures en cours se terminent, puis supprime les sessions et les fils Mastra canoniques, leurs messages et métadonnées. En cas d’échec, la demande de purge persiste et le backend réessaie chaque minute et au démarrage suivant. La limite contractuelle de purge active est de 30 jours ; un service arrêté ou défaillant doit être remis en service avant cette échéance. Les écritures comptables sans contenu, la mémoire personnelle et les fichiers externes restent inchangés. Les futurs dérivés et pièces jointes propres à une conversation devront participer à cette même purge.
Le stockage composite Mastra ne rend durable que le domaine mémoire du chat. Les domaines indépendants de notifications, scores, observabilité et tâches ne sont pas activés sur ce parcours ; les suppressions passent uniquement par les API publiques de session et de mémoire. Toute activation future d’un domaine contenant des données privées exige au préalable une suppression ciblée prise en charge.

Le seul export local pris en charge sélectionne `public` : il exclut intégralement `gaia_chat`, qui contient les conversations, les variantes et les demandes de purge. Les nouvelles archives locales ne contiennent donc aucune copie privée à conserver jusqu’à l’échéance de 90 jours. Ne pas conserver d’anciennes archives locales contenant `gaia_chat`, ni utiliser de snapshots ou dumps globaux. Pour les déploiements suisses sur Infomaniak, la sauvegarde logique hébergée applique une expiration S3 configurée et vérifiée à au plus 90 jours (30 jours par défaut) selon [Sauvegardes quotidiennes et restauration isolée en Suisse (#32)](#sauvegardes-quotidiennes-et-restauration-isolée-en-suisse-32) ; la vérification de non-réapparition des suppressions de données métier après restauration sur les versions finales reste couverte par la recette d’acceptation intégrée (`#58`).

### Preuve locale, données fictives

Sur un espace local déjà provisionné avec la version courante, sélectionner explicitement le projet source. Depuis la racine du dépôt, dans Bash, avec le même `GAIA_LOCAL_STATE_DIR` :

```bash
(
  set -euo pipefail
  d="${GAIA_LOCAL_STATE_DIR:?}/societe-a"
  p=$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).project' "$d/state.json")
  gaia_compose() {
    docker compose --project-name "$p" --project-directory "$d" --env-file "$d/.env" \
      -f "$d/compose.yaml" -f "$d/local.yaml" "$@"
  }
  archive=$(mktemp)
  trap 'rm -f -- "$archive"' EXIT
  gaia_compose exec -T -e PGDATABASE=gaia -e PGUSER=gaia postgres bash -s \
    < infra/export-tenant-public.sh > "$archive"
  gaia_compose exec -T postgres pg_restore --list < "$archive"
)
```

Le résultat ne doit contenir ni schéma `gaia_journal`, ni table `gaia_admin_event`. Cette inspection ne restaure rien. Pour jouer aussi la purge réelle à partir d’un journal v3 et vérifier qu’un export restauré ne réintroduit aucun événement, utiliser le même exporteur avec un PostgreSQL jetable (image `postgres:17-alpine` disponible localement) :

```sh
pnpm --filter @gaia/backend build
node --test infra/test/journal-retention.integration.mjs
```
