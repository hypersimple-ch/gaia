# Qualification des identités — prototype jetable

Question : la composition publique Better Auth locale / OAuth Provider fournisseur peut-elle satisfaire les contrats d’identité et d’impersonation sans fork ni protocole de délégation improvisé ? Ce document distingue préparation, observations runtime et garanties non démontrées. Aucun code produit.

## Préparation observée

- Projet Google `hypersimple-gaia`, nom `gaia`, organisation Hypersimple, facturation désactivée (CLI).
- Consentement External / Testing. Trois utilisateurs de test affichés après rechargement : Mateo Hypersimple, Mateo Gmail, Gilbert Collette Hypersimple. L’adresse initiale de Gilbert comportait une faute ; son adresse corrigée a été acceptée.
- Deux clients web créés : `gaia-qualification-login` (standard) et `gaia-qualification-tools-ai` (marqué AI-powered agent). Liste des clients observée après création.
- Callbacks connexion : `http://localhost:4311/api/auth/callback/google` et même chemin port 4312. Callbacks compte outils : `http://localhost:4311/tools/callback/google` et même chemin port 4312. Pas de wildcard.
- Credentials des seuls nouveaux clients stockés hors dépôt dans `/home/daap/.local/share/hyperdesk-qualification/`, répertoire 0700, fichiers 0600. Aucun secret dans cette branche.
- PostgreSQL 17 Alpine en tmpfs, conteneur `hyperdesk-auth-qualification-20261113`, port loopback 54391, bases distinctes `provider`, `company_a`, `company_b`. Création et disponibilité observées via `pg_isready` et catalogue PostgreSQL. Authentification trust pour ce bac à sable synthétique local uniquement ; pas une configuration d’exploitation.
- Worktree de qualification déplacé de `/tmp` vers `/home/daap/Codes/hypersimple/hyperdesk/hyperdesk-auth-qualification`, branche `prototype/auth-qualification-20261113`. Dossier principal et son glossaire modifié laissés inchangés.
- Premier démarrage réel : échec avant toute ouverture HTTP, `better-auth/db` n’exporte pas `getMigrations` dans la version installée. Ce résultat invalide la prétention de fonctionnement fondée sur les seuls fichiers ; correction de l’import public requise avant les scénarios.

## Arbitrages du porteur

- [Déconnexion locale et révocation Google](https://github.com/hypersimple-ch/hyperdesk/issues/26#issuecomment-6866094720) : conserver le compte Hyperdesk ; déconnexion locale distincte de la révocation Google, qui peut affecter les autres instances du même utilisateur/projet.
- [Deux clients partagés](https://github.com/hypersimple-ch/hyperdesk/issues/26#issuecomment-6866163215) : client connexion standard distinct du client outils IA, chacun partagé entre instances. Révision explicite du client unique précédent.
- Bibliothèque officielle `google-auth-library` autorisée pour le compte outils, séparé des identités de connexion Better Auth. Pas de liaison sociale transformant ce compte outils en connexion.
- Périmètre Google réduit à `openid email profile` : pas de permission Drive, pas de lecture/écriture/suppression de fichier, pas d’appel IA. Le projet et le consentement ne prouvent aucun scénario OAuth réussi.

## Limites de preuve

- L’identité du compte destiné aux outils peut être éprouvée ; les permissions Workspace, les actions documentaires, les jobs réellement connectés à Google et le MCP Google officiel ne sont pas qualifiés dans cette portée.
- La documentation Google annonce une révocation au périmètre utilisateur/projet ; cela ne remplace pas une observation runtime des effets sur les deux clients/instances.
- Rien dans la préparation seule ne prouve l’invitation nominative, le refus des callbacks, la réauthentification fournisseur, la provenance de l’acteur, la révocation ou l’expiration d’une session en cours. Les résultats runtime seront consignés uniquement après exercice.

## Sources

- [Google — création des credentials et clients IA](https://developers.google.com/workspace/guides/create-credentials#web-application).
- [Google — révocation des tokens](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke).
- [Question et contrats canoniques](https://github.com/hypersimple-ch/hyperdesk/issues/26).

## Matrice des observations à distinguer

Une ligne de scénario n’est pas un résultat. Les preuves seront ajoutées après exécution.

| Frontière | Scénarios |
| --- | --- |
| Invitation | Inscription directe refusée ; adresse différente refusée ; invitation expirée, annulée, réutilisée et ancien lien après renvoi refusés ; une seule invitation active par adresse ; droits courants appliqués à acceptation. |
| Identité | Connexion email/mot de passe ; Google sur invitation ; même email sans fusion ; liaison ultérieure refusée ; compte outils distinct accepté seulement pour connexion email/mot de passe ; Google `sub` concordant pour connexion Google. |
| Instances | Cookie A présenté à B refusé ; invitation A sur B refusée ; identifiant utilisateur d’une autre instance sans effet ; client partagé avec callback exact de chaque instance. |
| Fournisseur | OIDC réel ; acteur autorisé par issuer/sub local ; ouverture sans réauthentification refusée ; callback rejoué refusé ; aucun accès aux données avec seule session d’acteur ; rôle représenté seul gouverne les capacités. |
| Session représentée | Acteur réel conservé dans requête et travail différé ; sortie et révocation locales ; expiration absolue non renouvelée ; arrêt de traitement au prochain contrôle ; aucun retour implicite à une session d’acteur privilégiée. |
| Administration | Dernier administrateur protégé ; départ définitif coupe sessions et nouveaux travaux ; réinvitation ne restaure pas les données supprimées. |
| Google réel | Consentement et refus ; identité du second client séparée de la connexion ; déconnexion locale conserve l’identité ; révocation de projet et observations sur les autres tokens ; callback invalide/rejoué refusé. |

La matrice ne comprend pas de preuve de droits fichiers, de transport MCP, de délivrance d’email d’invitation, de conservation à 30/90 jours ou d’exploitation multi-serveurs : ces surfaces ne sont pas exercées par le bac à sable local.

## Observations HTTP — première exécution locale

Sur le runtime réel (Hono, Better Auth, PostgreSQL), avec des navigateurs HTTP à cookies distincts et des comptes synthétiques :

- Connexions email/mot de passe des propriétaires A et B : HTTP 302 puis identité locale correcte.
- Inscription publique directe, création Admin directe, liaison et déliaison sociales publiques : HTTP 403.
- Retrait du rôle du dernier administrateur et ciblage d’un membre de B depuis A : refus HTTP 400.
- Mutation sans en-tête Origin : HTTP 403.
- Renvoi d’invitation : ancien lien HTTP 403, nouveau lien HTTP 200. Expiration par le contrôle de scénario : lien HTTP 403.
- Cookies de A présentés à B : navigateur toujours non connecté. Invitation de A ouverte sur B : HTTP 400.
- Callbacks Google connexion/outils avec état et code invalides, et achèvement d’impersonation sans ouverture : aucune session créée dans le navigateur demandeur.
- Action synthétique différée normale : acteur/utilisateur capturés côté serveur, état final « committed synthetic action ».
- Révocation d’une autre session du même propriétaire pendant une action différée : session immédiatement non connectée, action finale refusée avant validation.

Écarts détectés avant correction :

- Acceptation email/mot de passe sur invitation valide : HTTP 400. La vérification de session consultait une autre connexion PostgreSQL et ne voyait pas l’appartenance encore non validée dans la transaction d’inscription.
- Ouverture OIDC atteignait bien le formulaire de réauthentification fournisseur, mais son champ de continuation était vide : le fournisseur transmet la requête signée dans les paramètres de l’URL, pas dans un paramètre `oauth_query` préassemblé. Après saisie correcte, retour à la racine fournisseur plutôt qu’à l’instance.

Ces deux parcours ont ensuite été exercés après correction, comme détaillé ci-dessous ; les premières observations seules ne les validaient pas.

## Reprise — observations du 14 novembre 2026

Parcours HTTP réels avec jars indépendantes, Hono/Better Auth/PostgreSQL ; identités synthétiques nouvelles, sans modification des propriétaires initiaux ni des comptes Google existants. Sources courantes relancées avant la passe principale. Aucun nouveau changement serveur/SQL pendant cette reprise.

- Invitation password : HTTP 302, membre et session créés ; email falsifié dans le formulaire ignoré au profit de l’invitation nominative.
- Renvoi, annulation, expiration, absence et réutilisation d’invitation : refus observés. Un mot de passe trop court ne consomme pas l’invitation. Deux acceptations concurrentes : 302 et 400, un seul utilisateur créé. Durée initiale en base : 1 209 600 secondes.
- Endpoints publics signup/admin/link/unlink : 403. Cookie A sur B : non connecté. Cibles membre/session/invitation étrangères : 400. Utilisateur ordinaire refusé sur les opérations administratives.
- OIDC fournisseur réel : formulaire signé, saisie des credentials synthétiques, callback puis session représentée. Une nouvelle ouverture avec cookie fournisseur existant exige encore le formulaire de connexion.
- Membre représenté : rôle membre, acteur réel distinct conservé ; aucune union des droits. Administrateur représenté : création d’invitation réussie, HTTP 302.
- Session intermédiaire de l’acteur : aucun droit métier ; après représentation, ancienne session intermédiaire inutilisable. Achèvement rejoué : 400 ; callback rejoué : redirection vers l’erreur, sans nouvelle session représentée dans la jar.
- Action différée synthétique : acteur local, sujet fournisseur et utilisateur représenté conservés lors d’un commit normal. Révocation, sortie, retrait d’autorisation de l’acteur ou départ du membre pendant l’attente : action refusée.
- Expiration absolue : seule la date de délégation a été avancée au passé dans la base jetable, la session Better Auth restant valide ; action et accès refusés. Ce n’est pas une attente réelle de trente minutes.
- Départ définitif d’un administrateur synthétique : mauvaise confirmation refusée ; bonne confirmation acceptée, sessions et credentials supprimés, profil anonymisé et ancien login refusé. Réinvitation : nouvel identifiant utilisateur, sans restauration de grant.
- Dernier administrateur : pas de nouvel exercice dans cette reprise, pour conserver intacts les propriétaires synthétiques initiaux. Le refus historique de démotion ci-dessus reste une preuve distincte.

Le navigateur relay a aussi exercé une connexion Google réelle du compte de test Hypersimple dans A : choix du compte, consentement d’identité, retour sur une session membre existante, sans grant outils enregistré. Cela prouve un retour de connexion, pas une nouvelle inscription sur invitation ni les autres scénarios Google.

## Reprise — blocage observé le 15 novembre 2026

Sur une session Google de la veille, encore dans sa durée affichée, la navigation vers A puis le démarrage du flux outils ont bloqué. Reproduction hors navigateur avec le cookie de cette session : requête GET vers A interrompue après huit secondes ; sans cookie, A répond HTTP 200. B répond dans le navigateur relay ; A répond dans un navigateur isolé sans cette session. Le blocage est donc également observable hors relay avec ce cookie, et n’est pas seulement un problème de navigation Chrome.

Cause non établie à ce stade ; renouvellement de session, accès PostgreSQL et attente réseau sont des hypothèses, pas des conclusions. Aucun grant outils réussi ni révocation Google revendiqué pendant cette reprise. La copie privée temporaire du cookie n’est pas un asset publiable.

Avant arrêt du diagnostic, un client `pg` indépendant a aussi atteint son délai de dix secondes. PostgreSQL répondait à l’intérieur du conteneur, sans connexion applicative ni verrou bloquant observé ; le port TCP publié était accessible, sans preuve de handshake PostgreSQL réussi. Un problème de transport/publication Docker reste une hypothèse non démontrée ; aucun défaut Better Auth n’est établi. Aucune correction ni relance supplémentaire effectuée. La copie privée temporaire du cookie a été supprimée.

## Décision et limites maintenues

La [résolution acceptée par le porteur](https://github.com/hypersimple-ch/hyperdesk/issues/26#issuecomment-6883256724) retient cette direction sans essais supplémentaires à ce stade. Les essais ont été arrêtés après découverte de cette résolution concurrente ; aucune qualification complète déduite de la clôture.

Restent notamment non démontrés par cette reprise : effets réels de révocation Google entre clients/instances, matrice complète d’inscription Google et séparation connexion/outils, suppression de grants préalablement peuplés, vrais outils/jobs Google, isolation de processus et délivrance réelle des emails. Les actions différées sont synthétiques et process-locales ; les observations ne prouvent pas toutes les courses concurrentes possibles. Ce prototype ne doit pas être repris tel quel comme produit.
