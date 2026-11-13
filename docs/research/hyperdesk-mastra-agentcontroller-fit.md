# Mastra + AgentController : qualification pour Hyperdesk

## Conclusion en bref

**Oui : ajouter AgentController améliore sensiblement le préassemblage par rapport à Mastra Agent nu pour un chat interactif persistant.** Il apporte le runtime de session, la gestion des threads, événements/deltas, interruption/steering, files de follow-ups et permissions/approbations autour de la boucle existante. Ce n’est ni une nouvelle boucle à reconstruire ni un simple exemple de TUI. **Non : Controller seul n’est pas une factory qui active automatiquement stockage durable, condensation et mémoire personnelle.** Il faut composer `Agent + AgentController + Memory + store`, sélectionner la gestion du contexte, puis raccorder MCP et la mémoire externe voulue. Ces pièces peuvent être fournies par Mastra ; assembler n’est pas réimplémenter la boucle. [E,D,C,M]

**Par rapport au profil Strands étudié :** Mastra Controller préassemble davantage le pilotage d’une application chat/UI ; `create_harness()` Strands préassemble davantage contexte/offloading/snapshots/mémoire dès sa factory. Les deux permettent un profil généraliste sans shell ni agents spécialisés. Les deux répondent à une part réelle du besoin « prêt à assembler ET modifiable sans fork » ; les seams ne sont pas identiques. Aucune supériorité de performance, qualité modèle, sécurité ou coût n’est établie, aucun choix de socle n’en découle.

## Périmètre et méthode

Recherche primaire statique du 13 novembre 2026, sans installation, inférence, exécution de sample, test ou build. Aucun changement du dépôt ni de GitHub. Le seul livrable est cette note locale. Les exemples sont des **formes d’assemblage non exécutées**, pas une intégration certifiée.

Deux pins sont distingués :

- **P = `0109a0301506be0ea7b03b00acd24f5b209c616d`**, HEAD observé, manifeste core **1.84.0-alpha.0**. Base de la lecture détaillée ; ne pas le présenter comme release stable.
- **S = `d60ba71be015e2acbdc303208a14563902fb1f39`**, commit du tag annoté **`@mastra/core@1.83.0`**, publié le 12 novembre. Exports Controller, defaults déterminants et reprise d’approbation relus à ce pin. Le registre npm confirme une distribution 1.83.0 et Node **>=22.13.0**. Pas d’audit exhaustif du delta P/S ni des dépendances transitives. [V]

Vocabulaire : **actif** = branché par cette construction ; **opt-in livré** = composant existant à sélectionner ; **adaptation** = code applicatif. **C** configuration ; **X** hook/extension publique ; **R** remplacement d’implémentation sous contrat public ; **?** non établi. Une méthode publique dans le code n’est pas nécessairement une API documentée au même niveau.

## 1. Le bon AgentController : identité, distribution et licence

Le candidat correspondant est **la classe officielle Mastra `AgentController`, importée de `@mastra/core/agent-controller`**. Preuves concordantes : guide officiel, entrée `exports` du package, barrel public qui exporte classe/config/Session/événements, implémentation dans `packages/core/src/agent-controller`. Ce n’est pas un package tiers nommé approximativement « agentcontroller », ni une classe interne inférée depuis un article. [E,D]

L’annonce GA officielle du 6 octobre explique que ce composant était auparavant nommé **Harness**, puis renommé AgentController. Le barrel confirme que les anciens alias `Harness*` ne sont pas réexportés par l’entrée canonique. Pas besoin de chercher indéfiniment des homonymes : ce candidat a exactement l’association Mastra + Controller demandée et une API distribuée vérifiable. Mastra Code et Mastra Factory sont des **applications construites dessus**, non des dépendances produit obligatoires. `createCodingAgent()` est une autre factory, inutile pour ce pilote généraliste. [E,D ; annonce live en index]

**Distribution :** bibliothèque npm core avec ESM/CJS et déclarations TypeScript ; Memory, adapters de stockage et MCP sont des packages séparés à versionner de façon compatible. Ce n’est pas un sample qu’il faudrait copier/forker pour obtenir le runtime. Le package indique Apache-2.0 ; la licence racine précise Apache-2.0 hors répertoires `ee/`, et licences propres aux composants tiers. Le Controller étudié n’est pas dans `ee/`. Ne pas étendre cette conclusion aux fonctionnalités Enterprise ni aux services Mastra Cloud. [E,V,L]

## 2. Ce que Controller ajoute réellement à Agent

`Agent` possède déjà la boucle LLM/outils, generate/stream et processors. Controller est **l’hôte partagé de runtime** ; chaque `Session` porte son état vivant, bus, mode/modèle, run et binding de thread. Un thread est la conversation stockée. Controller transmet contexte, outils, instructions et paramètres au même Agent : pas une seconde implémentation du raisonnement. [D,C]

Un seul mode est suffisant ; le constructeur en exige au moins un. Aucun workflow, agent spécialisé, subagent, workspace ou shell n’est requis. Un workspace est explicitement optionnel. Sans workspace, ne pas garder `submit_plan` qui attend un chemin de fichier ; le supprimer est une option livrée. [D,T,C]

| Surface | Actif avec Agent + Controller minimal | Opt-in livré / adaptation |
|---|---|---|
| Boucle et pilotage | Session, run, abonnements/deltas, threads/binding, instruction par mode, follow-ups, abort/steer | Façade web/auth/ownership applicatifs ; un mode chat suffit |
| Outils | Controller ajoute **ask_user, submit_plan, task_write, task_update, task_complete, task_check** ; subagent seulement si définitions fournies | `disableBuiltinTools` les retire réellement ; MCP/outils Google à fournir |
| Permissions | Gate raccordé ; politique non résolue retourne **ask** ; yolo peut court-circuiter l’approbation | Catégories/règles/UI/réponses à configurer ; ne pas confondre gate avec droits OAuth |
| Persistance | Création/résolution des threads et services partagés ; état vivant en processus | Store durable explicite et **Memory** pour historique ; stockage Controller seul ne construit pas Memory/OM |
| Contexte | Aucun summarizer/compactor unique auto-construit par Controller | MessageHistory/token budget, processors ou **Memory avec Observational Memory** ; configuration réelle nécessaire |
| Mémoire personnelle | Pas de moteur externe implicitement activé | Mastra working/semantic/OM selon choix ; moteur indépendant via adaptation publique |
| Streaming/reconnexion | Événements Session + display state ; client HTTP/SSE livré | Client web/serveur, reconnexion et resynchronisation à raccorder ; pas de replay garanti des événements manqués |
| Reprise | Interactions d’outils suspendues et approbations pilotées ; chemins de récupération existants | Storage/domaines/snapshot, revalidation et reconstruction UI ; pas reprise magique de tout run actif après crash |
| Modèles | Agent fourni et sélection par session ; gateways/catalogue livrés | Route approuvée, résolution effective des modèles et auxiliaires ; pas conformité CH/UE automatique |

Sources : [D,C,T,S1,S2,M]. **Nuance P/S :** au pin stable S, `requireToolApproval` est un booléen activé sauf yolo/channel-autoapprove ; au pin P il est évalué par appel et Controller passe `toolCallConcurrency:{strategy:'called'}`. **Ne pas attribuer ce dernier ordonnancement à 1.83.0.** Les deux pins passent **maxSteps=1000** et **savePerStep=false** aux runs Controller. Cette limite privée ne devient pas une option publique parce qu’elle est visible dans le code ; pas de `maxSteps` du run principal dans `AgentControllerConfig` étudié. [C,S1,T]

## 3. Persistance, stop et confirmations : trois garanties différentes

### Historique et état vivant

`createSession({id,resourceId,threadId})` est get-or-create par **id** ; plusieurs ids peuvent partager resourceId mais ont des runs et événements distincts. Le serveur doit fournir ces identités depuis son authentification. La sélection mode/modèle et certains réglages de thread se persistent ; **l’état arbitraire `session.state`, les grants, gates en mémoire et le calcul actif ne survivent pas automatiquement** à la reconstruction du processus. Les hooks `onSessionCreated` sont best-effort, y compris l’option blocking : leurs erreurs sont isolées/loggées. Donc **pas une frontière d’autorisation fail-closed**. [D,C,T]

Le stockage public est `MastraCompositeStore`, composé de domaines publics (`memory`, `workflows`, `threadState`, etc.). Les threads/messages sont dans le domaine memory ; snapshots d’exécution/suspension dans les domaines d’exécution correspondants. Remplacer seulement le store des messages ne prouve pas la reprise durable des runs. Un `MemoryStorage` n’est pas la mémoire sémantique utilisateur à lui seul. [ST,C]

### Stop / steering / reprise

`session.abort()` demande l’arrêt du run ; `steer({content})` interrompt puis soumet un nouveau message ; `queueMessage/followUp` conservent une intention pour la suite. Cela réutilise les API natives Agent et l’AbortSignal. **Aucune preuve statique d’arrêt du calcul fournisseur ni d’annulation de l’effet externe déjà exécuté.** Une connexion SSE restaurée n’est pas un run repris. [D,S2]

### Approbation : ne pas réduire le code aux limites du guide channels

Les docs décrivent correctement les grants/gates **vivants** comme non durables et les anciennes cartes de channel comme stale. **Mais cela ne signifie pas “aucune approbation reprenable dans Controller”.** À **S déjà**, la classe Session exportée a les méthodes publiques `hasPersistedToolApproval(toolCallId)` et `respondToPersistedToolApproval({toolCallId,approved,requestContext,...})` : elles retrouvent `Agent.listSuspendedRuns({threadId,resourceId})`, identifient le run et approuvent/déclinent l’appel. Le commentaire vise explicitement une carte reconstruite depuis l’historique après restart. Ce chemin de code est plus large que la description des gates channels et moins mis en avant dans le guide : **capacité statique observée, stabilité/support de cette surface à qualifier**, pas promesse de fonctionnement automatique par le client channels. [S2]

`respondToToolSuspension` gère les outils interactifs ; `respondToToolApproval` les gates vivants. Authentifier la personne qui approuve et fournir un `requestContext` actuel reste applicatif. Aucun de ces mécanismes ne crée un ledger exactly-once des effets Gmail. Pour le pilote **sans envoi**, retirer les outils d’envoi et limiter les scopes côté serveur MCP est préférable à compter seulement sur un prompt/approbation. [D,S2]

## 4. Contexte/condensation et mémoire indépendante

### Composition native suffisante sans réécrire la boucle

`new Memory({storage,options:{observationalMemory:{...}}})` fournit un mécanisme de contexte préassemblé : **Observer** condense les messages en observations datées, **Reflector** condense les observations. Les réglages publics portent modèles, instructions additionnelles, budgets, buffering et retries par rôle. Ce n’est pas un hook vide demandant de reconstruire tout le mécanisme. Memory nue a lastMessages=10, semanticRecall=false, workingMemory désactivée, OM=false et generateTitle=false. La présence de `omConfig`/`session.om` dans Controller **gère les sélections de modèle et seuils ; elle ne crée pas le processeur OM**. Il faut activer OM dans Memory et raccorder les réglages dynamiques si l’on veut qu’ils changent les appels réels. [M,OM,T]

Le guide OM donne 30k tokens d’observation / 40k de réflexion ; ce sont des budgets de ce mécanisme, pas 85% de toute fenêtre et pas une garantie de fit pour tous modèles. OM peut appeler des modèles auxiliaires en arrière-plan et réessayer sur overflow ; toutes ces routes doivent rester approuvées. Le défaut `auto` peut choisir Google si disponible, sinon un modèle du provider acteur, sinon l’acteur ; **ne pas le laisser implicite dans une politique CH/UE**. [OM]

### Remplacer le résumé : trois profondeurs, pas une seule promesse

1. **C** changer modèles/budgets/instructions Observer/Reflector : conserver toute l’orchestration OM.
2. **X/R borné** un `Processor` public avec `processInputStep` ou `processLLMRequest` transforme la vue/context par étape, sans remplacer la boucle. `processLLMRequest` est request-only, **non persisté au MessageList**. Un algorithme de condensation maison peut utiliser ces seams mais doit gérer sélection, paires tool-call/result, seuils et persistance de son propre résumé : c’est une adaptation du composant contexte, pas un simple réglage.
3. **?** aucun contrat `Controller.summarizer`/`CompactionEngine` universel remplaçant d’un seul coup tout OM et ses règles n’est exposé dans la config Controller étudiée. La classe `SessionRunEngine` est utilisée en interne et **non exportée par le barrel canonique** ; son nom n’en fait pas un composant substituable public. [T,PR,E]

`@mastra/memory` exporte aussi `summarizeConversation({model,messages,instructions,...})` / `Memory.summarizeThread` : utilitaire réel, **pas automatiquement branché comme compaction Controller**. Le premier ne lit/écrit aucun store et a au pin P une politique interne maxRetries=8 : ne pas le présenter comme un summarizer callable qui remplace OM par simple injection. [SUM]

### Mémoire externe indépendante

Deux routes publiques sans fork sont crédibles :

- **Adaptation étroite recommandable à qualifier**, pas choix de moteur : garder Mastra Memory pour transcript/contexte ; processor `processInput`/`processInputStep` pour recall externe et `processOutputResult` pour ingestion/capture ; endpoint et namespace injectés par le serveur. Ajouter un outil mémoire contrôlé si nécessaire. L’adaptateur traduit recherche, messages et idempotence ; la boucle et Controller restent fournis. Injection request-only via processLLMRequest possible si aucun rappel ne doit modifier le transcript. [PR,M]
- **R plus large** : `memory: DynamicArgument<MastraMemory>` accepte une implémentation compatible de l’ABC publique `MastraMemory`. Ce contrat est plus large qu’un simple `recall/retain` : threads/messages/processors et intégration storage sont concernés. Ne pas promettre qu’un client Honcho/Hindsight se passe directement comme `memory` sans adaptateur. [M,ST,T]

Aucun plugin Honcho/Hindsight prêt à l’emploi n’est requis ni déclaré vérifié. OM de contexte et mémoire personnelle externe peuvent coexister ; leur rétention, consentement, correction/purge, scope utilisateur et duplication d’extraction restent à définir.

## 5. Modifications concrètes et profondeur des seams publiques

| Modification voulue | Surface publique / travail concret | Limite |
|---|---|---|
| GLM/DeepSeek/Qwen/Kimi sur route approuvée | **C** `Agent.model={id,url,apiKey,headers,api:'chat'|'responses'}` ; **R** objet LanguageModel AI SDK V1/V2/V3/V4 ou wrapper doGenerate/doStream ; **X/R** gateways Controller | Un endpoint “OpenAI-compatible” ne prouve pas dialecte outils/reasoning/usage/abort. Catalogue ≠ qualification du déploiement. [MOD,T] |
| Changer le modèle pendant le chat | **C** `session.model.switch(id)` stocke la sélection ; **X** `Agent.model({requestContext})` peut lire le `controller.session.modelId` et retourner notre instance routée | Dans les sources l’Agent réutilise sa résolution `model` ; **ne pas supposer qu’une constante Agent est remplacée magiquement**. Brancher explicitement le resolver dans le profil. [C,AR,T] |
| Résumer plus tôt et avec un autre modèle | **C** Memory OM `observation.messageTokens/model/instruction`, `reflection.observationTokens/model/instruction` | Réglages Controller seuls ne prouvent pas la connexion à Memory. Les modèles auxiliaires et retries sont distincts. [OM,T] |
| Autre politique de contexte entière | **X/R borné** remplacer les processors configurés et désactiver OM si on n’en veut plus | Algorithme custom à implémenter ; pas remplacement d’une interface CompactionEngine Controller démontré. [PR,M] |
| Honcho/Hindsight ou autre moteur | **X** processors recall/capture, outils ; **R** MastraMemory compatible pour remplacement plus large | Aucune intégration externe finie prouvée ; purge/idempotence/scoping applicatifs. [PR,M] |
| PostgreSQL plutôt que LibSQL | **C/R** adapter Mastra fourni, ou `MastraCompositeStore` et domaines publics custom | Distinguer memory/workflows/threadState ; pas de contrat permettant de substituer n’importe quel objet à Session. [ST,T] |
| Aucun coding/outils internes | **C** pas de workspace/browser ; `disableBuiltinTools` liste les sept IDs ; ne pas fournir subagents ; un mode chat | `tools:{}` seul ne retire pas les built-ins Controller ; activeTools/availableTools filtre la surface finale. [C,T] |
| Filtrer/envelopper MCP Gmail | **C/X** MCPClient.listTools puis allowlist ; outils dynamiques par requestContext ; wrapper du tool.execute pour credentials et politique | **?** pas de `tool_executor` universel injectable dans ControllerConfig. Wrapping du callable ≠ remplacement du scheduler interne. [MCP,T,PR] |
| Contrôler la concurrence | Surface loop `toolCallConcurrency`, choix effectué par Controller | Au pin P Controller fixe sa stratégie ; S différent. Pas d’option publique Controller pour remplacer tout executor démontrée. [C,S1] |
| Retirer retries / classer les erreurs | **C/X** Agent.maxRetries, maxProcessorRetries, errorProcessors/errorProcessorDefaults ; OM maxRetries/failurePolicy ; **R** wrapper modèle pour frontière transport | `maxRetries:0` acteur ne supprime pas tous les retries. Controller ne livre pas une unique stratégie Retry remplaçant toutes les couches. [AR,RT,OM] |

### Forme de composition pour le pilote — non exécutée

```ts
import { Agent } from '@mastra/core/agent';
import { AgentController } from '@mastra/core/agent-controller';
import { Memory } from '@mastra/memory';

// store : adapter Mastra compatible, approuvé et persistant.
// approvedActor, approvedObserver, approvedReflector : MastraModelConfig explicites.
// gmailReadTools : résultat MCP filtré côté serveur, sans send/modify.
const memory = new Memory({
  storage: store,
  options: {
    semanticRecall: false,
    workingMemory: { enabled: false },
    generateTitle: false,
    observationalMemory: {
      observation: { model: approvedObserver, messageTokens: 20_000, maxRetries: 0 },
      reflection: { model: approvedReflector, observationTokens: 30_000, maxRetries: 0 },
    },
  },
});
const agent = new Agent({
  id: 'hyperdesk-chat', name: 'Hyperdesk',
  instructions: generalistPrivateChatInstructions,
  model: approvedActor,
  memory,
  tools: gmailReadTools,
  maxRetries: 0,
  // Ajouter ici les processors de recall/capture du moteur externe choisi.
});
const controller = new AgentController({
  id: 'hyperdesk-chat-controller', agent, storage: store,
  modes: [{ id: 'chat', name: 'Chat', metadata: { default: true } }],
  disableBuiltinTools: [
    'ask_user', 'submit_plan', 'task_write', 'task_update',
    'task_complete', 'task_check', 'subagent',
  ],
});
await controller.init();
const session = await controller.createSession({
  id: authenticatedSessionId, resourceId: authenticatedUserId,
  threadId: authorizedThreadId,
});
// Sans règle allow explicite, les outils non résolus demandent approbation.
// Souscrire aux événements AVANT sendMessage et répondre via une UI authentifiée.
```

20k/30k sont **des exemples de réglage**, pas des recommandations validées. Ce profil garde l’Agent/la session/OM natifs sans outils coding. Il ne démontre pas budget global zéro retry, compatibilité des modèles, serveur web prêt, mémoire externe terminée ni reprise après crash. Pour un sélecteur de modèle actif, remplacer la constante `approvedActor` par le resolver public ci-dessus ; ne pas exposer d’ID/URL arbitraire fourni par le modèle ou le navigateur.

## 6. Comparaison ciblée avec les deux notes de départ

| Dimension | Mastra Agent nu, note précédente | Mastra + Controller qualifié ici | Strands create_harness, note approfondie |
|---|---|---|---|
| Préassemblage minimal | Boucle ; services à composer | Boucle + runtime interactif + built-ins + gates ; Memory/store/context à composer | Factory avec contexte auto, snapshots et mémoire fichiers déjà raccordés |
| Généraliste sans shell | Naturel, outils explicites | Naturel après retrait des built-ins inutiles ; workspace optionnel | Retirer builtin_tools, builtin_plugins, skills/memory selon profil ; prompt complet configurable |
| Contexte remplaçable | Processors/composants | Même profondeur Agent + OM prêt à sélectionner ; Controller ne bloque pas ces seams, ne crée pas un compactor universel | ContextStrategy/SummarizeConfig ; ConversationManager pour remplacement plus large, backstop spécifique du ContextManager |
| Mémoire externe | Adaptateur à composer | Adaptateur processors/MastraMemory ; sessions et UI sont déjà hébergées | MemoryStore explicitement conçu pour backend externe ; manager d’injection/extraction fourni |
| Store | Adapters Mastra | Composite/domaines publics + thread/runtime host ; distinguer live Session | SessionManager ABC/snapshots ; compatibilités ContextManager à respecter |
| Executor/retry | Hooks/config Agent | Pas d’executor général Controller publiquement injecté démontré ; paramètres run privés à connaître | ToolExecutor et retry_strategy publics transmis à Agent |
| UI long-running | À assembler | Forte valeur ajoutée : Session, deltas, état réduit, stop/steer, client/routes et approvals | Agent/stream/cancel fournis ; host UI produit à assembler |

Comparaison basée sur [les défauts des dix harness](https://github.com/hypersimple-ch/hyperdesk/blob/7d8c82dafc3f5507e50ac4c2913e67e4910ecead/docs/research/hyperdesk-harness-defaults-comparison.md) §3 et [l’approfondissement Strands](https://github.com/hypersimple-ch/hyperdesk/blob/0ee2f1b422de8731e23fc2fb223cd85b72d6a19d/docs/research/hyperdesk-strands-fit.md), dont les pins et nuances restent valables. Les limites de l’Agent nu ne sont **pas extrapolées** au Controller : ses sessions/permissions/reprise/UI ont été vérifiées séparément. Inversement les capacités de Mastra Code ne sont pas présumées actives dans un Controller générique.

## 7. Verdict borné et inconnues décisives

**Combinaison nettement plus pertinente que “Mastra Agent nu” pour le besoin exprimé de runtime de conversation préassemblé.** Elle mérite donc de rester dans l’évaluation ouverte, pas d’être écartée comme “framework où tout reconstruire”. Les adaptations normales décrites utilisent les API publiques et ne nécessitent aucun fork démontré.

**Pas encore démontré qu’elle satisfait mieux l’ensemble du besoin que Strands** : elle retire davantage de plomberie UI, tandis que Strands livre plus directement certaines stratégies/store/memory/executor sous contrats dédiés et un profil complet à désactiver. Mastra permet d’assembler des composants existants ; cette différence est compatible avec le besoin, et non un défaut éliminatoire.

Inconnues à conserver avant tout choix :

1. Modèles/versions/endpoints GLM, DeepSeek, Qwen, Kimi réels : tools, reasoning, stream, usage, abort et qualité OM. Aucun essai ne permet de les classer ici.
2. Route CH/UE et contrôles de tous appels auxiliaires, du provider, MCP, embeddings éventuels et mémoire externe ; pas résolus par le nom du framework.
3. Stabilité/support du chemin public de reprise persistée versus guide channels/client, crash/rebind/concurrence et durabilité des domaines sélectionnés. La présence du code n’est pas une garantie opérationnelle.
4. Réglage produit du budget principal Controller : 1000 étapes et `savePerStep:false` sont fixés dans le chemin observé, contrairement aux options publiques proposées pour les subagents. Pas de fork indispensable conclu, mais un budget strict de cette surface ne doit pas être promis par simple config sans qualification.
5. Pas de contrat de remplacement complet du tool scheduler Controller identifié ; wrapper de tool public suffit à beaucoup de politiques, pas à prouver toute modularité imaginable.
6. Identité/scopes/permissions/purge mémoire/OAuth Google restent applicatifs. Aucun Hypermail, workflow spécialisé ni envoi Gmail n’est requis par le profil.

## Sources primaires immuables

Les sources P ci-dessous fixent le code effectivement étudié. Les compléments S signalent explicitement ce qui est déjà publié ; aucun lien `main` ne sert de preuve technique.

- **[E]** [barrel public P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/agent-controller/index.ts), [barrel S](https://github.com/mastra-ai/mastra/blob/d60ba71be015e2acbdc303208a14563902fb1f39/packages/core/src/agent-controller/index.ts), [exports/manifeste P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/package.json#L1-L100).
- **[V]** [tag annoté 1.83.0 vers commit S](https://api.github.com/repos/mastra-ai/mastra/git/tags/d7f643d9d3393ffb869a935ad1af34719dfc0865), [métadonnées npm versionnées 1.83.0](https://registry.npmjs.org/@mastra/core/1.83.0), [tarball versionné](https://registry.npmjs.org/@mastra/core/-/core-1.83.0.tgz). Tarball non installé/exécuté ; SHA512 registre observé : `dlwmVDN6duLn7WSTEzrPzUIsgQ3OL6ZezNKs0JPuBKwQpwJsAHb2sdB6MiDxA/H/8sc9BN8IVwfvn41TPZb8IA==`.
- **[L]** [licence racine P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/LICENSE.md).
- **[D]** [guide officiel figé Controller](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/docs/src/content/en/docs/harness/agent-controller.mdx), [référence Controller](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/docs/src/content/en/reference/agent-controller/agent-controller-class.mdx), [référence Session](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/docs/src/content/en/reference/agent-controller/session.mdx).
- **[C]** [host et assemblage P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/agent-controller/agent-controller.ts#L1705-L1908), [paramètres effectifs du run P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/agent-controller/agent-controller.ts#L2225-L2392), [built-ins P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/agent-controller/agent-controller.ts#L2500-L2608).
- **[T]** [config/types publics Controller P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/agent-controller/types.ts#L219-L470).
- **[S1]** [run stable 1.83.0](https://github.com/mastra-ai/mastra/blob/d60ba71be015e2acbdc303208a14563902fb1f39/packages/core/src/agent-controller/agent-controller.ts#L2345-L2380), [built-ins stable](https://github.com/mastra-ai/mastra/blob/d60ba71be015e2acbdc303208a14563902fb1f39/packages/core/src/agent-controller/agent-controller.ts#L2490-L2595).
- **[S2]** [permissions et reprise persistée stable](https://github.com/mastra-ai/mastra/blob/d60ba71be015e2acbdc303208a14563902fb1f39/packages/core/src/agent-controller/session.ts#L4790-L4963), [steer stable](https://github.com/mastra-ai/mastra/blob/d60ba71be015e2acbdc303208a14563902fb1f39/packages/core/src/agent-controller/session.ts#L5855-L5875).
- **[M]** [ABC MastraMemory et défauts P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/memory/memory.ts#L88-L145), [Memory config/defaults documentés](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/docs/src/content/en/reference/memory/memory-class.mdx#L42-L150), [Memory implémentation/export P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/memory/src/index.ts).
- **[OM]** [contrats OM modèles/seuils/instructions/retries P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/memory/types.ts#L494-L940), [guide officiel OM figé](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/docs/src/content/en/docs/memory/observational-memory.mdx).
- **[SUM]** [résumeur standalone, contrat et maxRetries interne P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/memory/src/processors/observational-memory/summarize.ts#L16-L127).
- **[PR]** [contrat Processor public P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/processors/index.ts#L636-L939).
- **[ST]** [CompositeStore et domaines P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/storage/base.ts), [barrel stockage public](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/storage/index.ts).
- **[MOD]** [MastraModelConfig/LanguageModel/endpoint P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/llm/model/shared.types.ts#L43-L145).
- **[AR]** [config Agent modèle/retries/processors P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/agent/types.ts#L650-L950), [résolution effective modèle dynamique P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/agent/agent.ts#L4082-L4132).
- **[RT]** [stability defaults P et opt-out](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/core/src/processors/stability-defaults.ts#L74-L155).
- **[MCP]** [client/protocole/outils P](https://github.com/mastra-ai/mastra/blob/0109a0301506be0ea7b03b00acd24f5b209c616d/packages/mcp/src/client/client.ts), [guide MCP officiel live consulté](https://mastra.ai/docs/tools-mcp/mcp-overview).

Contexte éditorial officiel, **live et non utilisé comme preuve immuable des garanties** : [annonce GA / renommage du 6 octobre](https://mastra.ai/blog/announcing-agent-controller-ga), [guide Controller live](https://mastra.ai/docs/harness/agent-controller), [guide OM live](https://mastra.ai/docs/memory/observational-memory). Les claims techniques sont ancrés aux sources figées ci-dessus.
