# Déploiement et sauvegardes des espaces d’entreprise (#29, #30)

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

Pour reconstruire et remplacer **uniquement le web** d’un espace local déjà provisionné :

```sh
pnpm local:update-web societe-a
```

La commande reprend `GAIA_LOCAL_STATE_DIR` depuis l’environnement ou le `.env` à la racine, puis retrouve l’espace et son image dans l’état existant. Elle reconstruit depuis le checkout courant le tag local enregistré (`gaia-tenant:local` par défaut ; une référence de registre ou un digest n’est pas accepté). Compose ne télécharge pas cette image et ne recrée que le conteneur web sélectionné. PostgreSQL, le backend, la passerelle, les secrets et les invitations ne sont pas modifiés. La commande confirme la mise à jour lorsque `/connexion` répond en HTTPS avec la CA locale.

Pour vérifier ou réinitialiser un espace fictif, avec **le même** `GAIA_LOCAL_STATE_DIR` :

```sh
infra/provision-local.mjs inspect societe-a  # sortie sensible : ne pas la journaliser
infra/provision-local.mjs reset societe-a    # supprime aussi les volumes de cet espace
infra/provision-local.mjs reset societe-b
```

Effacer aussi les entrées correspondantes de l’inventaire fournisseur de recette (ou disposer de son état jetable), fermer les sessions du navigateur, retirer la CA du profil, puis supprimer `GAIA_LOCAL_STATE_DIR` si aucun espace ne l’utilise. La mise à jour du web ne renouvelle pas les certificats et ne met à jour ni le backend, ni la migration, ni le service de sauvegarde. Pour mettre à niveau un espace fictif local sans perdre ses données, reconstruire le tag d’image enregistré puis relancer le provisionnement avec le même état et le même slug. Pour une première installation sur un espace existant, confirmer la migration et un premier `status` réussi avant de poursuivre la recette.

## Infomaniak Public Cloud — à exécuter uniquement après autorisation de dépense

**Aucun déploiement Infomaniak n’a été lancé par ce changement.** Le déploiement local ne constitue pas une preuve de recette en Suisse. Nova/Neutron et Designate sont utilisés dans une région suisse Infomaniak (`dc3-a` ou `dc4-a`) ; un espace correspond à une VM et à sa propre IP flottante, avec Caddy, web, backend et PostgreSQL dédiés. L’origine publique est `https://<slug>.<zone>`. Le web et le backend restent sur cette même origine ; seule la passerelle écoute publiquement, sur 80 (ACME/redirection) et 443. Le stockage de PostgreSQL réside sur le disque de la VM, pas dans la console fournisseur.

### Prérequis opérateur

1. Préparer dans le projet Infomaniak autorisé des [identifiants OpenStack](https://docs.infomaniak.cloud/getting_started/first_project/connect_project/) (`OS_CLOUD` et `clouds.yaml` privé, ou OpenRC). Le contrôleur doit avoir Node.js 22.18+ ou 24, `flock`, le client `python-openstackclient` et son plugin `python-designateclient`. Garder le profil OpenStack côté contrôleur ; il n’est pas transmis à la VM. Le programme force le point d’accès Keystone Infomaniak et la région choisie.
2. Préparer un [réseau privé IPv4 et son sous-réseau](https://docs.infomaniak.cloud/network/create_networks_and_subnets/), DHCP/DNS activés, avec un [routeur vers `ext-floating1`](https://docs.infomaniak.cloud/network/create_and_assign_a_floating_ip/) pour le SNAT Internet et les IP flottantes. Conserver l’isolation entre ports privés et ne pas autoriser d’entrée PostgreSQL. Préparer un groupe de sécurité avec egress fonctionnel (dépôts Ubuntu, registre OCI, DNS, ACME) et ingress IPv4 TCP 80/443 depuis Internet uniquement ; aucun accès SSH public n’est requis. Une IP supplémentaire peut déjà être facturée pour la passerelle du routeur et chaque IP flottante d’espace est facturable même lorsque sa VM est arrêtée. Voir [les tarifs Infomaniak](https://www.infomaniak.com/en/hosting/public-cloud/prices).
3. Préparer une zone publique dédiée de [Designate Infomaniak](https://docs.infomaniak.cloud/dns_service/reverse_dns/) sous un domaine contrôlé (par exemple `espaces.example.ch`), puis déléguer depuis le parent aux NS affichés par `openstack recordset list <zone-id>`. Attendre `ACTIVE` et vérifier la délégation depuis Internet. Réserver les noms de cette zone aux espaces ; ne pas ajouter de wildcard vers un service tiers et, si des CAA existent, autoriser l’autorité ACME utilisée par Caddy. Le provisionneur ajoute et supprime uniquement son propre enregistrement A. Designate est annoncé en bêta par Infomaniak ; vérifier sa disponibilité et sa tarification pour la région avant activation.
4. Sélectionner une image Ubuntu 24.04 LTS amd64 avec cloud-init et les dépôts `noble`/`universe` actifs ; choisir un flavor amd64 qui dispose des ressources nécessaires (au moins 2 vCPU, 4 Gio RAM et 20 Gio de disque pour la recette). Construire l’image Gaia avec `infra/Dockerfile`, puis la publier dans un registre approuvé et renseigner sa référence **par digest**. L’image Gaia doit être accessible en lecture anonyme depuis la VM ou avoir été préchargée avec le même digest dans l’image de démarrage ; ce provisionneur ne transporte pas de jeton de registre. PostgreSQL et Caddy utilisent les images standard indiquées dans `tenant.compose.yaml`. La VM doit atteindre leurs registres et ceux des mises à jour Ubuntu.
5. Préparer le [stockage de sauvegarde dédié](#stockage-suisse) de chaque espace. Le contrôleur et la VM ont besoin de Python 3 avec `boto3` (`python3-boto3` dans Ubuntu 24.04) et d’un accès HTTPS à l’endpoint S3 suisse choisi.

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

La commande attend DNS, le certificat ACME et les deux services HTTPS. Cela ne confirme pas encore une première sauvegarde : vérifier `gaia-tenant-backup.timer` et exécuter `status` sur la VM avant la recette. Si l’attente échoue, elle ne détruit pas automatiquement les ressources allouées : relancer avec le même slug pour reprendre, ou inspecter le projet/la console Nova (`openstack console log show <instance-id>`) avant de réinitialiser. Le nom Nova est enregistré dans le fichier d’état, et la propriété `gaia_slug` associe l’instance au slug. Le user-data de cloud-init reste accessible aux administrateurs de l’infrastructure. Il contient les secrets de l’espace et ses identifiants S3 dédiés, sans le profil OpenStack du contrôleur ni les secrets d’un autre espace.

### Suppression d’une recette suisse

Dans le même projet, la même région et le même répertoire d’état : `infra/provision-ch.mjs reset societe-a`. **Destructif** : cette commande retire l’enregistrement DNS marqué, supprime la VM et avec elle le PostgreSQL, puis libère l’IP flottante. Elle ne touche pas à la zone, au réseau, au groupe de sécurité ou au routeur préexistants. Contrôler leur facturation séparément. Ne jamais l’utiliser pour modifier la version d’un espace client.

`reset` attend la disparition de l’enregistrement A et la fin de la mise à jour de la zone dans Designate (`ACTIVE`, sans action en cours), même si la suppression était déjà en cours. La VM est supprimée et sa disparition vérifiée d’après son UUID, même si son nom a changé. Si cet UUID n’avait pas été enregistré, le nom exact et la propriété `gaia_slug` doivent désigner une seule VM. Une erreur du client OpenStack ou un inventaire ambigu interrompt le nettoyage et conserve l’état. Après vérification du projet, relancer `reset` avec le même slug ; ne pas supprimer l’état à la main.

L’IP reste réservée au moins pendant le TTL de l’ancien enregistrement après la confirmation de propagation par Designate (60 secondes pour un enregistrement créé par Gaia, ou davantage si un TTL supérieur a été observé). Le provisionneur vérifie de nouveau le DNS avant de rendre l’IP. Ne pas modifier le TTL, recréer l’enregistrement ni publier d’autres noms pointant vers cette IP pendant la suppression. Si des serveurs DNS restent désynchronisés ou servent des réponses périmées, vérifier leur état séparément.

`reset` ne supprime pas le bucket indépendant. Après destruction de la VM fictive, supprimer dans le projet S3 vérifié uniquement les archives de cette recette, contrôler que le bucket est vide, puis révoquer ses identifiants et supprimer son fichier de configuration. Pour une VM perdue à restaurer, ne pas utiliser `reset` : conserver l’état et les secrets d’origine.

La régression du CLI se joue hors ligne depuis la racine : `node --test infra/test/*.test.mjs`. Elle utilise un exécutable OpenStack factice, un état isolé et une horloge simulée. Elle ne nécessite ni identifiants cloud ni autorisation de dépense.

### Preuve avant ouverture

Avec autorisation, provisionner deux espaces fictifs depuis la console fournisseur. Conserver, sans secrets, la région, les deux ID Nova, les deux ports/IP et noms DNS, le certificat valide de chaque origine et le résultat du parcours rejouable (même adresse invitée, mots de passe/sessions indépendants). Vérifier aussi les sauvegardes selon la procédure ci-dessous. Puis supprimer les deux espaces fictifs et vérifier dans les projets que les deux VM, les deux IP et les archives de recette ont disparu. L’exécution en Suisse, la restauration après perte de VM et l’expiration effective côté stockage restent à démontrer avant ouverture.

## Conservation du journal d’administration

Le journal cesse d’afficher un événement à 90 jours. La maintenance supprime les lignes à partir de cette même échéance (`2160 hours` UTC) à chaque passage, toutes les 15 minutes en fonctionnement normal, et reprend au redémarrage. Elle n’archive rien sans migration v3 et purge réussie. La sauvegarde logique du schéma applicatif PostgreSQL part au premier passage, puis dès que la dernière atteint 23 heures. Surveiller toute exécution en échec et une dernière sauvegarde âgée d’au moins 24 heures (`status` échoue). Une instance arrêtée ne peut pas purger son disque actif ni créer de nouvelles sauvegardes ; la lecture et la restauration excluent toujours les événements échus.

Les archives et leur restauration sont limitées à 30 jours depuis la capture. La maintenance efface les archives échues avant d’en écrire une nouvelle. En Suisse, une règle S3 expire aussi chaque objet à 30 jours, même si la VM est arrêtée ou perdue. Un événement est encore valide à la purge qui précède sa capture : avec ce délai de 30 jours, l’arrondi et le délai d’exécution de la règle S3 disposent d’environ 60 jours de marge sur la date limite, fixée à 90 jours après l’expiration de l’événement. Ne pas recopier les archives ou ajouter une rétention, un snapshot VM/volume, une réplication ou une autre sauvegarde contenant ce journal hors de ce circuit. La preuve de l’exécution effective de la règle chez l’hébergeur, avec la VM arrêtée, reste une condition d’ouverture.

### Stockage suisse

Préparer par espace un bucket privé et des identifiants limités à ce seul bucket, dans [Infomaniak Ceph Object Storage](https://docs.infomaniak.cloud/s3aas/), au site inverse de la VM (`gva2` pour `dc3-a`, `gva1` pour `dc4-a`). Si les droits S3 ne peuvent pas être limités au bucket, isoler l’espace dans son propre projet de stockage. Le nom est `gaia-backup-` suivi des 32 premiers caractères du SHA‑256 de l’origine HTTPS exacte, sans barre finale :

```sh
origin=https://societe-a.espaces.example.ch
printf 'gaia-backup-%s\n' "$(printf '%s' "$origin" | sha256sum | cut -c1-32)"
```

Créer un bucket neuf sans versioning (ni activé ni suspendu), Object Lock ou réplication. Appliquer [cette configuration lifecycle](https://docs.infomaniak.cloud/s3aas/features/#lifecycle-policies), avec l’identité opérateur :

```json
{
  "Rules": [
    {
      "ID": "gaia-expiration",
      "Filter": { "Prefix": "gaia/" },
      "Status": "Enabled",
      "Expiration": { "Days": 30 }
    }
  ]
}
```

Les identifiants VM doivent pouvoir lire le versioning et le lifecycle, lister le bucket et lire, écrire et supprimer les objets sous `gaia/`. Ils ne doivent pas pouvoir modifier la politique ni accéder au bucket d’un autre espace. Gaia utilise un PUT par archive, sans fragments multipart. Déposer les deux valeurs `accessKeyId` et `secretAccessKey` en JSON dans `backups/<slug>.json` sous `GAIA_CH_STATE_DIR` (répertoire `0700`, fichier `0600` appartenant au contrôleur). Ne pas journaliser ce fichier ni le user-data. Vérifier l’isolation avec les identifiants de deux espaces fictifs avant d’ouvrir le service.

Le provisionneur lit le versioning et la règle avant de créer une VM. Le service répète les vérifications avant chaque capture et restauration. Une erreur S3, un versioning non admissible ou une règle différente interrompt l’opération. Les archives transitent par le répertoire root `/run/gaia-tenant-backup` en mémoire sur la VM : dimensionner la RAM pour la plus grande archive et n’utiliser ni swap persistant ni hibernation. Le format ne prend pas en charge un objet de plus de 5 Go. Contrôler la capacité et le temps de capture en recette.

Cloud-init installe la minuterie uniquement à la création. Pour mettre à niveau **une VM de recette existante**, conserver `/opt/gaia/.env`, le projet Compose `gaia` et son volume PostgreSQL. Via l’accès opérateur privé, installer `python3-boto3`, copier `tenant-backup.sh` et `tenant-backup-s3.py` sous `/opt/gaia` (`0600` root), puis déposer `gaia-tenant-backup.service` et `.timer` dans `/etc/systemd/system` (`0644`). Créer `/opt/gaia/backup.env` (`0600` root) avec `GAIA_BACKUP_STORE=s3`, `GAIA_BACKUP_DIR=/run/gaia-tenant-backup`, `GAIA_BACKUP_BUCKET`, `GAIA_BACKUP_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` et le `PROVISION_SECRET` déjà présent. Déployer l’image incluant la migration v3 sur le web et le backend, sans recréer ni supprimer les volumes. Vérifier la configuration (`gaia_backup verify` ci-dessous), puis lancer `systemctl daemon-reload`, `systemctl enable --now gaia-tenant-backup.timer` et `systemctl start gaia-tenant-backup.service` en root. Vérifier `status`. Aucun chemin de mise à niveau de production n’a été validé.

### Contrôle et restauration

Restaurer uniquement l’espace source après avoir confirmé son origine et coupé son accès public. Conserver le `PROVISION_SECRET` d’origine si une VM est remplacée : l’archive est liée à l’espace par son nom et son propre en-tête. La restauration remplace le schéma `public` de cet espace, purge les événements expirés, invalide les sessions Better Auth et expire les liens d’invitation restaurés dans la même transaction. Une erreur annule la transaction. L’état des membres, droits et invitations revient à la date de l’archive : réappliquer les départs et révocations intervenus depuis ce point avant de rouvrir l’espace, et renvoyer des liens neufs pour les invitations encore légitimes. Les contenus Google et les fichiers hors PostgreSQL ne font pas partie de cette sauvegarde.

En local, sélectionner le projet de recette :

```sh
d=\"$GAIA_LOCAL_STATE_DIR/societe-a\"
p=$(node -p 'JSON.parse(require(\"node:fs\").readFileSync(process.argv[1], \"utf8\")).project' \"$d/state.json\")
gaia_compose() {
  docker compose --project-name \"$p\" --project-directory \"$d\" --env-file \"$d/.env\" \\
    -f \"$d/compose.yaml\" -f \"$d/local.yaml\" \"$@\"
}
gaia_backup() { gaia_compose exec -T backup bash /gaia/tenant-backup.sh \"$@\"; }
```

En Suisse, ouvrir une session root par le canal d’exploitation privé sur la VM source ou son remplacement autorisé avec les mêmes secrets, sans ouvrir SSH publiquement :

```sh
gaia_compose() {
  docker compose --project-name gaia --project-directory /opt/gaia --env-file /opt/gaia/.env \\
    -f /opt/gaia/compose.yaml -f /opt/gaia/public.yaml \"$@\"
}
gaia_backup() (
  set -a
  . /opt/gaia/backup.env
  set +a
  bash /opt/gaia/tenant-backup.sh \"$@\"
)
systemctl list-timers gaia-tenant-backup.timer
journalctl -u gaia-tenant-backup.service
```

Pour la recette fictive, lancer `gaia_backup backup`, puis obtenir le nom du point de restauration avec `archive=$(gaia_backup status)`. Introduire un changement identifiable, sans données réelles, après la capture. L’ancienne version doit revenir sur A, sans toucher à B :

```sh
gaia_compose stop gateway backend
if gaia_backup restore \"$archive\"; then
  gaia_compose start backend
fi
```

Après les vérifications via le canal opérateur privé, rouvrir l’accès avec `gaia_compose start gateway`.

En cas de concurrence, attendre la fin de la sauvegarde en cours et relancer sans redémarrer le backend. Vérifier que les anciennes sessions et invitations ne donnent plus accès, que les événements expirés entre capture et restauration ne réapparaissent pas, et que le second espace est intact. Pour la recette CH, contrôler que les archives survivent à l’arrêt de la VM, puis qu’un objet témoin sous `gaia/` est effectivement supprimé par le lifecycle sans intervention de la VM. Ne noter que les identifiants techniques, heures UTC et résultats, sans données applicatives ni secrets. En local, `reset` supprime aussi le volume d’archives ; celles-ci ne sont pas indépendantes de l’hôte.

La régression avec deux PostgreSQL locaux et des dates d’événements explicites s’exécute avec `node --test infra/test/tenant-backup.integration.mjs` (image `postgres:17-alpine` disponible localement).
Avec `boto3` installé, `python3 -B -m unittest discover -s infra/test -p test_backup_storage.py` vérifie les refus de versioning et de règles inadaptées sans appel vers un bucket.
