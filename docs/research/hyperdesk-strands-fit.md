# Strands : ce que Hyperdesk peut garder, enlever et remplacer

**Approfondissement, pas choix de socle.** Lecture statique du seul snapshot `c17c933a4b564adc1e4f580cbc3e4303e47a6897`. Aucun install, exécution, test ou appel d’inférence. Les exemples ci-dessous sont du **pseudocode d’assemblage non exécuté**, fondé sur les signatures publiques ; ils ne prouvent pas compatibilité fournisseur, sécurité ou production.

## 1. Deux couches différentes

| Couche | Ce qu’elle apporte | Ce qu’elle n’impose pas |
|---|---|---|
| **Harness** `strands_harness.create_harness(…)` | Factory de profil : modèle/résolution provider, prompt harness, built-ins, mémoire fichiers, skills, environnement, snapshots et contexte `auto`. Retourne un **Agent normal**. | Aucun terminal obligatoire ; builtin_tools/memory/skills/plugins sont désactivables séparément. Les kwargs Agent sont transmissibles. [F] |
| **SDK** `strands.Agent(…)` | Boucle modèle/outils, streaming, cancel, hooks/middleware, sessions/memory/context components injectables. | Pas les mêmes défauts : `memory_manager=None`, `session_manager=None`, plugins=None ; `context_manager=None` signifie fallback SlidingWindowConversationManager, **pas** le contexte `auto` Harness. [A] |

**Conséquence :** garder la factory n’oblige pas à garder le bundle coding ; utiliser Agent directement ne demande pas de réécrire la boucle, mais oblige à sélectionner soi-même davantage de composants déjà fournis. Ce n’est pas « Harness ou moteur maison ».

## 2. Retrait exact du bundle sans perdre contexte et sessions

| Besoin | Paramètre public | Nuance importante |
|---|---|---|
| Enlever tous les built-ins Harness | `builtin_tools=[]` | `tools=[]` seul **ne suffit pas** : les outils consommateurs s’ajoutent aux built-ins. Une liste builtin_tools épingle exactement les noms ; un mapping modifie le set par défaut. [F] |
| Enlever seulement délégation | `builtin_tools={"subagent": False}` | Enlever subagent retire ce tool Harness ; `builtin_tools=[]` le retire aussi. Ne pas fournir d’Agent.as_tool, plugin ou outil métier qui redélègue si l’objectif est aucune délégation exposée. [F] |
| Enlever mémoire fichiers | `memory=False` | Ne retire ni session ni contexte. Ne pas passer simultanément memory_manager ou MemoryManager via `memory` si l’intention est aucune mémoire : le composant explicite a priorité. [F] |
| Enlever skills | `skills=False` | Ne pas ajouter un AgentSkills par `plugins` : une instance explicitement fournie gagne sur le sucre factory. [F] |
| Enlever environnement/date/cwd/AGENTS.md | `builtin_plugins=[]` | Le plugin `environment` est un défaut Harness ; tools=[] ne retire pas cette injection. Les consumer plugins restent séparés. [F] |
| Enlever background tasks | `background_tasks=False` | Réduit les mécanismes d’exécution arrière-plan ; supprimer subagent reste un choix distinct. [F] |
| Garder contexte | `context_manager="auto"` ou config/instance | Indépendant de mémoire/skills/built-ins. Le ContextManager peut ajouter **son propre outil** `retrieve_context` ; zéro built-in ne signifie donc pas zéro outil final. [C] |
| Garder sessions | `session={"id":identifiant_serveur,"dir":racine_controlee}` | Sans id, la factory crée un nouvel id à chaque construction ; aucun auto-resume magique. Snapshot fichier et stash contexte partagent le Storage, avec namespaces distincts. [F] |
| Remplacer le prompt coding/harness | `system_prompt=prompt_generaliste` | Remplace le prompt complet ; `instructions=…` seul ajoute un bloc après le contrat Harness. [F] |

**Borne de la suppression :** l’Agent SDK enregistre encore un plugin interne `AgentDelegation` s’il n’en trouve pas. La suppression de l’outil `subagent` ne prouve donc pas la disparition de tout support interne de délégation. En revanche, rien dans cette branche n’ajoute à lui seul le tool Harness `subagent` qu’on vient de retirer. Formuler l’objectif comme « aucune délégation offerte au modèle », pas « aucun code de délégation chargé ». [A, lignes 630–639]

## 3. Profil Hyperdesk minimal, assemblage et non implémentation produit

```python
# PSEUDOCODE NON EXÉCUTÉ.
# approved_model : instance publique Model, endpoint/capacités approuvés.
# approved_tools : outils métier contrôlés, sans shell ni délégation.
# approval_handlers : politiques/interventions applicatives réellement raccordées.
# session_id : identité opaque résolue par le serveur, pas choisie par le modèle.

agent = create_harness(
    model=approved_model,
    system_prompt=hyperdesk_system_prompt,
    tools=approved_tools,
    builtin_tools=[],
    builtin_plugins=[],
    skills=False,
    memory=False,
    background_tasks=False,
    context_manager="auto",
    session={"id": session_id, "dir": controlled_session_root},
    interventions=approval_handlers,
    callback_handler=None,
    retry_strategy=None,  # une tentative de la stratégie SDK ; pas preuve zéro retry transport
)

# API fournie : invoke_async / stream_async ; durée de vie et shutdown à gérer.
# Le serveur possède auth, sessions, décisions humaines et attribution des appels.
```

Cet assemblage **garde la boucle, la compaction/offloading natifs et les snapshots**, sans mémoire fichiers ni outils coding/subagent. `callback_handler=None` évite le callback d’impression par défaut. Un Model déjà construit doit porter ses réglages reasoning/cache/context window : les options sugar Harness ne reconfigurent pas nécessairement cette instance. [F,A]

**MCP reste livré** : ajouter `mcp_servers={…}` (ou les clients MCP publics) et contrôler leurs outils. Par défaut Harness, un serveur qui ne démarre pas peut donner zéro outil sans faire échouer la construction ; `continue_on_error:false` rend l’échec fatal pour ce serveur. Ce n’est donc pas encore le contrôle fail-closed des droits/outils Hyperdesk. [F]

## 4. Mémoire : backend réellement interchangeable, manager de type précis

### Ce qui est fourni

`strands.memory` exporte publiquement **MemoryManager, MemoryStore, MemoryEntry, ExtractionConfig, ModelExtractor et types d’injection**. Le manager assemble déjà : recherche, injection, outils mémoire, déclencheurs d’extraction et coordination arrière-plan. Pas besoin d’écrire ces mécanismes génériques. [M0,M1]

- `memory={"stores":[store]}` remplace le FileMemoryStore sous la **politique Harness** : injection active aux user turns, search_memory actif, add_memory désactivé.
- `memory=MemoryManager(…)` ou `memory_manager=MemoryManager(…)` utilise l’instance telle quelle ; ce manager explicite n’est pas forwardé aux delegates. Pour les stores montés par la factory, les delegates reçoivent une vue read-only. [F,M3]
- `MemoryManager(stores=[…], injection=…, search_tool_config=…, add_tool_config=…)` permet de choisir query/format/timing et outils. L’injection ne modifie pas l’historique durable ; ses erreurs de query/format sont **fail-open** (injection sautée), pas une garde de sécurité. [M1,M2]

### Remplacement : ce qui est prouvé et ce qui ne l’est pas

**Backend mémoire : vrai contrat structurel public `MemoryStore`** : attributs name/description/max_search_results/writable/extraction, `async search(query,options)->list[MemoryEntry]`, éventuellement `add`, `add_messages`, `initialize`, `get_tools`. [M2]

**Manager : type concret public, pas protocole universel.** Agent accepte une instance `MemoryManager` (donc une sous-classe) ou un dict auto-wrappé ; il rejette l’objet arbitraire qui ne correspond pas. On peut remplacer l’instance/son implémentation publique compatible, mais ne pas vendre cela comme une ABC MemoryManager indépendante de tout lifecycle. Pour un backend différent, **MemoryStore est la seam la plus étroite et explicitement conçue**. [A, lignes 654–671]

### Honcho/Hindsight : adaptation possible, pas intégration déclarée déjà prête

Le contrat autorise ce raccordement **sans modifier la boucle** ; aucune intégration Honcho/Hindsight Strands particulière n’a été vérifiée dans cette note.

| Adaptateur à écrire | Ce qui reste fourni par Strands |
|---|---|
| Lier credentials, endpoint et namespace utilisateur/bank/peer à l’instance store ; le modèle ne choisit pas ce scope | Recherche/injection orchestrées par MemoryManager |
| Traduire `search` en recall moteur, puis convertir résultat/metadata vers MemoryEntry | search_memory et format/query/injection configurables |
| Pour ingestion brute : implémenter `add_messages` et configurer extraction sans extractor client | Batching/triggers fournis ; extraction sémantique déléguée au moteur, donc **pas de LLM d’extraction Strands supplémentaire** |
| Ou `add` avec `ModelExtractor` si l’on veut extraire côté Strands | Extractor modèle et coordination livrés ; un appel IA auxiliaire demeure |
| Préserver roles, séquences et idempotence, définir sémantique erreurs/flush/OFF/purge et mapping consentement | Le contrat avertit : extraction at-least-once ; séquences par message réutilisées dans les retries mais remises à zéro par run |

Les seqs seules ne sont donc pas une clé durable : combiner avec un identifiant de run réellement unique. Purge/correction/restauration des dérivés et garanties du moteur externe ne sont pas ajoutées automatiquement par MemoryStore. [M2]

## 5. Contexte : trois niveaux publics, backstop à ne pas généraliser

### A. Régler les stratégies livrées

`auto` signifie : résultats outils >1500 tokens réduits en aperçu 750 ; résumé à 85% de la fenêtre en préservant quatre messages récents. Configurer `Offload.*.when(…)` change les seuils, cibles et rétention ; preset proactive_summarization=70% est **un autre** réglage. [C,C0]

`SummarizeConfig` accepte un `model` et `system_prompt`. Priorité modèle de résumé : **strategy.model > agent.aux_model > agent.model**. On peut donc changer le résumeur/prompt sans remplacer le manager. [CS]

### B. Remplacer une stratégie ou fournir un ContextManager

**`ContextStrategy` est un Protocol public** : `name` et `async apply(ContextState)->bool`. ContextState expose messages mutables, agent, utilization, overflow, stash et invocation_context. Une stratégie maison peut donc fournir son propre algorithme de sélection/résumé en conservant l’offloading/session/boucle existants. [CT]

Agent/Harness accepte un **ContextManager concret** ou une config de celui-ci ; ce n’est pas l’acceptation de n’importe quel objet duck-typed manager. Le constructeur standard ajoute toujours `EmergencyTruncateStrategy` après toutes les stratégies fournies, même `strategies=[]`. Il ne se déclenche que si l’overflow persiste après elles. **Aucune option `disable_emergency` n’est exposée dans ce constructeur.** Modifier `_strategies` serait un patch de détail privé, pas le contrat recommandé. [C]

### C. Remplacer toute la gestion : route publique différente

**EmergencyTruncate n’est pas une obligation universelle du runtime Strands.** La route publique `Agent(context_manager=False, conversation_manager=mon_manager)` (ou les kwargs correspondants à create_harness) conserve le `ConversationManager` fourni ; `False` sans manager donne NullConversationManager. Avec `context_manager=None`, un ConversationManager fourni est aussi conservé, sinon fallback SlidingWindow. Avec `context_manager="auto"/instance/config`, le co-fourni conversation_manager est ignoré. [C, lignes 165–190 ; A]

`ConversationManager` est une **ABC publique** : get_state/restore_from_session, apply_management/reduce_context ; seuil proactif configurable. Elle permet une gestion entière différente sans remplacer la boucle. Le `SummarizingConversationManager` déjà livré accepte summary_ratio, preserve_recent_messages, summarization_agent/prompt et compression_threshold. **Son propre fallback de troncature existe aussi** : choisir ce composant livré ne signifie donc pas « aucun fallback ». Un ConversationManager maison peut choisir une autre politique d’échec ; il faut alors implémenter cette politique, pas le driver. [CM,SCM]

**Contrepartie importante :** cette route n’utilise plus le ContextManager expérimental/stash/retrieve_context tel quel. On conserve boucle/sessions mais on choisit un **autre mécanisme de contexte**. Pour supprimer seulement EmergencyTruncate en gardant exactement tout le reste du ContextManager standard, aucune option publique directe n’est démontrée ici. Sous-classer une classe publique ne rend pas ses champs/méthodes privés stables. [C,CM]

**Sessions :** ContextManager auto ne peut pas être combiné avec RepositorySessionManager (dont FileSessionManager/S3SessionManager) ; Agent l’interdit. SnapshotSessionManager est la composition livrée utilisée par Harness. Ne pas choisir un store session par son nom sans ce contrôle de compatibilité. [A, lignes 437–443 ; F]

## 6. Autres remplacements publics, sans fork démontré

| Surface | Contrat disponible | Travail et limite |
|---|---|---|
| Modèle/transport | `Model` ou ModelRouter injecté à Agent/factory ; config et stream du modèle, méthode summarize du modèle | Adapter le protocole provider, messages/tools/reasoning/usage/abort. Un baseURL seul ne prouve pas fidélité du dialecte. Un modèle stateful est incompatible avec un context_manager actif : Agent vérifie ce cas. [A,MO] |
| Session | `SessionManager` ABC et instances dans session/session_manager ; SnapshotSessionManager prêt | initialize/append_message/sync_agent/redact_latest_message ; si backend custom, respecter lifecycle/reprise. Snapshot ≠ ledger des effets Google ni garantie exactly-once. [SE,F] |
| Exécution outils | `tool_executor: ToolExecutor`, implementations concurrent/sequential ; hooks/interventions/ExecuteToolStage | Choisir l’ordonnancement sans réécrire loop ; un executor custom doit préserver admission, hooks, cancellation et événements, pas court-circuiter les droits. [A,TE] |
| Erreurs/retries | `retry_strategy`, défaut ModelRetryStrategy : six tentatives, initial_delay 4s, max_delay 240s ; None désactive ce retry | Hooks/middleware et stratégie custom compatible ; retries HTTP/summary/outils/engines externes à inventorier séparément. [A] |
| Streaming/annulation | invoke_async/stream_async/cancel ; événements/outils/MCP | Annulation coopérative ; pas preuve arrêt de calcul distant ni dernier usage reçu. [A] |

## 7. Coûts de défaut et appels moins visibles

- **Acteur** : create_harness() sans model choisit Bedrock Opus 5 ; le modèle/provider doit être explicite. Reasoning effort et caching auto ne sont pas des politiques de budget produit. [F]
- **Compaction** : auto peut appeler un modèle auxiliaire ou le modèle acteur pour résumer. Les stratégies déterministes truncate/drop n’appellent pas le LLM, mais perdent du contenu dans la vue. Les comptes de fenêtre doivent refléter le déploiement réel, pas seulement un nom de modèle. [C,CS,MO]
- **Mémoire par défaut** : FileMemoryStore + ModelExtractor utilisant le petit modèle aligné provider (même résolution que web_fetch). Extraction par défaut tous les cinq tours, asynchrone ; le shutdown/flush est une frontière de cycle de vie à gérer. Avec memory=False, ce chemin n’est pas construit. Avec un store externe, sa propre configuration extraction décide du coût ; un add_messages backend extrait lui-même. [M2,M3]
- **web_fetch** : le tool ne se contente pas de récupérer une page, il la résume avec un petit modèle ; transport par défaut curl dans sandbox, option direct disponible. Le désactiver retire ce chemin Harness. [F]
- **web_search** : natif provider sous conditions, ou Exa explicitement sélectionné ; réseau et tarification tiers possibles. [F]
- **subagent** : enfant construit par la même factory, modèle et composants hérités ; autres appels modèle/outils possibles. Le retirer borne cette surface mais pas les appels créés par nos propres tools/plugins. [F]
- **interventions="smart" / politique en langage naturel** : classificateur LLM de risque ; coût/transport supplémentaires. None = pas de gate, pas « gate gratuit ». Choisir des handlers de policy/HITL non-LLM quand ce comportement est voulu. [F]
- **Tracing** : spans SDK ≠ export réseau automatique. Harness ne configure un exporter que si OTEL_TRACES_EXPORTER est explicitement défini ; exporter déjà installé par le host reste sous son autorité. Ne pas prétendre « télémétrie activée par défaut vers un cloud ». [T]

## Conclusion bornée

**Oui, la composition publique permet de garder une boucle complète, contexte et sessions en enlevant le bundle coding, skills, mémoire fichiers et l’outil de délégation.** Mémoire externe : backend sous MemoryStore, injection/extraction/outil réutilisables. Contexte : stratégie publique, modèle/prompt de résumé réglables, et alternative ConversationManager pour une gestion entière différente. Le backstop est obligatoire dans le constructeur ContextManager standard, **pas dans tout Strands**.

Restent applicatifs : identité/scopes, outils métier/MCP, confirmations, attribution de chaque tentative et auxiliaire, ingestion/purge mémoire et réconciliation des effets externes. Stabilité de l’API contexte explicitement expérimentale, compatibilité du modèle réel, persistance multiutilisateur/crash et arrêt distant non qualifiés. Aucun runtime essayé ici, aucun choix de candidat déduit.

## Sources primaires figées

Tous les liens ci-dessous portent le même pin ; les modules privés ne sont cités que pour établir un comportement, pas recommandés comme API d’intégration.

- **[F]** [factory, paramètres et défauts Harness](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/harness-py/src/strands_harness/agent.py#L233-L527).
- **[A]** [Agent constructeur/compatibilités/registration/memory/cancel](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/agent/agent.py#L229-L690).
- **[C]** [ContextManager constructeur, backstop, from_strategy et resolve_conversation_manager](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/_context_manager/context_manager.py#L34-L215).
- **[C0]** [presets](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/_context_manager/presets.py).
- **[CT]** [ContextStrategy/ContextState/config](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/_context_manager/types.py), [exports publics expérimentaux](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/experimental/context_manager/__init__.py).
- **[CS]** [SummarizeConfig model/prompt et exécution](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/_context_manager/strategies/offload/summarize.py).
- **[CM]** [ConversationManager ABC et proactivité](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/agent/conversation_manager/conversation_manager.py).
- **[SCM]** [SummarizingConversationManager et fallback propre](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/agent/conversation_manager/summarizing_conversation_manager.py#L37-L175).
- **[M0]** [exports mémoire publics](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/memory/__init__.py).
- **[M1]** [MemoryManager constructeur/validation et injection](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/memory/memory_manager.py#L72-L220).
- **[M2]** [MemoryStore, writes, séquences, extraction et injection config](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/memory/types.py).
- **[M3]** [policy mémoire Harness, stores externes et petit modèle](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/harness-py/src/strands_harness/memory.py).
- **[MO]** [Model/config/stream/summarize](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/models/model.py).
- **[SE]** [SessionManager ABC/lifecycle](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/session/session_manager.py).
- **[TE]** [ToolExecutor et exécution hooks/middleware](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/tools/executors/_executor.py).
- **[T]** [telemetry Harness, off si exporter non choisi](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/harness-py/src/strands_harness/telemetry.py).
