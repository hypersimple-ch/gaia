# Déploiement des espaces d’entreprise et conservation du journal (#29, #30)

Les deux commandes de provisionnement lisent `{"slug":"societe-a"}` sur stdin et, lorsque le web et `/api/branding` répondent via HTTPS, renvoient une seule ligne JSON `{"origin":"https://…","provisionSecret":"…"}` sur stdout. Les diagnostics vont sur stderr. Configurer `GAIA_PROVISION_COMMAND` avec le **chemin absolu de l’exécutable**, sans arguments. La console fournisseur appelle ensuite l’API de l’espace sur cette origine pour régler son apparence et créer son invitation.

Un même slug, avec le même répertoire d’état, conserve son origine, sa clé de provisionnement, son secret de session et son mot de passe PostgreSQL. Les répertoires d’état doivent rester sur le contrôleur, avec permissions `0700` et sans partage entre utilisateurs ; ils contiennent des secrets et ne doivent être ni commités ni placés dans des journaux. Utiliser un seul contrôleur et un seul répertoire d’état par environnement.

En cas de réponse perdue, vérifier dans l’outil d’exploitation que l’instance attendue existe et répond. `inspect <slug>` renvoie le dernier couple origine/secret marqué prêt ; il ne contrôle pas la disponibilité de l’instance. Une fois l’instance vérifiée, reprendre depuis [l’inventaire de la console](../README.md#exploiter-la-console-fournisseur) avec ce couple, sans redéployer. Si l’adaptateur n’a pas marqué l’instance prête, reprendre l’opération d’infrastructure avec le même JSON et le même état. Ne pas supprimer les fichiers d’état à la main avant d’avoir fait le nettoyage.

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

## Infomaniak Public Cloud — à exécuter uniquement après autorisation de dépense

**Aucun déploiement Infomaniak n’a été lancé par ce changement.** Le déploiement local ne constitue pas une preuve de recette en Suisse. Nova/Neutron et Designate sont utilisés dans une région suisse Infomaniak (`dc3-a` ou `dc4-a`) ; un espace correspond à une VM et à sa propre IP flottante, avec Caddy, web, backend et PostgreSQL dédiés. L’origine publique est `https://<slug>.<zone>`. Le web et le backend restent sur cette même origine ; seule la passerelle écoute publiquement, sur 80 (ACME/redirection) et 443. Le stockage de PostgreSQL réside sur le disque de la VM, pas dans la console fournisseur.

### Prérequis opérateur

1. Préparer dans le projet Infomaniak autorisé des [identifiants OpenStack](https://docs.infomaniak.cloud/getting_started/first_project/connect_project/) (`OS_CLOUD` et `clouds.yaml` privé, ou OpenRC). Le contrôleur doit avoir Node.js 22.18+ ou 24, `flock`, le client `python-openstackclient` et son plugin `python-designateclient`. Garder le profil OpenStack côté contrôleur ; il n’est pas transmis à la VM. Le programme force le point d’accès Keystone Infomaniak et la région choisie.
2. Préparer un [réseau privé IPv4 et son sous-réseau](https://docs.infomaniak.cloud/network/create_networks_and_subnets/), DHCP/DNS activés, avec un [routeur vers `ext-floating1`](https://docs.infomaniak.cloud/network/create_and_assign_a_floating_ip/) pour le SNAT Internet et les IP flottantes. Conserver l’isolation entre ports privés et ne pas autoriser d’entrée PostgreSQL. Préparer un groupe de sécurité avec egress fonctionnel (dépôts Ubuntu, registre OCI, DNS, ACME) et ingress IPv4 TCP 80/443 depuis Internet uniquement ; aucun accès SSH public n’est requis. Une IP supplémentaire peut déjà être facturée pour la passerelle du routeur et chaque IP flottante d’espace est facturable même lorsque sa VM est arrêtée. Voir [les tarifs Infomaniak](https://www.infomaniak.com/en/hosting/public-cloud/prices).
3. Préparer une zone publique dédiée de [Designate Infomaniak](https://docs.infomaniak.cloud/dns_service/reverse_dns/) sous un domaine contrôlé (par exemple `espaces.example.ch`), puis déléguer depuis le parent aux NS affichés par `openstack recordset list <zone-id>`. Attendre `ACTIVE` et vérifier la délégation depuis Internet. Réserver les noms de cette zone aux espaces ; ne pas ajouter de wildcard vers un service tiers et, si des CAA existent, autoriser l’autorité ACME utilisée par Caddy. Le provisionneur ajoute et supprime uniquement son propre enregistrement A. Designate est annoncé en bêta par Infomaniak ; vérifier sa disponibilité et sa tarification pour la région avant activation.
4. Sélectionner une image Ubuntu 24.04 LTS amd64 avec cloud-init et les dépôts `noble`/`universe` actifs ; choisir un flavor amd64 qui dispose des ressources nécessaires (au moins 2 vCPU, 4 Gio RAM et 20 Gio de disque pour la recette). Construire l’image Gaia avec `infra/Dockerfile`, puis la publier dans un registre approuvé et renseigner sa référence **par digest**. L’image Gaia doit être accessible en lecture anonyme depuis la VM ou avoir été préchargée avec le même digest dans l’image de démarrage ; ce provisionneur ne transporte pas de jeton de registre. PostgreSQL et Caddy utilisent les images standard indiquées dans `tenant.compose.yaml`. La VM doit atteindre leurs registres et ceux des mises à jour Ubuntu.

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

Avec autorisation, provisionner deux espaces fictifs depuis la console fournisseur. Conserver, sans secrets, la région, les deux ID Nova, les deux ports/IP et noms DNS, le certificat valide de chaque origine et le résultat du parcours rejouable (même adresse invitée, mots de passe/sessions indépendants). Puis supprimer les deux espaces fictifs et vérifier dans le projet que les deux VM et les deux IP flottantes ont disparu. La sauvegarde quotidienne et la restauration isolée en Suisse relèvent de [#32](https://github.com/hypersimple-ch/gaia/issues/32) ; ce provisionnement ne configure ni stockage de sauvegarde ni haute disponibilité.

## Conservation du journal d’administration

L’API cesse de montrer un événement à 90 jours (`2160 hours`). Le backend supprime les lignes échues au démarrage, avant d’accepter des requêtes, puis toutes les 15 minutes tant qu’il tourne. En cas d’échec en cours de service, il journalise `Gaia journal purge failed` et réessaie au prochain passage. Un backend arrêté ne purge pas son volume actif ; le rattrapage a lieu au démarrage suivant. PostgreSQL récupère l’espace des lignes supprimées par son entretien normal.

La migration v4 déplace les événements de `public` vers `gaia_journal` sans perdre les événements encore valides. L’export pris en charge, `infra/export-tenant-public.sh`, refuse une base non migrée et ne sauvegarde que `public`, hors données de session. Le journal n’a donc aucune copie à expirer : même les événements qui n’ont pas encore 90 jours n’entrent jamais dans l’archive. Après restauration de `public` dans une base vide, le démarrage recrée un journal vide. L’export ne planifie ni sauvegarde, ni rotation, ni restauration.

Ne pas utiliser de dump global, de snapshot de VM ou de volume, de sauvegarde physique PostgreSQL, ni d’archivage WAL/PITR : ils contourneraient cette exclusion. Si une version de revue antérieure a créé un espace fictif local avec une sauvegarde automatique, le réinitialiser avec son ancien état Compose (avant reprovisionnement) et supprimer les copies d’archives éventuellement exportées. Ne pas conserver d’archives contenant `gaia_admin_event`.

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
