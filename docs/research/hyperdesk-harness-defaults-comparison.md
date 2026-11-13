# Hyperdesk — ce qui est prêt, activé et modifiable dans dix harness

Recherche statique du 13 novembre 2026 pour la planification de l’issue 16. **Aucune sélection, aucun classement, aucune paire privilégiée.** Deux axes seulement : (1) ce que construit réellement l’entrée minimale ; (2) comment changer le comportement sans reconstruire la boucle.

Méthode : références primaires épinglées des deux rapports existants, réutilisation de leurs constats statiques, puis lecture directe des factories, configurations et contrats pour les défauts manquants. Toutes les observations ci-dessous sont **[S] statiques**, jamais une qualification d’exécution. Aucun install, appel d’inférence, test runtime, build ou mutation GitHub. Les exemples sont des formes d’assemblage, pas des programmes exécutés ; authentification et modèle réellement disponible restent nécessaires. Les pins fixent le code étudié, pas toutes ses dépendances transitives.

**Vocabulaire.** « Actif » = raccordé par cette construction, sous réserve de ses conditions (credentials, fichiers existants, fenêtre connue…). « Opt-in livré » = mécanisme existant à sélectionner, pas à réécrire. « Adaptation » = code applicatif/raccordement métier. Pour les changements : **C** configuration ; **X** extension publique ; **R** remplacement sous contrat public ; **?** non établi dans ces preuves. Un hook d’observation n’est pas un remplacement ; une option disponible n’est pas activée.

**Trois stockages différents.** (a) transcript/session : messages, événements, branches et état de reprise ; (b) contexte : sélection envoyée au modèle, résumés et artefacts déportés ; (c) mémoire personnelle durable : faits/préférences rappelés entre sessions. Un store interchangeable pour l’un ne prouve pas qu’il remplace les deux autres. La nécessité produit de remplacer le stockage de session reste une question ouverte ; elle n’est pas imposée ici comme filtre. Aucun de ces mécanismes ne vaut authentification multiutilisateur ni transaction avec Google.

## Vue compacte — même périmètre pour chacun

| Candidat / entrée étudiée | Déjà raccordé à cette entrée | Livré, mais à activer/composer | Adaptation applicative restante |
|---|---|---|---|
| **DSH** : profil `headless` basé sur `dsh-base` | Boucle, outils généralistes/coding, contexte/condensation, journal durable, politique permissions, retry | Serveurs MCP, autres routes modèle, plugins mémoire, profil allégé | Façade produit ; retirer outils/réseaux non voulus ; SDK stdio n’expose pas toute la surface runtime [D1–D4] |
| **Deep Agents Python** : `create_deep_agent(model=…)` | Graphe modèle/outils, fichiers/offloading, summary, réparation tool calls, enfant généraliste | MCP, checkpointer/store persistants, memory/skills, interruptions | Backend et profil d’outils/enfant contrôlés ; transport produit [G1–G3] |
| **Mastra** : `new Agent({id,name,instructions,model})` | Boucle et API generate/stream ; pas de mémoire utilisateur implicite | Outils/MCP, Memory + stockage, limiteurs/OM, wrapper durable | Choisir et raccorder ces composants, sans réécrire la boucle [M1–M4] |
| **pi complet** : `await createAgentSession()` | Boucle, ressources découvertes, read/bash/edit/write, JSONL/arbre, auto-compaction et retry | MCP via extension, outils métier, mémoire externe | Contrôler modèle/loader/outils et façade serveur ; protocole de confirmation durable [I1–I4] |
| **Pydantic AI + Harness** : `Agent(model, capabilities=[…])` | Boucle du core ; seules les capabilities fournies sont actives | Compaction portable, StepPersistence/stores, Memory/toolsets/MCP | Sélection et ordre des capabilities, reprise applicative, backend mémoire [P1–P4] |
| **Strands Harness** : `create_harness()` | Agent, built-ins, contexte auto, snapshots fichiers, mémoire fichiers, skills si présents | MCP, interventions/approvals, autres stratégies/modèles/stores | Désactivation explicite du bundle inutile et identité/scopes [S1–S4] |
| **ADK Python** : LlmAgent + App + Runner + session_service | Boucle, événements/stream ; service session explicitement fourni | Compaction App, MCP, mémoire/service, resumability | Créer/résoudre session par user_id ; brancher services/outils ; façade produit [A1–A4] |
| **Hermes** : `AIAgent(…)` / Gateway | Boucle, outils résolus du profil, compression par défaut, mémoire fichiers selon config | MCP configuré, ContextEngine/MemoryProvider plugins ; SQLite canonique fourni par CLI/Gateway | Distinguer core nu et carrier persistant ; contrôler profil/home et transport [H1–H5] |
| **OpenCode V2** : `OpenCode.create()` + sessions.create | Runtime embarqué, outils/config Location, auto-compaction conditionnelle, DB **en mémoire** | DB fichier, MCP/config/plugins, moteur mémoire via intégration | Profil d’outils/modèles, isolation et service produit ; pas de store universel prouvé [O1–O4] |
| **OpenHands SDK** : Agent + LLM + Conversation | Boucle Conversation, FinishTool par défaut ; pas de condenser ; stream LLM désactivé | Outils/MCP, condenser, persistance explicite/FileStore, callbacks stream | Prompt/workspace/outils généralistes ; mémoire personnelle via adaptateur [B1–B4] |

Cette vue n’est pas une note de mérite : « davantage actif » peut signifier moins d’assemblage **ou** davantage de choses à désactiver.

## 1. DSH — DeepSeek Harness

**Entrée exacte.** `dsh --profile headless "…"` charge un profil basé sur `@deepseek-ai/dsh-base`. Un profil custom minimal déclare `dsh.profile.bundles: ["@deepseek-ai/dsh-base"]`. Ce bundle n’est pas une bibliothèque à importer. **Ne pas confondre avec `sdk-minimal`**, arbre autonome et non variante allégée/sûre de base. [D1]

- **Boucle/outils/MCP actifs :** boucle et préparation du prompt, fichiers/édition/shell/web/fetch/subagents/tâches. Politique base workspace-write avec demandes pour actions risquées ; fetch sans approbation par appel peut atteindre réseaux privés. Les ressources MCP sont montées, mais **aucun serveur configuré = aucun outil MCP**. [D1,D2]
- **Contexte/session/mémoire :** condensation automatique et journal/checkpoints durables déjà composés ; mémoire personnelle Honcho/Hindsight = plugins et configuration séparés, pas active parce que le bundle sait les charger. L’historique canonique n’est pas le résumé envoyé au modèle. [D1,D3,D4]
- **Retry/stream/abort :** événements runtime et signaux d’annulation existent ; plugin retry omissible/configurable (jusqu’à cinq dans la composition étudiée). Le carrier SDK JSON-RPC ne démontre pas toute la surface live/stop du runtime : raccordement serveur à choisir explicitement. [D2,D4]
- **Opt-in/adaptation :** credentials/route approuvée, serveurs MCP, plugins mémoire ; profil contrôlé retirant le surplus. Les outils du bundle ne sont pas des droits métier. [D1,D4]

| Changement concret | Niveau et frontière |
|---|---|
| Compacter plus tôt / ne garder qu’une certaine région | **C** du fournisseur de condensation ; **R** `CompactionEngine.compactIfNeeded/compactNow/compactRegion` si la politique doit changer. Le contrat donne réellement déclenchement, rétention et résumé à l’implémentation. [D3] |
| Utiliser mon résumeur | **R** via ce moteur, pas seulement ajouter un hook après summary ; préserver paires outils et protocole de commit/session. [D3] |
| Retirer shell ; bloquer/envelopper outils | **C** patch de profil ; **X** masques/guards et waterfalls pre/around/post ; **R** executor. Un override de configuration remplace le bloc entier, sans merge implicite. [D1,D2] |
| Changer transport modèle | **R** `LlmAdapter` / service LLM ; une route pi-ai Chat et l’adapter DeepSeek Messages ne sont pas le même protocole. [D4] |
| Changer store / mémoire | **X/R borné** services Cordis journal/persistance ; **X** plugins mémoire. Un remplacement doit respecter le protocole du journal, pas simplement écrire les messages ailleurs. [D2,D4] |
| Erreurs/retries | **C/X** retirer/configurer retry, `agent/request-error` ; adaptateur pour classifier/reporter erreurs/abort. Un plugin ayant son propre client reste hors de ce contrôle central. [D2,D4] |

## 2. Deep Agents Python

**Entrée exacte.** `create_deep_agent(model=modele_explicite)` retourne le graphe compilé exécuté par invoke/stream. Omettre le modèle construit encore `ChatAnthropic("claude-sonnet-4-6")` au pin, défaut **déprécié**, pas contrainte Anthropic. `checkpointer=None`, `store=None`, `memory=None`, `skills=None`. [G1]

- **Boucle/outils/MCP actifs :** middleware fichiers, délégation/general-purpose subagent, patch tool calls et résumé/offloading déjà assemblés. Les outils fichiers sont présents ; l’exécution shell effective dépend du backend. MCP passe par l’adaptateur et des serveurs explicitement raccordés, pas par la factory nue. [G1,G2,G3]
- **Contexte/session/mémoire :** summary automatique actif via la factory ; ancien contenu déporté au backend. Le backend par défaut ne transforme pas ces fichiers en persistance entre processus ; choisir checkpointer/store/backends persistants. `memory=` charge des sources mémoire, ce n’est pas un moteur personnel extrait automatiquement. [G1,G2]
- **Retry/stream/abort :** streaming et contrôle d’exécution LangGraph disponibles ; stratégies de retry du graphe, retries du modèle/summarizer et récupération overflow sont des couches distinctes. Un résumeur BaseChatModel peut être enveloppé de retries ; un callable suit une autre voie. Aucune garantie d’arrêt du calcul fournisseur n’en découle. [G2,G3]
- **Opt-in/adaptation :** checkpointer persistant, interrupt_on pour HITL, MCP, backend externe, mémoire ; retirer outils et enfant via profil/middleware adapté, pas supposer `subagents=[]` désactive l’enfant auto-ajouté. [G1]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C/X** fournir `SummarizationMiddleware(trigger=("fraction",0.85), keep=("fraction",0.10), backend=…)` ; middleware de même nom remplace le défaut à sa place. Ces valeurs sont un **exemple de réglage**, pas tous les défauts de tous les profils. [G1,G2] |
| Résumeur différent | **R borné** `summarizer=` modèle/runnable/callable du middleware ; résumé natif et offloading restent réutilisés. Le résumeur ne traverse pas automatiquement toute la chaîne middleware du modèle acteur. [G2,G3] |
| Gating/wrapping/retrait outils | **X** `wrap_tool_call`, interruptions, profils excluded_tools et middleware ; l’ossature FilesystemMiddleware/SubAgentMiddleware ne peut pas simplement être exclue sans erreur. Retirer leurs outils n’est pas retirer leur mécanisme. [G1] |
| Transport modèle | **R** BaseChatModel compatible LangChain ; endpoint/custom adapter au besoin. [G1,G3] |
| Store / mémoire | **R** checkpointer/BaseStore/backend ; **X/adaptation** middleware recall/capture pour mémoire externe. Ce sont des rôles distincts. [G1,G2] |
| Erreurs/retries | **C/X** RetryPolicy et middleware ; inventorier aussi retry summary/SDK/overflow. Changer toute la topologie demanderait un autre graphe, pas un simple hook. [G1,G3] |

## 3. Mastra

**Entrée exacte.** `new Agent({id, name, instructions, model})`, puis `.generate()` ou `.stream()`. L’enregistrement dans `new Mastra({agents,…})` donne accès aux services partagés ; l’Agent importé directement utilise sa propre configuration. [M1]

- **Boucle/outils/MCP actifs :** boucle prête ; pas de shell/coding imposé par cet exemple minimal. Outils et client MCP livrés mais à fournir. [M1,M3]
- **Contexte/session/mémoire :** sans Memory configurée/héritée, pas d’historique utilisateur persistant implicite. Avec Memory, lastMessages=10 est une coupe d’historique ; recherche sémantique, working memory, Observational Memory et titre sont désactivés par défaut dans cette classe. Ce défaut de Memory n’implique pas que Memory est active dans tout Agent. [M1,M2]
- **Retry/stream/abort :** Agent.maxRetries vaut 0 au constructeur ; **cela ne désactive pas** retries stability/error processors, SDK, OM ou auxiliaires. Streaming livré, AbortSignal à propager dans l’appel et les outils/adapters. Durable/reconnectable stream et durabilité d’exécution sont deux mécanismes distincts. [M2,M3,M4]
- **Opt-in/adaptation :** stockage, threads/resources, Memory/embedding/OM, processors contexte, wrapper durable et recovery. Assemblage de composants fournis, pas boucle à reconstruire. [M2,M4]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C/X** token limiters, input/step/LLM-request processors et politique Memory/OM. Pas de `CompactionEngine` universel démontré pour toutes les exécutions. [M2,M4] |
| Résumeur différent | **C/X** modèle/règles des composants choisis ; **?** remplacement général d’un unique summarizer de l’Agent nu, puisque cet Agent n’en active pas un. Un processor maison peut réutiliser la boucle, mais son résumé est du code applicatif. [M2,M4] |
| Gating/wrapping/retrait outils | **C/X** tools/activeTools, prepareStep/processors ; outils provider-hosted à contrôler séparément. Une exception beforeApproval n’est pas une barrière générale prouvée. [M3,M4] |
| Transport modèle | **R/X** objet AI SDK et enveloppe doGenerate/doStream ; **C** URL/provider. Custom URL prend une branche générique, pas nécessairement le comportement du provider spécialisé. [M4] |
| Store / mémoire | **R/X** adapters de stockage et Memory/processors ; moteurs mémoire externes via intégration. Store de threads ≠ snapshots du wrapper durable ≠ index mémoire. [M2,M4] |
| Erreurs/retries | **C/X** maxRetries, maxProcessorRetries et error processors ; OM a sa politique distincte. Configurer zéro sur l’acteur ne prouve pas zéro retry partout. [M3,M4] |

## 4. pi SDK complet

**Entrée exacte.** `const {session}=await createAgentSession()` du package coding-agent, puis `session.prompt(…)`. Il crée ModelRuntime/settings/resource loader par défaut et `SessionManager.create(cwd)` ; modèle depuis session/settings puis sélection disponible. Ni pi-ai ni agent-core seuls ne constituent cette entrée. [I1]

- **Boucle/outils/MCP actifs :** read/bash/edit/write, outils d’extensions/custom selon settings et DefaultResourceLoader (ressources et extensions découvertes). MCP est livré via `createMcpExtension()`/binding explicitement ajouté au SDK, pas montage automatique présumé. [I1,I2]
- **Contexte/session/mémoire :** JSONL/arbre, branches/forks et entrées de compaction déjà prêts. Auto-compaction : contexte > fenêtre − reserveTokens ; réserve par défaut 16384, tail keepRecentTokens 20000. Les anciens messages restent dans le journal. Mémoire personnelle externe = extension/configuration, pas équivalent de ce journal. [I3,I4]
- **Retry/stream/abort :** souscription événements, prompt/steer/abort et retry du runtime ; compaction et récupération overflow/length sont d’autres chemins. Hooks provider ne constituent pas un veto sûr si leurs erreurs sont catch-and-continue. [I2,I4]
- **Opt-in/adaptation :** modèle explicitement approuvé, resource loader contrôlé, MCP, outils métier, moteur mémoire ; serveur/auth et décisions humaines durables restent applicatifs. [I1,I2]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C** reserveTokens/keepRecentTokens/enabled ; **X** hook context pour changer la vue. Cela ne remplace pas tout le scheduler de compaction. [I3,I4] |
| Résumeur différent | **X/R borné** `session_before_compact` retourne compaction personnalisée ou cancel ; la session conserve son protocole d’entrée et de projection. [I2,I3] |
| Gating/wrapping/retrait outils | **C** tools/excludeTools/noTools ; `tools:[]` coupe aussi MCP. **X** custom tools/wrappers et tool_call bloquant. Attention mutations d’arguments après une approbation. [I1,I2] |
| Transport modèle | **R** provider public stream/streamSimple, pas seulement baseURL ; **X** enveloppe transport plutôt qu’un observer permissif. [I2] |
| Store / mémoire | **C/X** SessionManager fichier/inMemory/import/fork ; **?** contrat général de store transactionnel distant substituable. **X** context/capture/tools pour moteur mémoire externe. [I1,I4] |
| Erreurs/retries | **C/X** retry settings et outils/providers ; before_provider_headers n’est pas forcément rejoué à chaque tentative. Couvrir séparément summary/warmer/clients d’extensions. [I2,I4] |

## 5. Pydantic AI + Harness

**Entrée exacte.** Le core est `Agent(modele)`. Le profil complet à comparer est **explicitement** `Agent(modele, capabilities=[TieredCompaction(…), StepPersistence(store=…)])` ; ces deux capabilities ne s’activent pas parce que le package Harness est installé/importé. Aucun Coder/workspace/shell n’est requis pour ce profil. [P1,P2]

- **Boucle/outils/MCP actifs :** boucle core run/iter, outil seulement si fourni/décoré/toolset ; MCP livré via capability `MCP` ou `MCPToolset` explicitement raccordé, lifecycle géré par le composant. Ajouter Harness ne donne pas implicitement des outils de shell. [P3,P4,P5]
- **Contexte/session/mémoire :** TieredCompaction sélectionnée assemble deduplicate → clear results → summary ; sliding window et fallback sont aussi livrés. StepPersistence sélectionnée conserve snapshots aux étapes stabilisées, événements et ledger des effets outils. **Ce n’est pas** un moteur qui redémarre seul un run au milieu d’une étape. La capability `Memory(store,…)` livre aussi un notebook Markdown durable, outils read/write/delete/search, injection bornée et namespace applicatif ; elle est **opt-in**, distincte de StepPersistence. Un moteur personnel externe reste raccordable. [P1,P2,P5]
- **Retry/stream/abort :** streaming/annulation core et hooks capabilities ; modèle, validation/outils et client HTTP ont des retries différents. Les capabilities du modèle acteur ne s’appliquent pas automatiquement à l’agent auxiliaire de résumé. [P1,P3]
- **Opt-in/adaptation :** choisir seuil/tail/tokens/fenêtre, store et politique de reprise ; charger continue_run et passer message_history à un nouveau run. Fournir moteur mémoire et scopes. [P1,P2]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C** max_tokens/max_fraction/keep_messages, Tiered target_tokens/target_fraction ; **R** `CompactionStrategy.compact(messages,ctx)`. L’ordre des injecteurs request-only après compaction compte. [P1] |
| Résumeur différent | **C** SummarizingCompaction avec modèle/prompt configuré ; **R** strategy compacte personnalisée. Peut rester sans LLM avec SlidingWindow/ClearToolResults. [P1] |
| Gating/wrapping/retrait outils | **R/X** AbstractToolset/wrappers, prepare_tools et capabilities avant exécution ; deferred approval livrée mais à raccorder/persister explicitement. [P3,P4] |
| Transport modèle | **R** Model/StreamedResponse et wrapper model ; `get_wrapper_model`/`prepare_model_request` pour la frontière par tentative, pas seulement before_run. [P3,P4] |
| Store / mémoire | **R** StepStore pour runs ; **C/R** Memory avec stores notebook File/SQLite/Postgres/in-memory, namespace et injection réglables ; **X/adaptation** pour un autre moteur recall/capture. Un snapshot ne contient pas tous les fichiers/états externes. Les outils filesystem d’un workspace partagé peuvent contourner l’isolation des namespaces mémoire : choisir un store/workspace séparé pour ces utilisateurs. [P2,P5] |
| Erreurs/retries | **C/X** limites/retries/capabilities, **R** wrapper modèle ; retry HTTP plus bas à régler aussi. FallbackCompaction est une stratégie fournie, non une excuse pour masquer toute erreur. [P1,P3] |

## 6. Strands Harness

**Entrée exacte.** `agent=create_harness()` retourne un `strands.Agent`. `model=None` choisit Bedrock Opus 5 au pin ; un Model explicite ou provider/name est accepté. Defaults session=True, memory=True, skills=True, context_manager="auto", interventions=None. [S1]

- **Boucle/outils/MCP actifs :** shell/read/write/edit/web_fetch/programmatic_tool_caller/subagent ; web_search natif seulement si provider compatible. `tools=[…]` **ajoute** aux built-ins. MCP uniquement via mcp_servers/clients fournis. Skills lit `.agent/skills` si existant ; plugin environment actif. Approvals désactivées tant qu’interventions=None. [S1]
- **Contexte/session/mémoire :** auto déporte gros résultats et résume à 85%, conserve quatre messages récents ; snapshot fichier neuf sous `.agent/sessions`, save_latest_on=message. Reprise non automatique : réutiliser agent.session_id. Mémoire fichiers `.agent/memory` active et indépendante de la session ; extraction asynchrone, shutdown nécessaire pour flush. [S1,S2]
- **Retry/stream/abort :** invoke_async/stream_async/cancel ; ModelRetryStrategy par défaut six tentatives, None donne une. Cancellation coopérative, pas preuve de gate avant le premier départ réseau. [S3]
- **Opt-in/adaptation :** MCP, interventions, stores personnalisés. Pour profil neutre, builtin_tools=[], builtin_plugins=[], skills=False, memory=False/session=False selon besoins, plutôt que croire tools=[] suffisant. [S1]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C** ContextManager config/stratégies Offload ; preset proactive_summarization=70% n’est pas auto=85%. **R** ContextStrategy.apply/ContextState, API expérimentale. [S2] |
| Résumeur différent | **C/X/R** stratégie Offload/résumé ou ContextStrategy ; **limite** EmergencyTruncate est ajouté après les stratégies custom. Changer ses stratégies ne supprime donc pas tout le comportement natif. [S2] |
| Gating/wrapping/retrait outils | **C** builtin_tools=[] ou mapping ; interventions livrées ; **R/X** tool_executor, hooks/middleware. Retirer avant remplacement de même nom : collision sinon. [S1,S3] |
| Transport modèle | **R** Model et modèle instance dans la factory ; ce n’est pas un simple endpoint OpenAI obligatoire. [S1,S4] |
| Store / mémoire | **R** SessionManager ABC ; **C/R** memory stores ou MemoryManager fourni ; le custom MemoryManager n’est pas transmis automatiquement aux delegates. [S1,S4] |
| Erreurs/retries | **C/X** retry_strategy de type ModelRetryStrategy ; None pour une tentative. Résumeur web_fetch et extraction mémoire peuvent utiliser d’autres modèles/politiques. [S1,S3] |

## 7. Google ADK Python

**Entrée exacte.** Construire `LlmAgent(name=…, model=…, tools=…)`, `App(name=…,root_agent=agent)`, puis `Runner(app=app,session_service=service)`. Le **Runner exige** session_service ; memory_service=None et auto_create_session=False. Créer la session ou choisir explicitement sa création automatique. [A1,A2]

- **Boucle/outils/MCP actifs :** boucle LLM/tools et stream d’événements Runner ; pas d’outils métier/MCP sans tools/toolsets fournis. `McpToolset(connection_params=…,tool_filter=…)` est livré et passé dans `LlmAgent.tools`, non automatiquement découvert par App. [A2,A3,A5]
- **Contexte/session/mémoire :** App.events_compaction_config=None et resumability_config=None ; donc ni compaction App ni reprise durable spéciale implicites. Session/state/events sont gérés par le service fourni, éventuellement seulement in-memory. memory_service séparé et son utilisation doit être raccordée. [A1,A2]
- **Retry/stream/abort :** Runner.run_async et abort livrés ; modèle/transport et plugins sont d’autres frontières que l’événement Runner. Resumability activée garantit au mieux at-least-once, pas l’absence de replay d’un effet externe. [A2,A3]
- **Opt-in/adaptation :** EventsCompactionConfig, service persistant/mémoire/MCP ; identité user_id/session_id issue du serveur produit, pas d’authentification déduite de ces champs. [A1,A2]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C** EventsCompactionConfig(compaction_interval,overlap_size) et/ou (token_threshold,event_retention_size), paires obligatoires. Ces champs documentent le chemin **post-invocation** ; processors pré-requête sont une autre surface. Ne pas appeler tout cela un unique seuil automatique actif. [A1,A3] |
| Résumeur différent | **R** BaseEventsSummarizer fourni à config.summarizer ; le summarizer ne remplace pas à lui seul ordonnanceur/règles de sélection ADK. [A3,A4] |
| Gating/wrapping/retrait outils | **C/X** tools/toolsets, callbacks/plugins et confirmations ; processors request get/replace/insert pour contexte. Observer n’est pas veto transport universel. [A3] |
| Transport modèle | **R** BaseLlm ; LiteLlm/custom adapter pour modèle externe. Respecter la représentation GenAI des messages/outils. [A4] |
| Store / mémoire | **R** BaseSessionService ; **R/X** service mémoire distinct. Stockage artifacts encore distinct, pas remplacé automatiquement avec session_service. [A2,A4] |
| Erreurs/retries | **C/X** config du modèle/client, callbacks/plugins d’erreurs ; **?** remplacement général de toutes les politiques de retry par une seule option Runner. [A2,A3] |

## 8. Hermes

**Entrée exacte.** Le core est `AIAgent(model=…,provider=…,base_url=…,enabled_toolsets=…)` puis run_conversation ; les carriers ACP/Gateway/API conduisent ce même core, mais n’exposent pas les mêmes fonctions. Le constructeur a max_iterations=sys.maxsize, session_db=None, skip_memory=False ; il lit la configuration du profil/home. **Core nu ≠ Gateway persistant complet.** [H1,H2,H5]

- **Boucle/outils/MCP actifs :** outils découverts/résolus depuis toolsets et environnement/profil, pas un ensemble vide garanti. Serveurs MCP à configurer. Un inventaire exact dépend du profil et des dépendances ; aucune liste universelle figée n’est revendiquée ici. [H1,H2,H5]
- **Contexte/session/mémoire :** ContextCompressor par défaut, compression enabled=True ; seuil global 50% avec overrides par modèle, target_ratio=.20 et rétention configurable. session_db injecté par CLI/Gateway ; une ouverture lazy pour recall est possible dans le core, ce qui ne prouve pas la même admission/persistance qu’un Gateway. Mémoire MEMORY.md/USER.md chargée selon config ; MemoryProvider externe distinct et sélectionné/configuré séparément. [H1,H2]
- **Retry/stream/abort :** boucle/gestion des erreurs existantes et profils provider ; stream/cancel accessibles selon carrier. Reconnexion montre open_requests mais ne prouve pas admission durable après crash. Pas de borne d’itérations protectrice implicite sur AIAgent nu. [H1,H5]
- **Opt-in/adaptation :** engine contexte, provider mémoire, MCP et transport à qualifier ; explicitement home/profil/identity, limites et tools autorisés. [H2–H5]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C** compression.threshold/model_thresholds/threshold_tokens/target_ratio ; **R** ContextEngine : select_context/should_compress/compress/prune/lifecycle. Les seuils du compressor natif ne configurent pas automatiquement l’engine externe. [H2,H3] |
| Résumeur différent | **C** modèle auxiliaire compression ; **R** implémentation ContextEngine.compress pour changer réellement l’algorithme. Un engine peut gérer sélection et compression sans remplacer la boucle. [H2,H3] |
| Gating/wrapping/retrait outils | **C** enabled/disabled_toolsets ; **X** registry/plugin overrides et pre_tool_call bloquant/modifiant/approval ; permissions/grants restent à respecter. [H4] |
| Transport modèle | **C/X** base_url/api_mode et ProviderProfile (préparation kwargs/messages, classification erreurs). **?** remplacement arbitraire de tout parser/transport par ce profil seul. [H1,H4] |
| Store / mémoire | **X** session_db injectable observé ; **?** contrat public complet d’un backend session distant interchangeable. **R** MemoryProvider indépendant de ContextEngine, lifecycle/prefetch/sync_turn/tools/shutdown. [H1,H4,H5] |
| Erreurs/retries | **C/X** politiques du runtime/provider ; observers pre_api_request/pre_auxiliary non fail-closed, donc pas preuve d’un veto par tentative. Un transport contrôlé peut être nécessaire. [H4] |

## 9. OpenCode V2

**Entrée exacte.** `await OpenCode.create()` puis `sessions.create({location:{directory:…}})` et sessions.prompt. Host in-process, router HTTP en mémoire sans listener réseau ; pas le client d’un daemon nécessairement séparé. **La DB SDK est en mémoire par défaut** ; choisir database.path pour récupération entre processus. [O1]

- **Boucle/outils/MCP actifs :** runtime et outils/config de Location ; MCP et outils/plugins à configurer selon l’application. Ce n’est pas un Agent tools=[] intrinsèquement neutre. L’inventaire d’une Location chargée n’est pas garanti par le seul constructeur SDK. [O1,O2]
- **Contexte/session/mémoire :** auto-compaction activée, keep=15000, precompute=false ; réserve par défaut 15% et au moins 16000. Pas d’auto-compaction si fenêtre modèle inconnue. DB stocke sessions ; plugins peuvent injecter mémoire et capturer contexte, mais aucun moteur personnel universel déjà activé n’est établi. [O2,O3]
- **Retry/stream/abort :** streams AsyncIterable, retries/interrupt et exécution fibres ; annulation des outils coopérative. Plugins session-selected sont reconstruits au restart, pas sérialisés ; leur key n’est pas une frontière ACL/stockage. [O1,O2,O4]
- **Opt-in/adaptation :** database.path, provider/model/tools/MCP, mémoire via plugin et isolation explicite ; ne pas assimiler embedded à « aucun appel réseau auxiliaire ». [O1–O4]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C/X** compaction settings auto/buffer/keep/precompute et SessionContext mutable system/messages/options/tools. **?** remplacement entier de l’ordonnanceur de compaction par ce hook. [O2,O3] |
| Résumeur différent | **X/R borné** SessionCompaction.result={summary,native?,tokens?} saute la requête modèle native. Remplace le résultat/résumé, pas toute la politique de déclenchement. [O2] |
| Gating/wrapping/retrait outils | **X** ToolEditor add/modify/remove, contexte/tools et hooks d’exécution ; retrait réel disponible, pas seulement préapprobation. [O2,O4] |
| Transport modèle | **C/X/R borné** providers et interception langage/AI SDK/HTTP ; modifier request/response diffère du remplacement complet de tout driver/protocole. [O2,O4] |
| Store / mémoire | **C** database.path ; Workerd storage injecté pour cet environnement. **?** store arbitraire sous contrat général public. **X/adaptation** plugin mémoire ; clé session n’isole pas accès à la DB. [O1] |
| Erreurs/retries | **X/R borné** SessionRetry.decision={retry:false} ou {retry:true,delay}, vraie décision pas simple notification ; vérifier séparément clients auxiliaires/plugins. [O2,O4] |

## 10. OpenHands SDK

**Entrée exacte.** `Agent(llm=LLM(model=…))`, puis `Conversation(agent=agent,workspace=…)`, send_message et run/arun. Dans AgentBase : tools=[], mcp_config={}, condenser=None **mais** include_default_tools inclut FinishTool. Dans LLM : stream=False, num_retries=5. Conversation : persistence_dir=None, limite 500 étapes/run, stuck detection active. [B1,B2,B4]

- **Boucle/outils/MCP actifs :** boucle assemblée et FinishTool ; shell/file editor ne sont pas imposés par cet Agent minimal. MCP livré via mcp_config, vide par défaut. Pour **zéro** outil, tools=[] ne suffit pas : include_default_tools=[] aussi. [B1]
- **Contexte/session/mémoire :** condenser absent par défaut ; LLMSummarizingCondenser à fournir. Persistance ConversationState/EventLog à sélectionner avec persistence_dir/conversation_id ou FileStore, pas garantie durable par le seul Conversation(agent). Mémoire personnelle indépendante non configurée ; agent_context/skills et fichiers de contexte sont d’autres mécanismes. [B1–B3]
- **Retry/stream/abort :** retries LLM actifs ; stream opt-in et callbacks à raccorder. pause attend la frontière entre étapes et peut attendre le LLM ; interrupt annule arun en cours, mais retombe sur pause pour run synchrone. [B2,B4]
- **Opt-in/adaptation :** condenser/modèle auxiliaire, MCP/outils, persistance et contrôles produit ; prompt/workspace restent orientés logiciel sauf configuration explicite. [B1–B4]

| Changement concret | Niveau et frontière |
|---|---|
| Seuil/stratégie contexte | **C** paramètres de LLMSummarizingCondenser ; **R** CondenserBase.condense/acondense sur View. Le condenser émet une condensation du journal, pas nécessairement destruction du transcript. [B3] |
| Résumeur différent | **C** LLM du condenser ; **R** condenser complet. Un changement de modèle acteur ne choisit pas implicitement tous les auxiliaires. [B3] |
| Gating/wrapping/retrait outils | **C/X** tools, include_default_tools, filter_tools_regex appliqué après MCP, confirmation policy et outils typés ; hooks permissifs à ne pas prendre pour sécurité fail-closed. [B1,B4] |
| Transport modèle | **C/X** LLM/LiteLLM/base_url ; **?** remplacement total arbitraire de la stratégie transport sous ce seul contrat. [B4] |
| Store / mémoire | **R observé, portée précise** LocalConversation(file_store: FileStore) donne priorité à ce store sur persistence_dir pour **state et EventLog**. Store injectable public prouvé ; isolation, concurrence et backend distant quelconque non qualifiés. Mémoire personnelle via contexte/condenser/outils reste une adaptation séparée. [B2] |
| Erreurs/retries | **C** num_retries et backoff ; retry_listener observe ; **?** substitution intégrale de toutes les politiques par ce callback. Distinguer interrupt async et pause sync. [B2,B4] |

### Corrections explicites par rapport aux raccourcis des rapports précédents

1. **OpenHands `tools=[]` n’est pas zéro outil** : FinishTool vient de `include_default_tools`, séparé de tools et mcp_config. Voir [AgentBase, lignes 113–171](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/agent/base.py#L113-L171).
2. **OpenHands possède un store injectable**, pas seulement un chemin : [import FileStore L64](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/conversation/impl/local_conversation.py#L64), [argument L266](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/conversation/impl/local_conversation.py#L266), [priorité documentée L332–334](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/conversation/impl/local_conversation.py#L332-L334), [passage à l’état L430–434](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/conversation/impl/local_conversation.py#L430-L434). Cela établit la seam state/EventLog, **pas** des garanties de transaction, remplacement distant universel ou isolation.
3. **OpenHands stream est opt-in**, malgré sa disponibilité : [LLM stream=False L515–518](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/llm/llm.py#L515-L518).
4. **ADK** : les champs token_threshold/event_retention_size de EventsCompactionConfig sont documentés post-invocation ; ne pas confondre cette config avec toute la mécanique pré-request des processors. [A1,A3]

## Ce que cette comparaison permet — et ne permet pas — de décider

Les dix réutilisent une boucle existante. Les différences concrètes sont **où l’on choisit le profil** (bundle, factory, capabilities ou services), **quels mécanismes sont déjà actifs**, et **la profondeur du contrat public** (paramètre, hook, véritable stratégie/engine/store).

On peut donc demander « je veux un résumé différent » sans exiger un driver entièrement remplaçable : DSH/ContextEngine Hermes possèdent un moteur large ; Deep Agents/Pydantic/ADK/OpenHands possèdent une seam de résumé/stratégie ciblée ; pi/OpenCode acceptent un résultat de compaction personnalisé sous leur orchestration ; Mastra expose les processors/composants à composer, sans compactor universel ici démontré. Ce sont des formes différentes de travail, pas un classement.

**Inconnues honnêtes communes :** qualité réelle du résumé, fonctionnement de chaque endpoint/modèle, dernier usage après abort, couverture de tous les retries/auxiliaires, isolation multiutilisateur, coût de maintenance et garanties de store/crash. Une seam statique rend l’adaptation plausible et souvent explicite ; elle ne prouve pas l’intégration finie. Aucun fork requis n’est démontré pour les changements ordinaires décrits, sans promettre que toute règle interne est remplaçable.

## Index primaire immuable

Chaque code ci-dessus renvoie aux sources propriétaires du mécanisme, pas au seul rapport secondaire. Rapports de départ : [exploration ouverte](https://github.com/hypersimple-ch/hyperdesk/blob/a80db6341b939ce346338daf400489aa6f23e498/docs/research/hyperdesk-openweight-harness-open-exploration.md), [comparaison antérieure](https://github.com/hypersimple-ch/hyperdesk/blob/e0a809037847531732a246f88f3d50f46a5b3ad7/docs/research/hyperdesk-openweight-harness-comparison.md). Leurs anciennes préférences ne sont pas reprises.

- **D1** [bundle/base et profils](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/bundle/base/README.md).
- **D2** [agent/factory/hooks](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/agent/README.md), [outils/pipeline](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/tools/README.md).
- **D3** [CompactionEngine](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/compaction/compaction/src/index.ts).
- **D4** [architecture/persistance](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/docs/architecture.md), [LLM](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm/src/index.ts), [pi-ai](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/README.md), [SDK](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/sdk/client/README.md), [MCP](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/mcp/mcp-client/README.md).
- **G1** [factory, signatures, profils et assembly](https://github.com/langchain-ai/deepagents/blob/e1c7735f1044519db63d9ab511bf881a0a8efddc/libs/deepagents/deepagents/graph.py).
- **G2** [summary/offloading](https://github.com/langchain-ai/deepagents/blob/e1c7735f1044519db63d9ab511bf881a0a8efddc/libs/deepagents/deepagents/middleware/summarization.py).
- **G3** [summary LangChain](https://github.com/langchain-ai/langchain/blob/a409803a799eebe4ad16635d8d67e647501ee07d/libs/langchain_v1/langchain/agents/middleware/summarization.py), [MCP](https://github.com/langchain-ai/langchain/blob/a409803a799eebe4ad16635d8d67e647501ee07d/libs/langchain_v1/langchain/mcp/adapter.py), [LangGraph](https://github.com/langchain-ai/langgraph/blob/3183e90eca59850a607d8a4c1b24fa8c5c8a2b69/libs/langgraph/langgraph/pregel/main.py), [retry/types](https://github.com/langchain-ai/langgraph/blob/3183e90eca59850a607d8a4c1b24fa8c5c8a2b69/libs/langgraph/langgraph/types.py).
- **M1** [Agent quickstart et generate/stream](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/docs/src/content/en/docs/agents/overview.mdx), [constructeur](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/core/src/agent/agent.ts#L1019-L1140).
- **M2** [Memory défauts](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/docs/src/content/en/reference/memory/memory-class.mdx#L42-L144), [Memory implémentation](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/memory/src/index.ts).
- **M3** [MCP](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/mcp/src/client/client.ts), [stability defaults](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/core/src/processors/stability-defaults.ts), [OM retry](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/memory/src/processors/observational-memory/retry.ts).
- **M4** [types modèle](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/core/src/llm/model/shared.types.ts), [router](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/core/src/llm/model/router.ts), [processors](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/core/src/loop/workflows/agentic-execution/llm-execution-step.ts), [durable](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/docs/src/content/en/docs/harness/durable-agents.mdx), [approvals](https://github.com/mastra-ai/mastra/blob/d40ecd5f0d2516ce112d0699fad9f7a4be986021/packages/core/src/loop/workflows/agentic-execution/tool-approval-verdict.ts).
- **I1** [SDK construction/options](https://github.com/badlogic/pi-mono/blob/3e23dd9f53be214006041e1279f2dd57008f61c0/packages/coding-agent/src/core/sdk.ts).
- **I2** [extensions](https://github.com/badlogic/pi-mono/blob/3e23dd9f53be214006041e1279f2dd57008f61c0/packages/coding-agent/docs/extensions.md), [custom provider](https://github.com/badlogic/pi-mono/blob/3e23dd9f53be214006041e1279f2dd57008f61c0/packages/coding-agent/docs/custom-provider.md), [MCP](https://github.com/badlogic/pi-mono/blob/3e23dd9f53be214006041e1279f2dd57008f61c0/packages/coding-agent/docs/mcp.md).
- **I3** [compaction](https://github.com/badlogic/pi-mono/blob/3e23dd9f53be214006041e1279f2dd57008f61c0/packages/coding-agent/docs/compaction.md).
- **I4** [AgentSession](https://github.com/badlogic/pi-mono/blob/3e23dd9f53be214006041e1279f2dd57008f61c0/packages/coding-agent/src/core/agent-session.ts), [settings](https://github.com/badlogic/pi-mono/blob/3e23dd9f53be214006041e1279f2dd57008f61c0/packages/coding-agent/src/core/settings-manager.ts).
- **P1** [compaction et protocoles](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/docs/harness/compaction.md).
- **P2** [StepPersistence contrat et stores](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/src/pydantic_ai_harness/pydantic_ai_harness/step_persistence/README.md), [exports](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/src/pydantic_ai_harness/pydantic_ai_harness/step_persistence/__init__.py).
- **P3** [capabilities/attempts](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/docs/capabilities/custom.md), [deferred tools](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/docs/deferred-tools.md).
- **P4** [models/providers](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/docs/models/overview.md), [arbre source Harness](https://github.com/pydantic/pydantic-ai/tree/357ca4ec438ff067a4dc89573b1671fc1829964f/src/pydantic_ai_harness).
- **P5** [MCP client/capability](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/docs/mcp/client.md), [Memory notebook/stores/namespace/injection](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/docs/harness/memory.md), [toolsets](https://github.com/pydantic/pydantic-ai/blob/357ca4ec438ff067a4dc89573b1671fc1829964f/docs/toolsets.md).
- **S1** [factory et documentation des défauts](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/harness-py/src/strands_harness/agent.py#L233-L527).
- **S2** [context manager/auto/backstop](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/_context_manager/context_manager.py), [presets](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/_context_manager/presets.py), [ContextStrategy](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/_context_manager/types.py).
- **S3** [Agent/executor/retry/cancel](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/agent/agent.py).
- **S4** [SessionManager](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/session/session_manager.py), [Model](https://github.com/strands-agents/harness-sdk/blob/c17c933a4b564adc1e4f580cbc3e4303e47a6897/strands-py/src/strands/models/model.py).
- **A1** [App défauts](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/apps/app.py), [EventsCompactionConfig/ResumabilityConfig](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/apps/_configs.py).
- **A2** [Runner constructeur/services/run/abort](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/runners.py#L206-L290).
- **A3** [boucle et processors](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/flows/llm_flows/base_llm_flow.py), [pré-request compaction](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/flows/llm_flows/context/_compaction.py).
- **A4** [BaseSessionService](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/sessions/base_session_service.py), [BaseLlm](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/models/base_llm.py), [BaseEventsSummarizer](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/apps/base_events_summarizer.py).
- **A5** [McpToolset activation et filtrage](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/tools/mcp_tool/mcp_toolset.py#L119-L155), [BaseMemoryService](https://github.com/google/adk-python/blob/56b25c61953b382ac161f9fef3470d5fec52598e/src/google/adk/memory/base_memory_service.py).
- **H1** [AIAgent signature et session_db](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/run_agent.py#L221-L290).
- **H2** [init : outils/session/memory/compression/context engine](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/agent/agent_init.py#L957-L1190), [compression defaults](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/agent/agent_init.py#L1271-L1401), [sélection moteur](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/agent/agent_init.py#L1695-L1842).
- **H3** [ContextEngine contrat](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/agent/context_engine.py), [plugin contexte](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/website/docs/developer-guide/context-engine-plugin.md).
- **H4** [MemoryProvider](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/agent/memory_provider.py), [plugins/outils](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/website/docs/developer-guide/plugins/index.md), [observers](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/website/docs/developer-guide/observer-hooks.md), [ProviderProfile](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/providers/base.py), [erreurs](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/agent/turn_api_error.py).
- **H5** [session storage](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/website/docs/developer-guide/session-storage.md), [intégration/transports](https://github.com/NousResearch/hermes-agent/blob/0d2dec897ff8e2dfba853c313f05cdd2624d6200/website/docs/developer-guide/programmatic-integration.md).
- **O1** [SDK entrée/DB/isolation](https://github.com/anomalyco/opencode/blob/68fd7dd6b3148fed0d88131f64af664731d43c22/packages/sdk/README.md).
- **O2** [SessionContext/Compaction/Retry](https://github.com/anomalyco/opencode/blob/68fd7dd6b3148fed0d88131f64af664731d43c22/packages/plugin/src/promise/session.ts), [plugins](https://github.com/anomalyco/opencode/blob/68fd7dd6b3148fed0d88131f64af664731d43c22/packages/plugin/src/README.md).
- **O3** [compaction settings et algorithme](https://github.com/anomalyco/opencode/blob/68fd7dd6b3148fed0d88131f64af664731d43c22/packages/core/src/session/compaction.ts).
- **O4** [ToolEditor](https://github.com/anomalyco/opencode/blob/68fd7dd6b3148fed0d88131f64af664731d43c22/packages/plugin/src/promise/tool.ts), [step/stream/retry/abort](https://github.com/anomalyco/opencode/blob/68fd7dd6b3148fed0d88131f64af664731d43c22/packages/core/src/session/runner/step.ts), [AI SDK interception](https://github.com/anomalyco/opencode/blob/68fd7dd6b3148fed0d88131f64af664731d43c22/packages/plugin/src/promise/aisdk.ts).
- **B1** [AgentBase defaults](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/agent/base.py#L113-L280).
- **B2** [Conversation factory](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/conversation/conversation.py), [LocalConversation store/reprise/stream/pause/interrupt](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/conversation/impl/local_conversation.py).
- **B3** [CondenserBase](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/context/condenser/base.py), [LLMSummarizingCondenser](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/context/condenser/llm_summarizing_condenser.py), [journal/view](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/context/condenser/README.md).
- **B4** [LLM defaults/retries/stream](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/openhands-sdk/openhands/sdk/llm/llm.py), [hooks](https://github.com/OpenHands/software-agent-sdk/blob/e454a869d539de6d643a62bfe0dedf381cd99348/examples/01_standalone_sdk/51_agent_hooks/README.md).
