# Hyperdesk — réutilisation UI avec Mastra + AgentController

Recherche primaire statique du 13 novembre 2026. Planification uniquement : aucune installation, exécution de modèle, build, test, modification de production ou de GitHub. Les capacités décrites sont observées dans les contrats/sources, **pas une intégration exécutée**.

## Synthèse

**AgentController fournit un vrai backend conversationnel et son client HTTP/SSE ; il ne fournit pas à lui seul l’interface produit Hyperdesk.** On peut réutiliser un produit chat complet ou composer une interface à partir de composants matures sans réimplémenter sa boucle agent. Les deux approches ne réutilisent pas les mêmes couches.

- **LibreChat** : demeure un produit complet intéressant et MIT. La configuration d’un custom endpoint constitue une route de transport/modèle, **pas un adaptateur AgentController riche démontré**. Aucun point public remplaçant ensemble orchestration, approvals et historique par Controller n’a été établi dans les surfaces étudiées. Ne pas conclure « incompatible » ; ne pas promettre non plus « juste YAML ». La qualification sans fork reste ouverte.
- **Open WebUI** : ses **Pipe Functions + événements bidirectionnels** constituent la piste la plus concrète pour conserver un produit chat upstream intact devant un runtime externe. Ce n’est pas limité au texte : statuts, citations, fichiers, confirmations/input et embeds existent. Mais le contrat complet — arrêt du run distant, reconstruction des approbations, branches et autorité historique — reste à qualifier. La licence comporte une contrainte de branding.
- **assistant-ui + client officiel Controller** : contrat public particulièrement adapté pour afficher un état externe et transmettre les actions sans deuxième boucle. C’est **de la composition UI et du code applicatif**, pas un produit complet prêt à configurer ni une stack React/Node déjà approuvée. La persistance des variantes et les fonctions produit restent à posséder.
- **Mastra officiel** : `@mastra/client-js` expose bien Controller ; `@mastra/react` expose des hooks Agent et des composants de messages. La Factory a une véritable UI Controller, mais son package est **privé/interne**, pas un SDK produit drop-in démontré. Ne pas confondre ces trois surfaces.

**Recommandation de qualification, pas sélection à la place de l’utilisateur :** conserver en premier la préférence de réutilisation produit et examiner une intégration **Open WebUI Pipe sans fork** sur le contrat complet ; donner à LibreChat une qualification ciblée de sa seam de runtime externe plutôt que le rejeter. Garder **assistant-ui + client officiel Controller** comme option explicite si aucune UI produit ne conserve les garanties sans patch fournisseur. Ne pas lancer un fork indispensable et ne pas considérer une démo OpenAI-compatible comme validation de ces options.

## 1. Ce qui change par rapport au rapport précédent

Le [rapport précédent figé](https://github.com/hypersimple-ch/hyperdesk/blob/535054e13d0b9c03403ade96fa4243eb15c1e5b1/docs/research/hyperdesk-chat-reuse.md) a été relu via l’API GitHub authentifiée (le raw public répond 404 pour ce dépôt privé). Il recommandait un **fork LibreChat conservant son propre moteur agent**, et rejetait la composition UI car elle reconstruisait trop de mécanique conversationnelle.

Ce raisonnement ne se transpose pas tel quel :

1. La direction maintenant préférée est **Mastra + AgentController**, sous qualification.
2. Un fork fournisseur indispensable au lancement est exclu.
3. Controller fournit maintenant explicitement sessions, événements riches, contrôle du run, approvals et client HTTP. Une UI composée n’a donc pas à reconstruire toute cette mécanique.
4. Ajouter Controller *derrière un agent LibreChat/Open WebUI qui exécute encore sa propre boucle* n’est pas le même choix que réutiliser leur UI comme shell.

Les qualités produit/licence/branches du rapport précédent restent utiles ; sa recommandation de fork n’est **pas reconduite**. Les besoins d’identité, entreprises, mémoire personnelle/entreprise et crédits ne doivent pas être réattribués au framework/UI.

### Pins

| Source | Pin examiné | Portée |
|---|---|---|
| Mastra | `0109a0301506be0ea7b03b00acd24f5b209c616d` | Même pin que la note Controller ; core 1.84.0-alpha.0, **pas une release stable revendiquée** |
| LibreChat | `fad2c51da41bb46c9cdd44a720cea4df0d47876b` | HEAD observé pendant cette recherche ; le rapport précédent utilisait `2e6b23cb08b99b2b682ad83d92148c64e40e53f7` |
| Open WebUI | `b0e6098e940942281d9c83f3529ea117287a3a22` | HEAD observé, identique au pin du rapport précédent |
| assistant-ui | `c9cc1b7d292eda5c2131de9e7c5b0d74a402426f` | HEAD observé ; certaines API sont explicitement expérimentales |

Aucun audit exhaustif des deltas, des dépendances ou de sécurité. La note locale `mastra-agentcontroller-fit.md` sert de contexte ; les conclusions techniques ci-dessous renvoient aussi aux sources primaires immuables.

## 2. Contrat à préserver : pas seulement des tokens

Le [client Controller officiel M1](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/docs/src/content/en/reference/client-js/agent-controller.mdx) expose :

- `create`, `subscribe` SSE, `sendMessage`, `steer`, `followUp`, `abort` ;
- `approveTool(toolCallId, approved)` et `respondToToolSuspension(toolCallId, resumeData)` ;
- `state`, `listThreads`, `switchThread`, `createThread`, `cloneThread`, rename/delete et `listMessages` ;
- événements `message_start/update/end`, deltas de reasoning/parts, `tool_input_*`, `tool_start/update/end`, approbation/suspension, `display_state_changed`, événements de threads et événements OM observation/réflexion/activation/statut.

**Reconnexion ≠ replay** : le contrat précise qu’il faut relire `state()` **et** `listMessages()` après reconnexion. Un adaptateur qui ne réhydrate que le texte perd une partie de l’état et des actions en attente. La [Session M2](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/docs/src/content/en/reference/agent-controller/session.mdx) qualifie `displayState` de snapshot canonique de rendu. Pour une UI à messages, conserver messages/parts et état Controller ensemble ; ne pas utiliser l’extracteur plain-text comme représentation canonique.

### Frontière d’autorité proposée — architecture à qualifier

- **Mastra/Controller + store choisi** : exécution et transcript/contexte effectif des threads.
- **Hyperdesk** : authentification, entreprise/propriétaire, acteur réel et utilisateur effectif, autorisations, liens vers compte Google personnel, consentements d’actions, mémoire personnelle/entreprise et crédits gouvernés.
- **UI/adaptateur** : projection de rendu et traduction des intentions ; jamais une seconde boucle LLM/outils.
- **Variantes** : un seul propriétaire de la relation branche/parent et du head sélectionné. Si Hyperdesk doit stocker ces métadonnées autour de threads Mastra, elles référencent les messages/threads canoniques ; elles ne constituent pas un deuxième transcript modifiable indépendamment.

Un cache UI ou une projection persistée n’est pas automatiquement une deuxième autorité. Il le devient si edit/rerun/delete/restore s’effectuent dans deux bases sans règle canonique. Envoyer à chaque tour tout le transcript du shell puis le faire réenregistrer comme nouveau contenu dans Controller n’est pas une solution correcte.

## 3. LibreChat : vrai produit, seam Controller non établie

### Ce qui est réellement configurable

Les [profils d’endpoints L1](https://github.com/LibreChat-AI/LibreChat/blob/fad2c51da41bb46c9cdd44a720cea4df0d47876b/docs/endpoint-overrides.md) permettent d’ajouter/retirer/configurer des endpoints par principal. L’[initialisation custom L2](https://github.com/LibreChat-AI/LibreChat/blob/fad2c51da41bb46c9cdd44a720cea4df0d47876b/packages/api/src/endpoints/custom/initialize.ts) construit une configuration LLM/provider — URL, credentials, headers, paramètres et transport compatible OpenAI ou Anthropic. C’est une seam publique utile pour joindre un service adapté.

**Ce qu’elle ne démontre pas :** que LibreChat comprend `display_state_changed`, un `tool_approval_required` Controller, la reprise d’une Session, ou les opérations de threads Mastra. Un proxy peut traduire texte/reasoning/outils dans un dialecte compatible ; l’existence de cette traduction et des actions retour reste du code à qualifier.

### Risque concret de double orchestration

Le [client agents L3](https://github.com/LibreChat-AI/LibreChat/blob/fad2c51da41bb46c9cdd44a720cea4df0d47876b/api/server/controllers/agents/client.js) importe `createRun`, les checkpoints, policies d’approbation, gestion mémoire et steering LibreChat. L’[initialisation agents L4](https://github.com/LibreChat-AI/LibreChat/blob/fad2c51da41bb46c9cdd44a720cea4df0d47876b/api/server/services/Endpoints/agents/initialize.js) assemble ses outils et son AgentClient. Ce sont des fonctionnalités utiles si ce moteur reste canonique ; elles ne prouvent pas son remplacement public par Controller.

**[INFERENCE]** Utiliser Controller comme « outil » d’un agent LibreChat laisse deux orchestrations et ne répond pas à la direction retenue. Émettre ses appels outils comme de nouveaux appels à exécuter côté LibreChat serait également incorrect.

### Classification bornée

| Besoin | Niveau établi |
|---|---|
| Endpoint, modèle présenté, headers, restrictions de catalogue | **Configuration** réelle [L1,L2] |
| Proxy Controller → dialecte modèle, IDs/auth serveur | **Adaptateur applicatif possible**, mais pas de contrat riche complet validé |
| Afficher et répondre aux approvals Controller, stop distant, resync et variantes canoniques | **Inconnu** par les seams publiques étudiées ; pas livré par le seul custom endpoint |
| Modifier directement son client SSE, routes conversations/abort ou moteur pour ce raccord | **Fork fournisseur** si nécessaire ; cette route est exclue, pas recommandée |

**Conclusion LibreChat : non qualifié actuellement pour « produit complet + Controller riche + zéro fork indispensable », pas déclaré incompatible.** Un plugin d’approbation d’outils interne LibreChat ne prouve pas un plugin de remplacement du moteur/historique. Sa licence [MIT L5](https://github.com/LibreChat-AI/LibreChat/blob/fad2c51da41bb46c9cdd44a720cea4df0d47876b/LICENSE) est favorable ; elle ne crée pas une seam technique.

## 4. Open WebUI : une extension publique réellement orientée runtime externe

### Seam établie

La [fonction Pipe O1](https://github.com/open-webui/open-webui/blob/b0e6098e940942281d9c83f3529ea117287a3a22/backend/open_webui/functions.py#L190-L350) reçoit, si déclarés dans sa signature, `__user__`, `__chat_id__`, `__message_id__`, `__session_id__`, `__request__`, `__event_emitter__`, `__event_call__`, fichiers et métadonnées. Elle peut rendre un générateur async ou `StreamingResponse`. **Une Pipe peut donc être un adaptateur transport vers Controller plutôt qu’un nouvel agent.** Le mapping doit joindre la Session autorisée, envoyer seulement l’intention nouvelle et traduire ses événements.

Les événements ne sont pas limités au texte : les [handlers UI O2](https://github.com/open-webui/open-webui/blob/b0e6098e940942281d9c83f3529ea117287a3a22/src/lib/components/chat/Chat.svelte#L1535-L1835) traitent confirmations/input, statuts, fichiers et embeds ; le [caller socket O3](https://github.com/open-webui/open-webui/blob/b0e6098e940942281d9c83f3529ea117287a3a22/backend/open_webui/socket/main.py#L1772-L1888) fournit les réponses interactives. **[INFERENCE]** Une Pipe peut afficher une approbation Controller et transmettre la réponse à `approveTool`, sans exécuter elle-même l’outil. Il faut fermer par défaut sur timeout, déconnexion, carte périmée et changement d’identité. Une boîte OK/Cancel n’est pas à elle seule une approbation métier durable liée au compte Google/arguments/révision.

### Éviter explicitement sa boucle d’outils

Le [middleware O4](https://github.com/open-webui/open-webui/blob/b0e6098e940942281d9c83f3529ea117287a3a22/backend/open_webui/utils/middleware.py#L5124-L5235) collecte les `delta.tool_calls` et [les exécute dans sa boucle O5](https://github.com/open-webui/open-webui/blob/b0e6098e940942281d9c83f3529ea117287a3a22/backend/open_webui/utils/middleware.py#L5748-L5948). **Ne pas transmettre les tool calls Controller comme commandes à exécuter par Open WebUI.** Les outils restent exécutés dans Mastra ; leur projection doit être un rendu, pas un appel fournisseur non satisfait. Désactiver les enrichissements mémoire/RAG/outils natifs qui créeraient un contexte ou une exécution concurrents.

Le guide officiel live [Pipe](https://docs.openwebui.com/features/extensibility/plugin/functions/pipe/) avertit explicitement de ce problème pour les agents self-contained et propose des blocs `details type="tool_calls"`. C’est une possibilité de rendu structuré, **pas preuve que toutes les cartes/pending approvals Controller survivent à reload**. Les liens O4/O5 sont les preuves immuables de la boucle ; le guide live n’est pas un pin.

### Les trois difficultés restantes

1. **Annulation réelle** : le [bouton Stop O6](https://github.com/open-webui/open-webui/blob/b0e6098e940942281d9c83f3529ea117287a3a22/src/lib/components/chat/Chat.svelte#L4808-L4861) arrête les tâches du shell et son transport. Le middleware ferme l’itérateur dans son [chemin de cancellation O7](https://github.com/open-webui/open-webui/blob/b0e6098e940942281d9c83f3529ea117287a3a22/backend/open_webui/utils/middleware.py#L6500-L6546). **[INFERENCE]** Une Pipe async peut tenter d’appeler `Controller.abort()` à cette frontière, mais son déclenchement fiable et le routage du bon run n’ont pas été exercés. Couper SSE seul n’arrête pas un run distant.
2. **Historique/branches** : le shell conserve sa propre arborescence. Il faut relier chat/message/parent à thread/message Controller et qualifier edit/rerun/switch/reload/delete. Une synchronisation silencieuse de deux historiques éditables n’est pas acceptable. Aucune seam publique complète d’autorité historique distante n’a été démontrée ici.
3. **Approvals/reconnexion** : la confirmation socket interactive fournit un retour utilisateur, pas une boîte de réception durable des approbations d’un Controller reconstruit. La Pipe doit relire son état et les messages, réafficher les cartes encore valides et empêcher les réponses stale ; chemin sans patch UI encore inconnu.

**Classification :** configuration du shell + **plugin Pipe public** + **adaptateur applicatif réel** ; **aucun fork démontré indispensable pour un premier raccord riche**, mais **zéro fork pour tout le contrat pilote non encore prouvé**. Extensions Python = code opérateur privilégié, pas sandbox. Les préoccupations de tenant/impersonation du rapport antérieur ne disparaissent pas : séparer un backend Hyperdesk ne sécurise pas automatiquement les routes de fichiers/historique du shell.

[Licence O8](https://github.com/open-webui/open-webui/blob/b0e6098e940942281d9c83f3529ea117287a3a22/LICENSE#L20-L34) : maintien du branding sauf exceptions, notamment ≤50 personnes dans une fenêtre mobile de 30 jours, permission écrite ou licence enterprise appropriée. Ne pas supposer un quota distinct par entreprise. Open WebUI est ici une option de **réutilisation de produit à licence spécifique**, pas un choix OSS permissif équivalent à MIT.

## 5. Interface Hyperdesk composée : assistant-ui et surfaces Mastra officielles

### assistant-ui : contrat adapté, pas produit complet

Le [contrat ExternalStoreAdapter A1](https://github.com/assistant-ui/assistant-ui/blob/c9cc1b7d292eda5c2131de9e7c5b0d74a402426f/packages/core/src/runtimes/external-store/external-store-adapter.ts) expose messages/répertoire, `isRunning`, `onNew`, `onCancel`, `onEdit`, `onReload`, `onResumeToolCall`, `onRespondToToolApproval` et callbacks de threads. La [documentation figée A2](https://github.com/assistant-ui/assistant-ui/blob/c9cc1b7d292eda5c2131de9e7c5b0d74a402426f/apps/docs/content/docs/runtimes/custom/external-store.mdx) décrit l’hôte comme propriétaire de l’état et le runtime comme pont de rendu/actions.

Point important : `unstable_enableToolInvocations` est **false par défaut** et le commentaire explique que l’activer au-dessus d’une exécution existante pourrait exécuter les callbacks deux fois [A1]. Avec Controller, garder les outils côté serveur et utiliser les callbacks d’approbation/reprise seulement comme commandes authentifiées. Ce runtime UI n’est donc pas intrinsèquement une deuxième boucle agent.

| Surface Controller | Assemblage proposé, non exécuté |
|---|---|
| Messages/deltas/reasoning/tools | Projection parts Mastra → parts UI, IDs stables et états pending/running/complete/error ; cartes d’outils dédiées |
| `displayState` + événements OM | État complémentaire pour statut, approbations et signal de condensation ; composants Hyperdesk, pas texte inventé par le modèle |
| `approveTool` / suspension | Callbacks retour du runtime vers façade Hyperdesk autorisée puis Controller ; ne pas utiliser un résultat client pour contourner la gate serveur |
| `abort` | `onCancel` appelle la Session/run autorisée ; arrêt UI et arrêt serveur distingués |
| Threads/history/reconnexion | Adapters de liste/actions → méthodes Controller ; réhydratation messages + état après reconnexion, stockage UI de projection seulement |
| Variantes/edit/rerun | UI de branche fournie ; modèle de branches persistant et opérations backend à définir/qualifier |

**Variantes : limite explicite.** A2 sait afficher un arbre `id + parentId` et persister le head ; Controller M1 expose `cloneThread` mais sa signature documentée ne propose pas de coupure à un message donné ni une API complète edit/rerun branch-aware. **Clone intégral ≠ branche à un tour arbitraire.** L’app doit qualifier une composition publique de stockage/threads Mastra pour cette opération, sans modifier l’implémentation fournisseur et sans créer un transcript parallèle. Ce point reste ouvert dans **toutes** les options, même si le shell sait déjà dessiner des branches.

Plusieurs hooks de branches/thread-list d’A1 sont explicitement `unstable`/expérimentaux : surface publique, mais pas contrat de stabilité long terme promis. Ne pas brancher un second history cloud assistant-ui par défaut : choisir la persistance canonique existante. Licence [MIT A3](https://github.com/assistant-ui/assistant-ui/blob/c9cc1b7d292eda5c2131de9e7c5b0d74a402426f/LICENSE).

### Le connecteur « Mastra » assistant-ui ne prouve pas Controller

Le [guide Mastra separate-server figé A4](https://github.com/assistant-ui/assistant-ui/blob/c9cc1b7d292eda5c2131de9e7c5b0d74a402426f/apps/docs/content/docs/integrations/frameworks/mastra/separate-server.mdx) raccorde `AssistantChatTransport` à `chatRoute` de `@mastra/ai-sdk` sur un **Agent enregistré**. Il ne montre pas `getAgentController().session()`. Ne pas annoncer une intégration Controller clé en main sur cette seule base. Le chemin pertinent ici est le client M1 et un adapter ExternalStore, sauf qualification ultérieure d’un transport Controller spécifique.

### Mastra livre aussi une UI/client officiels, à distinguer

- **Client public Controller** : M1 est la seam privilégiée, déjà HTTP/SSE et actions typées, pas besoin de reconstituer son protocole depuis un exemple.
- **`@mastra/react` existe réellement** : [manifeste M3](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/client-sdks/react/package.json) avec exports `./chat`, `./ui`, Apache-2.0 ; [exports UI M4](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/client-sdks/react/src/ui/index.ts) de Message/MessageFactory et autres primitives. Les [hooks M5](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/client-sdks/react/src/agent/hooks.ts#L960-L995) appellent `agent.stream`, et leurs approbations reprennent l’Agent ; ce n’est pas preuve d’un hook Controller drop-in. On peut qualifier ses composants de rendu sans adopter ce hook comme orchestrateur.
- **Factory UI réelle** : [package M6](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/mastracode/factory-ui/package.json) nommé `@internal/factory-ui`, `private:true`, SPA React MastraCode. Son [client M7](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/mastracode/factory-ui/src/ui/domains/chat/services/agentControllerClient.ts#L1-L53) emploie précisément `MastraClient.getAgentController` : preuve qu’une UI officielle utilise Controller. **Pas preuve d’un produit généraliste embeddable via API publique.** Copier/extraire ses hooks internes revient à posséder du code et son suivi upstream ; incompatible avec la promesse « rien à maintenir » et pas retenu comme raccourci sans fork.

## 6. Comparaison décisionnelle bornée

| Option | Réutilisation réelle | Code Hyperdesk restant | Statut zéro fork indispensable |
|---|---|---|---|
| LibreChat + custom endpoint | Produit chat complet, branches, identité/config existantes | Adapter protocole riche ; seam retour actions/historique non établie ; politique application | **Non qualifié**, pas incompatibilité prouvée |
| Open WebUI + Pipe | Produit chat complet, extension serveur, rendu/interaction événements | Pipe Controller ; mapping IDs/branches ; cancel, approvals durables, autorité history ; backend politique | **Plausible par seam publique**, qualification complète nécessaire ; branding/licence à accepter |
| assistant-ui + client Controller | Primitives conversationnelles, branche UI, tool UI, runtime externe, client HTTP fourni | Interface produit, adapter parts/état/actions/threads, backend identité/politiques et variantes persistées | **Composition publique sans fork démontrée au niveau API** ; produit complet non livré ni option déjà approuvée |
| `@mastra/react` composants + client Controller | Rendu Mastra et client natifs | Même responsabilité produit/adaptation ; qualification des composants Controller | Public, **pas package UI Controller complet prouvé** |
| Extraction Factory / patches frontend fournisseur | UI de référence existante | Entretien d’internals et suivi versions | **Ne satisfait pas la stratégie souhaitée sans qualification d’un vrai contrat public** |

## 7. Conditions de qualification avant choix — pas des résultats déjà obtenus

Une qualification future bornée devrait démontrer, sans patch fournisseur et sans changer le périmètre du pilote :

1. Un seul appel `sendMessage`, une seule boucle Mastra, aucun appel auxiliaire natif caché du shell ; affichage live texte/reasoning/outils avec leurs IDs/états.
2. Une approbation d’action Google montre compte personnel et arguments pertinents ; réponse autorisée envoyée à Controller ; deny n’exécute pas ; aucun outil n’est réexécuté par la UI.
3. Stop interrompt le **run Controller concerné**, pas seulement son transport ; ne pas promettre l’annulation d’un effet externe déjà réalisé.
4. Reload/reconnexion reconstituent messages, état et approbation encore valide sans événement rejoué supposé ; carte périmée refusée.
5. Changement de thread, variante à un tour antérieur et rerun préservent les autres branches ; rechargement retrouve le même head ; aucune deuxième autorité historique.
6. La condensation est explicitement signalée à partir des événements/états OM réellement configurés ; une animation d’attente générique n’est pas ce signal.
7. Identités tenant/user/session/thread sont vérifiées côté application, avec acteur réel distinct en impersonation ; mémoire personnelle/entreprise séparée et credits externes gouvernés ne sont pas dérivés de champs browser libres.

**Conclusion :** réutiliser un produit complet reste une préférence légitime et Open WebUI possède ici une seam publique plus directement pertinente qu’un endpoint modèle générique. LibreChat mérite une réponse ciblée sur ses extensions, pas une déclaration d’impossibilité. La composition assistant-ui/Mastra est une option cohérente avec Controller et avec l’interdiction de fork, mais demande une approbation explicite de ce niveau d’assemblage produit. **Aucune des trois routes n’est certifiée de bout en bout par cette recherche statique.**
