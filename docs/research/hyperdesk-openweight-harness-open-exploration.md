# Hyperdesk — exploration ouverte des harness extensibles

Recherche complémentaire du 13 novembre 2026 pour [Explorer et comparer les harness extensibles pour les modèles open-weight](https://github.com/hypersimple-ch/hyperdesk/issues/21). Décision humaine maintenue dans [Choisir le socle technique et les interfaces des modules](https://github.com/hypersimple-ch/hyperdesk/issues/16).

## 1. Critères communs enregistrés avant découverte et shortlist

L'ordre de cette recherche est : critères ci-dessous, découverte indépendante multiaxes, dédoublonnage, shortlist justifiée, comparaison, recommandation conditionnelle. La [comparaison précédente](https://github.com/hypersimple-ch/hyperdesk/blob/e0a809037847531732a246f88f3d50f46a5b3ad7/docs/research/hyperdesk-openweight-harness-comparison.md) reste intacte : comparaison partielle de quatre candidats, pas exploration ouverte ; sa priorité DSH/pi et son avantage accordé aux plugins mémoire sont explicitement retirés comme point de départ.

### Critères appliqués uniformément

1. **Réutilisation réelle** : boucle multi-tours outils/modèle déjà assemblée, streaming, sessions/historique et politique de contexte/condensation disponibles. Distinguer défaut actif, module optionnel, assemblage applicatif et mécanisme à écrire. Un SDK d'inférence seul n'est pas un harness.
2. **Modularité publique** : contrats documentés/code public pour contexte, condensation, outils, erreurs/retries, providers et cycle de session ; distinguer configuration, extension, remplacement de composant, adaptation externe et fork. Un catalogue de fonctions n'est pas un contrat de substitution. Préférer changer un composant sans reconstruire la boucle ; ne pas exiger que l'intégralité du driver soit interchangeable si les seams suffisent.
3. **Liberté modèle/provider** : routes explicites vers GLM, DeepSeek, Qwen, Kimi ou endpoint privé ; pas de dépendance obligatoire à un cloud propriétaire ni parité supposée pour « OpenAI-compatible ». Les routes CH/UE restent à approuver.
4. **Backend généraliste/headless** : utilisation embarquée/service, outils métier contrôlés et identité par utilisateur possibles sans interface terminal obligatoire. Une origine coding n'est pas éliminatoire ; un runtime intrinsèquement lié au shell/dépôt ou à un produit opaque est moins adapté.
5. **Exploitation et évolution** : persistance/reprise, confirmations et observation de chaque tentative, limites/annulation ; licence qualifiable, activité et coût des dépendances/fork. Une lacune non étudiée est une inconnue, jamais une élimination factuelle.

Aucune restriction de langage. Aucun nombre cible de candidats ni classement par étoiles. Honcho/Hindsight et leurs plugins existants sont seulement des informations : des adaptateurs peuvent être écrits et le moteur mémoire reste remplaçable. Aucun bonus de sélection pour plugin prêt. Les exigences applicatives (droits, crédits sans réservation, confirmations, journal d'actions et non-rejeu d'écritures incertaines) ne justifient pas de réécrire une boucle existante.

### Règles de décision

- **Exclu de la comparaison approfondie** : non-harness (inférence seule, UI seule), interface publique essentielle absente documentée, ou incompatibilité concrète avec le backend ; expliquer la cause.
- **Différé** : candidat plausible dont l'analyse disponible ne suffit pas à établir l'ensemble des axes ; ne pas appeler cela une incapacité.
- **Finaliste de recherche** : combinaison démontrable de runtime préassemblé et seams publiques, avec trade-offs susceptibles de modifier la décision. La shortlist ne signifie ni production validée ni exclusion définitive des autres.

Preuves : **[S]** source/documentation statique ; **[E]** comportement réellement exécuté et délimité ; **[H]** hypothèse, coût qualitatif ou protocole à exécuter. Aucun appel IA payant, déploiement, code produit, PR ou fusion.

## 2. Périmètre et protocole de découverte

Le corps corrigé, le [commentaire de réouverture d’Explorer et comparer les harness extensibles pour les modèles open-weight](https://github.com/hypersimple-ch/hyperdesk/issues/21#issuecomment-6860460867) et sa [clarification mémoire](https://github.com/hypersimple-ch/hyperdesk/issues/21#issuecomment-6860561401) ont été lus via `gh` authentifié, ainsi que [Hyperdesk — carte du produit et de sa préparation au développement](https://github.com/hypersimple-ch/hyperdesk/issues/1) et le corps/commentaires actuels de [Choisir le socle technique et les interfaces des modules](https://github.com/hypersimple-ch/hyperdesk/issues/16). La clarification récente prime les formulations anciennes relatives aux plugins.

Le pilote est un chat généraliste privé, sans workflows/agents spécialisés à construire ; Google Docs/Sheets et lecture Gmail via outils contrôlés, **aucun envoi Gmail**. Hypermail est exclu : aucun avantage Mastra dérivé de cet ancien préalable. Infrastructure Infomaniak retenue comme orientation, inférence CH/UE et moteur mémoire encore à choisir ; poids ouverts ne signifient ni licence sans condition ni route autorisée.

Trois lectures indépendantes ont été lancées après l’enregistrement des critères : (a) assistants généralistes et écosystèmes mémoire ; (b) runtimes applicatifs et frameworks agents ; (c) SDK/providers et évaluations indépendantes. Les quatre candidats antérieurs sont réintroduits au même niveau dans la liste longue à partir des preuves déjà figées, sans refaire leur recherche générale. Documentation et code primaire sont utilisés pour vérifier les capacités ; évaluations externes servent à chercher des candidats et à borner la preuve, pas à déléguer le classement.

La découverte ne prétend pas être exhaustive de tout GitHub : elle couvre plusieurs familles de produits et suit leurs contrats publics pertinents, au lieu d’arrêter la recherche à quatre noms familiers. Les projets plausibles non suffisamment étudiés restent différés et nommés. Aucun seuil d’étoiles, langage imposé ou intégration mémoire existante n’a servi de filtre.

## 3. Ce qui est réutilisé sans être promu en conclusion

Les [preuves antérieures figées](https://github.com/hypersimple-ch/hyperdesk/blob/e0a809037847531732a246f88f3d50f46a5b3ad7/docs/research/hyperdesk-openweight-harness-comparison.md#références-primaires-figées) restent [S]. Elles établissent notamment les seams DSH/Cordis, middleware Deep Agents, processors Mastra, extensions pi, les limites de leurs transports et les comportements de reprise. Elles ne prouvent aucune compatibilité réelle GLM/DeepSeek/Qwen/Kimi ni intégration mémoire multiutilisateur.

| Candidat connu | Socle livré / seams publiques [S] | Qualification uniforme, sans priorité acquise |
|---|---|---|
| DeepSeek Harness | Runtime sessions/condensation/outils/streaming ; `AgentFactory`, `CompactionEngine`, registry/executor, `LlmAdapter`, services Cordis remplaçables. | Très fort sur substitution explicite ; expérimental/non audité/non production déclaré, SDK live/stop incomplet à qualifier. Ses plugins ne sont pas un avantage de sélection. |
| Deep Agents Python | `create_deep_agent` assemble boucle LangChain/LangGraph, offloading, résumé et outils ; middleware, backend, modèle/checkpointer. | Préassemblé et durable configurable ; surface Python admise ; défauts coding/enfant généraliste à retirer. Remplacer topologie complète demande plus qu’un simple middleware. |
| Mastra | Agent/boucle/outils/streaming, processors, stockage et mémoire configurables ; wrapper durable optionnel. | Seams applicatives fortes ; contexte/condensation/durabilité nécessitent choix de composants, sans reconstruire la boucle. Aucun bénéfice Hypermail présumé. |
| pi SDK complet | Sessions JSONL/arbre, condensation, extensions, streaming/abort/retry, providers publics. | Petit runtime embarqué ; enlever outils/ressources coding. SessionManager n’est pas un checkpointer transactionnel métier. pi-ai/core seuls ne satisfont pas tout le besoin. |

Les licences et versions de ces lignes restent celles du rapport antérieur, non une résolution courante de dépendances. Les sources primaires sont indexées dans le même rapport ; les snapshots utilisés sont rappelés dans la comparaison finale.
