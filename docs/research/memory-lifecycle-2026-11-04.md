# Moteurs de mémoire : garanties de cycle de vie pour Hyperdesk

Recherche initiale du **4 novembre 2026**, enrichie d’un [complément Honcho](honcho-memory-lifecycle.md) à la demande du porteur ; les révisions et dates des sources de ce complément sont précisées dans son dossier, sans les antidater à la recherche initiale. Ticket : [Évaluer les moteurs de mémoire et leurs garanties de cycle de vie](https://github.com/hypersimple-ch/hyperdesk/issues/19). Carte : [Hyperdesk — carte du produit et de sa préparation au développement](https://github.com/hypersimple-ch/hyperdesk/issues/1).

**Livrable de recherche, pas choix d’architecture ni attestation de conformité.** Comparaison de Hindsight, Mem0, Graphiti/Zep et Honcho ; distinction systématique entre composants auto-hébergeables et services hébergés. Aucun moteur installé, benchmark exécuté, donnée client utilisée, déploiement ou PR réalisé. Les lectures de code ci-dessous sont des observations statiques, pas des preuves runtime. Les scénarios sont proposés pour qualification ultérieure.

## Contrat de référence et périmètre

Les résolutions font autorité ; ce rapport ne les modifie pas :

- [Définir le cycle de vie des mémoires utilisateur et entreprise](https://github.com/hypersimple-ch/hyperdesk/issues/7#issuecomment-6618331354) : apprentissage autonome sur les contenus effectivement consultés ; faits/déductions, provenance, dates ; consolidation et oubli adaptatif ; épinglage ; correction prioritaire et suppression durable ; mémoire entreprise explicitement administrée ; mode sans lecture ni enrichissement personnel ; souvenirs transmis visibles. Retrait immédiat du contexte utilisable, données actives effacées sous 30 jours, sauvegardes sous 90 jours. Suppression des conversations et souvenirs distincte ; absence d’invalidation après révocation de source acceptée au pilote.
- [Définir les garanties des modes local et hébergé](https://github.com/hypersimple-ch/hyperdesk/issues/4#issuecomment-6616348412) : application, stockage et sauvegardes en Suisse ; traitements IA Suisse/UE ; aucun entraînement sur contenus clients ; conservation technique IA ≤30 jours exclusivement sécurité/abus ; sauvegarde quotidienne et restauration testée avant ouverture. La possibilité d’auto-héberger n’atteste pas ces garanties.
- [Définir les règles de crédits et de plafonds](https://github.com/hypersimple-ch/hyperdesk/issues/5#issuecomment-6617764752) : traitements IA annexes imputés au budget identifié de l’initiateur, contrôle avant chaque nouvelle étape, annulation au plus tôt, coût d’échec/surplus technique absorbé par Hyperdesk ; pas de réservation préalable ni recharge/repli implicite.

### Sélection courte et statut des preuves

- **Hindsight** : candidat explicitement demandé, mémoire structurée avec rappel et réflexion.
- **Mem0** : alternative d’extraction et recherche de souvenirs, bibliothèque OSS et plateforme propriétaire à distinguer, notamment entre versions.
- **Graphiti / Zep** : alternative temporelle par graphe ; Graphiti est le composant OSS, pas le nom d’une installation complète du service Zep.
- **Honcho** : candidat ajouté à la demande du porteur ; mémoire centrée sur les peers et leurs perspectives, avec raisonnement de fond et interrogation dialectique. [Dossier dédié](honcho-memory-lifecycle.md), distinct de toute validation de l’offre hébergée.

Cette sélection couvre des conceptions différentes sans multiplier les variantes de bases vectorielles qui ne constituent pas, seules, des moteurs de cycle de vie. Elle n’est pas un classement exhaustif du marché. Aucun moteur n’est sélectionné à la place du porteur.

**Légende de la matrice** : **N** = mécanisme natif documenté ou observé dans le code cité, non testé ici ; **H** = responsabilité ou complément nécessaire dans Hyperdesk ; **?** = garantie non démontrée dans les sources examinées ; **Écart** = différence explicite avec le contrat. « Non démontré » ne signifie pas impossible. Une correction API n’est pas une règle de priorité ; une suppression API n’est pas une interdiction de recréation ; une date d’expiration n’est pas un effacement des copies ; un namespace n’est pas une autorisation.

Les dates propres aux sources et SHA sont indiqués dans chaque dossier ; les pages web sans historique immuable sont des constats à la date de consultation. Revalider les offres et les conditions avant activation. Les prix en USD, lorsqu’indiqués, sont des tarifs publiés, pas un devis ni un coût total Hyperdesk.

## Navigation

- [Conclusion et matrice](#conclusion-documentaire)
- [Inconnues et arbitrages](#inconnues-et-arbitrages-transmis-aux-tickets-existants)
- [Qualification reproductible](#qualification-reproductible-à-effectuer-avant-toute-promesse)
- [Dossier Hindsight](#dossier-hindsight)
- [Dossier Mem0](#dossier-mem0)
- [Dossier Graphiti / Zep](#dossier-graphiti-zep)
- [Dossier et qualification Honcho](honcho-memory-lifecycle.md)

## Conclusion documentaire

**Aucun candidat n’est démontré prêt à satisfaire tout le contrat Hyperdesk sans compléments.** Ce constat ne sélectionne ni n’exclut définitivement un moteur auto-hébergé. Les quatre bases OSS permettent une exploitation sous contrôle Hyperdesk, avec une différence de licence importante pour le serveur Honcho (AGPL-3.0) ; elles n’apportent pas toutes les règles de correction, suppression anti-rejeu, oubli, accès et crédits attendues. Les offres hébergées demandent des preuves contractuelles supplémentaires ; certaines conditions publiques présentent déjà des écarts explicites.

Quatre constats prioritaires :

1. **Correction/suppression durables : frontière applicative nécessaire.** Hindsight documente que reprocess réinitialise la curation ; Mem0 conserve du texte supprimé dans l’historique OSS ; Graphiti reconstruit des résumés après suppression mais son chemin d’échec peut conserver l’ancien résumé. Zep reconnaît des résidus dans les résumés partagés et la création de nouveaux objets après réingestion. Les mécanismes exacts et leurs sources sont dans les dossiers ci-dessous. Aucune lecture ici ne prouve une barrière complète contre anciens inputs, courses, dérivés et restauration.
2. **Les primitives d’oubli ne sont pas interchangeables.** Hindsight Enterprise propose âge/inactivité ; Mem0 decay reclasse, expiration masque et Dream conserve ; Graphiti invalide temporellement ; Zep propose des durées fixes. Aucune ne prouve seule l’oubli adaptatif avec pin et histoire utile du contrat.
3. **Cloud ≠ garanties suisses.** Zep Cloud documente `us-west-2`, backups jusqu’à 365 jours et des droits d’entraînement dans ses conditions standard ; Mem0 Free autorise explicitement l’entraînement. Les pièces publiques Hindsight/Vectorize sont anciennes/génériques et ne prouvent pas le périmètre suisse demandé. BYOK/BYOM ne déplace pas automatiquement le stockage, les embeddings ni les routes secondaires. Ne pas promettre conformité sur un badge ou sur le contrôle du seul modèle de réponse.
4. **Crédits : contrôler chaque sous-appel, pas convertir une facture mémoire en crédits IA.** Les hooks Hindsight sont détaillés ; Mem0/Graphiti sont instrumentables ; aucun n’offre le ledger et les règles Hyperdesk prêts à l’emploi. Les services managés peuvent cacher tâches, retries, synthèse et modèles. Une suppression doit retirer immédiatement la mémoire utilisable même si le budget IA est épuisé : ne pas attendre une reconstruction de résumé payante pour la rendre effective.

**Complément Honcho.** Conclusions explicites/inférées et perspectives entre peers offrent des primitives pertinentes ; leur qualité relative reste à mesurer. Suppression d’une conclusion non transitive, cards/résumés et réingestion imposent des contrôles supplémentaires. Le Cloud standard décrit une infrastructure américaine et autorise le fine-tuning non public sur données désidentifiées : pas de conformité Suisse/no-training acquise. Serveur AGPL-3.0, SDK Apache-2.0 ; cela demande examen de l’intégration, pas rejet automatique. [Preuves, matrice complète et sept scénarios Honcho](honcho-memory-lifecycle.md).

## Matrice sourcée

Les références de chaque cellule conduisent aux preuves détaillées et sources primaires ; **OSS et hébergé ne sont jamais supposés équivalents**. Les numéros de référence courts à l’intérieur des dossiers sont locaux à leur dossier.

| Exigence | Hindsight | Mem0 | Graphiti / Zep |
|---|---|---|---|
| Apprentissage conversations/contenus consultés | **N** retain avec sources/documents, extraction configurable ; **H** sélection des seules consultations effectives. [H](#dossier-hindsight) | **N OSS/Platform** extraction ADD-only actuelle ; ne pas reprendre ancien pipeline 2025. **H** sélection des entrées. [M](#dossier-mem0) | **N Graphiti/Zep** épisodes, extraction entités/faits ; **H** sélection des entrées. [GZ](#dossier-graphiti-zep) |
| Fait explicite vs déduction | **N** faits/observations avec sources ; **H/?** `world/experience` n’est pas une garantie explicite/inféré ni une autorité humaine. [H](#dossier-hindsight) | **N** métadonnées/historique, liens de synthèse Platform ; **H** statut explicite/inféré et vérification de preuve. [M](#dossier-mem0) | **N** liens aux épisodes ; **H** statut épistémique par fait. Les dates sont elles-mêmes inférées. [GZ](#dossier-graphiti-zep) |
| Provenance et dates | **N** documents/chunks/dates, sources d’observations ; historique documentaire partiel, versions mentales à purger. [H](#dossier-hindsight) | **N** dates/metadata/history, **H** source/passage/version et temps d’effet ; SQLite messages est une copie supplémentaire. [M](#dossier-mem0) | **N** épisodes + validité et temps d’enregistrement ; **H** chaîne d’audit métier. [GZ](#dossier-graphiti-zep) |
| Rappel contextualisé et temporalité | **N** recherche hybride, `temporal_window` guide mais ne filtre pas tous les résultats. [Recall](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/recall.mdx#L48-L156) | **N OSS** hybride ; `reference_date` non supporté. **N Platform** passe temporelle, choisir `latest_only` pour exclure supersédés. [M](#dossier-mem0) | **N** graphe temporel ; invalidation ≠ effacement ; ingestions hors ordre à qualifier. [Facts](https://help.getzep.com/v4/facts) |
| Consolidation/actualisation | **N** observations, modèles mentaux/refresh asynchrones ; **H** exclusion immédiate des dérivés invalides. [H](#dossier-hindsight) | **N OSS** déduplication additive ; **N Platform** Dream merge/supersede/synthesis non destructifs. [Dream](https://docs.mem0.ai/platform/features/dream) | **N** déduplication/entités/résumés ; **N Zep** observations dérivées en lecture seule. [Observations](https://help.getzep.com/v4/observations) |
| Oubli adaptatif | **H/? OSS** ; **N Enterprise** règles âge/non-rappel, pas toute la politique requise. [Rétention](https://docs.hindsight.vectorize.io/enterprise/security/data-privacy#retention-policies) | **Écart sémantique** decay = ranking, expiration = masque, Dream = conservation ; **H** oubli réel. [Decay](https://docs.mem0.ai/platform/features/memory-decay), [Expiration](https://docs.mem0.ai/platform/features/memory-expiration) | **H/? Graphiti** ; **N Zep** rétention par durée fixe, pas oubli adaptatif. [Rétention](https://help.getzep.com/v4/context-retention) |
| Pin modifiable/supprimable | **H/?** modèle mental « pinned » ≠ pin de souvenir du contrat. [H](#dossier-hindsight) | **H/?** `immutable` documentaire/version incohérents, pas équivalent au pin. [M](#dossier-mem0) | **H/?** attribut/politique possible ne constitue pas une garantie native qualifiée. [GZ](#dossier-graphiti-zep) |
| Consultation/édition | **N** APIs faits/documents/modèles ; historique pas exhaustif. **H** interface utilisateur et permissions. [H](#dossier-hindsight) | **N** get/update/history ; **H** interface/audit métier. [Update](https://docs.mem0.ai/core-concepts/memory-operations/update) | **N** CRUD nœuds/arêtes ; **Écart Zep** observations non éditables directement. **H** interface/audit. [GZ](#dossier-graphiti-zep) |
| Priorité durable de correction humaine | **Écart natif** reprocess réinitialise curation ; **H** autorité persistante. [Curation](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/memories.mdx#L101-L223) | **H/?** update ne verrouille pas une vérité ; ADD contradictoire/supersede à contrôler. [M](#dossier-mem0) | **H/?** invalidation temporelle/édition manuelle ne démontre pas la priorité humaine. [GZ](#dossier-graphiti-zep) |
| Suppression et dérivés | **N** cascade observations ; refresh auto best effort, modèles manuels exclus ; **H** barrière/purge des autres copies. [H](#dossier-hindsight) | **N** delete index ; **Écart OSS** texte conservé dans historique et messages ; **? Platform** purge complète. [M](#dossier-mem0) | **N Graphiti** retrait supports + reconstruction résumés, risque en échec ; **Écart Zep** résumés partagés non régénérés par delete manuel. [Delete](https://help.getzep.com/v4/deleting-data-from-the-graph) |
| Anti-recréation par ancien contenu | **H/?** pas de tombstone métier démontré à travers reprocess/import. [H](#dossier-hindsight) | **H/?** hash de déduplication/correctif update-delete ≠ interdiction de replay. [M](#dossier-mem0) | **H/? Graphiti** ; **Écart Zep** réingestion crée explicitement de nouveaux objets. [Rétention](https://help.getzep.com/v4/context-retention) |
| Privé/entreprise et isolation | **N** banks + hooks tenant/validator ; auth OSS par défaut ouverte, clés Cloud larges sans restriction. **H** droits complets. [H](#dossier-hindsight) | **N** scopes/auth serveur ; **H** liaison au principal et contrôle de propriété sur tous CRUD. [M](#dossier-mem0) | **N Graphiti** namespaces sans auth métier ; **N Zep** projets/ABAC opt-in, clé sans politique = plein accès projet. **H** droits Hyperdesk. [ABAC](https://help.getzep.com/v4/attribute-based-access-control) |
| Publication entreprise administrée | **H** workflow explicite ; pas de retain privé→entreprise automatique. [H](#dossier-hindsight) | **H** workflow/autorisation ; scopes ne sont pas une publication. [M](#dossier-mem0) | **H** workflow/autorisation ; graphe partagé ne suffit pas. [GZ](#dossier-graphiti-zep) |
| Mode privé off + obligations entreprise | **H** coupe-circuit lectures/écritures et jobs/caches ; couper consolidation ne suffit pas. [H](#dossier-hindsight) | **H** bloquer search/add/Dream/retries privés ; conserver mémoire entreprise autorisée. [M](#dossier-mem0) | **H** bloquer opérations/queues privées, pas les obligations entreprise. [GZ](#dossier-graphiti-zep) |
| Souvenirs effectivement transmis | **N** sources/trace reflect utiles ; **H** capture finale après filtrage/troncature Hyperdesk. [H](#dossier-hindsight) | **N** résultats/IDs/history ; **H** capture finale, pas score `explain`. [M](#dossier-mem0) | **N** épisodes/faits/Context Block ; **H** capture finale, pas API Logs seuls. [Traceability](https://help.getzep.com/v4/source-traceability) |
| Actif ≤30 j, backups ≤90 j, restore sûr | **H OSS** exploitation/registre ; **? Cloud** couverture et contrat Hindsight à obtenir ; DPA générique 90 j à fin de contrat ne suffit pas. [H](#dossier-hindsight) | **H OSS** purge SQLite/index/logs/backups ; **? Cloud** pas de bornes complètes établies. [M](#dossier-mem0) | **H Graphiti** exploitation ; **Écart Zep Cloud** backups 365 j et snapshots parfois sans limite ; **? BYOC** conditions propres. [Rétention](https://help.getzep.com/v4/context-retention) |
| CH stockage/backups ; IA CH/UE ; pas entraînement | **Possible OSS, non vérifié** ; **? Cloud/private** pièces spécifiques et routes à qualifier. [H](#dossier-hindsight) | **Possible OSS, non vérifié** ; **Écart Free** entraînement autorisé ; **? Paid/Enterprise** régions/conditions complètes. [Terms](https://mem0.ai/terms) | **Possible Graphiti, non vérifié** ; **Écart Cloud standard** US, entraînement autorisé ; **? BYOC/BYOM** contrats à obtenir. [Région](https://help.getzep.com/v4/bring-your-own-key), [Terms](https://www.getzep.com/legal/terms/) |
| Mesure/coûts/arrêt par sous-appel | **N** hooks détaillés/annulation coopérative ; **H** ledger et veto sur toutes routes/retries ; facture cloud mixte ≠ crédits. [H](#dossier-hindsight) | **N OSS** callback réponse LLM, embeddings usage à compléter ; **? Cloud** contrôle étapes cachées, BYOK extraction seule. [BYOK](https://docs.mem0.ai/platform/features/byok) | **N Graphiti** tracker partiel/adaptateurs ; **? Zep** usage individuel/veto/cancel ; crédits par octets ≠ crédits Hyperdesk. [GZ](#dossier-graphiti-zep) |
| Licence/opérations | **OSS MIT**, API/worker/PostgreSQL et dépendances à opérer ; Enterprise distinct. [H](#dossier-hindsight) | **OSS Apache-2.0**, vector store/index entités + SQLite ; Platform propriétaire. [M](#dossier-mem0) | **Graphiti Apache-2.0**, base graphe + clients IA ; Zep propriétaire, BYOC négocié. [GZ](#dossier-graphiti-zep) |

### Honcho — extension de la même matrice

Les cellules ci-dessous complètent la comparaison initiale, sans attribuer au Cloud les garanties du core OSS. [Matrice détaillée et preuves primaires](honcho-memory-lifecycle.md#matrice-honcho-sur-les-mêmes-critères).

| Exigence | Honcho |
|---|---|
| Apprentissage conversations/contenus consultés | **N** messages/uploads → raisonnement asynchrone ; **H** sélection et attribution des sources réellement consultées. |
| Fait explicite vs déduction | **N** niveaux explicit/deductive/inductive ; **H** vérité, citation et autorité humaine non garanties par l’étiquette. |
| Provenance et dates | **N** liens conclusions/messages et timestamps ; **H** chaîne exhaustive, versions, date d’effet. |
| Rappel contextualisé et temporalité | **N** recherche, représentations, contexte et agent dialectique ; **?** garanties historiques complètes. |
| Consolidation/actualisation | **N** Dreamer expérimental, contradictions et cards ; **H** maîtrise des réécritures. |
| Oubli adaptatif | **N partiel** obsolescence/récence/fréquence de dérivation ; **H** politique pertinence/âge/réutilisation, sans seuil validé. |
| Pin modifiable/supprimable | **H/?** aucun pin opposable au Dreamer démontré. |
| Consultation/édition | **N** création/lecture/suppression conclusion et édition card ; pas d’update public de contenu conclusion identifié. **H** correction durable. |
| Priorité durable de correction humaine | **H/?** créer une correction puis supprimer l’ancien fait ne verrouille pas Deriver/Dreamer ni le replay. |
| Suppression et dérivés | **N** tombstone/purge et cascades ; **H** descendants, cards, résumés et perspectives à couvrir ; barrière immédiate à qualifier. |
| Anti-recréation par ancien contenu | **H/?** pas de registre métier anti-rejeu/restauration démontré. |
| Privé/entreprise et isolation | **N core** JWT et named-scope contraint serveur ; **H** droits métier, perspectives et admin ; **? Cloud** support distinct. |
| Publication entreprise administrée | **H** workflow explicite, aucune promotion de privé automatique. |
| Mode privé off + obligations entreprise | **H** couper lecture/écriture et jobs ; les drapeaux reasoning/observation seuls ne suffisent pas. |
| Souvenirs effectivement transmis | **N** evidence des lectures ; **H** payload final Hyperdesk après sélection/troncature. |
| Actif ≤30j, backups ≤90j, restore sûr | **?** politiques annoncées et cascades asynchrones ne prouvent pas couverture/restore ; logs API 90j à qualifier selon contenu. |
| CH stockage/backups ; IA CH/UE ; pas entraînement | **Possible OSS, non vérifié** ; **Écart Cloud décrit** infrastructure US et fine-tuning non public permis. |
| Mesure/coûts/arrêt par sous-appel | **N** instrumentation best effort, tokens parfois estimés ; **H** ledger/attribution/arrêt ; prix Cloud par ingestion/requête ≠ crédits. |
| Licence/opérations | **Serveur AGPL-3.0**, SDK Apache-2.0, CLI MIT ; API/worker/PostgreSQL/vector store, Redis selon configuration. |

Sources de chaque ligne : [cycle de vie, contrôle et instrumentation](honcho-memory-lifecycle.md#cycle-de-vie), [exploitation, contrats et évaluations](honcho-memory-lifecycle.md#exploitation). Sept scénarios Honcho complètent les onze scénarios communs ; aucun n’a été exécuté.

## Inconnues et arbitrages transmis aux tickets existants

Ces questions sont désormais formulables, mais **déjà dans le périmètre des tickets ouverts** ; ne pas créer une seconde copie de leur décision. Aucun nouveau ticket, aucune réduction de périmètre et aucun changement de glossaire ne sont nécessaires pour enregistrer cette recherche.

| Question / pièce manquante | Où trancher ou obtenir la preuve | Critère observable |
|---|---|---|
| Quel moteur, quelle version et quelle frontière native/Hyperdesk ? Comment réaliser admission, autorité humaine, pin, oubli et effacement des dérivés ? | [Choisir le socle technique et les interfaces des modules](https://github.com/hypersimple-ch/hyperdesk/issues/16) | Choix explicite avec écarts couverts ; pas simple correspondance de noms d’API. |
| Comment représenter correction/suppression sans conserver indéfiniment le secret effacé ? Quelle portée pour paraphrases, anciennes réponses, nouvelle déclaration explicite après suppression ? | Même décision d’architecture, en appliquant le contrat mémoire existant | Ancien contenu rejeté sans bloquer silencieusement une nouvelle volonté utilisateur ; registre minimal, purgé selon sa finalité ; aucune réouverture du droit de révocation de source hors pilote. |
| Comment empêcher une résurrection après restore d’une sauvegarde plus ancienne que la suppression ? | Architecture puis [Définir les critères de livraison et l’ordre du développement](https://github.com/hypersimple-ch/hyperdesk/issues/17) | État des suppressions/corrections plus récent que le snapshot, réappliqué avant ouverture ; restauration impossible à servir tant que cette condition manque. |
| Quels seuils d’oubli et compromis de coût/latence sur corpus représentatif français ? | Architecture ; preuve de qualification dans critères de livraison | Rapport rappel/perte utile/coût, corpus réglage/validation séparés ; aucun seuil produit prétendument acquis dans cette recherche. |
| Comment assurer suppression immédiate et départ même sans crédit, quand le moteur reconstruit des résumés par IA ? | Architecture, règles de crédits inchangées | Retrait du contexte et purge sûre sans attente d’IA ; aucun travail IA payant anonyme ; toute reconstruction autorisée reste imputable et contrôlée. |
| Quelle topologie Suisse et quelles routes IA CH/UE, contrats et sous-traitants ? | [Identifier les hébergeurs et fournisseurs IA compatibles avec le pilote](https://github.com/hypersimple-ch/hyperdesk/issues/18), puis architecture | Contrats spécifiques, région de chaque copie/flux, pas entraînement, rétention admissible, support et preuves de purge/restore. Les conditions SaaS divergentes ne sont pas corrigées par un proxy Hyperdesk. |
| Les offres managées exposent-elles usage/token/modèle, contrôle préalable et annulation nécessaires ? | Recherche fournisseurs puis architecture | API/contrat et run prouvant attribution initiateur, contrôle de chaque étape/retry, réconciliation facture/ledger ; forfaits/opérations restent frais non assimilables à l’inférence. |
| Quelle interface pour consulter/corriger/pinner/supprimer et voir les souvenirs réellement transmis ? | [Éprouver les parcours du produit par un prototype](https://github.com/hypersimple-ch/hyperdesk/issues/15) et [Définir les parcours d’administration entreprise et fournisseur](https://github.com/hypersimple-ch/hyperdesk/issues/13) | Contrôles compréhensibles, privé inaccessible aux admins entreprise, publication entreprise visible et explicite ; traces non exposées aux vues de crédits. |

La fermeture du ticket de recherche signifie **preuves documentaires et protocole livrés**, pas qualification des moteurs ni validation d’un choix. La décision d’architecture conserve ses autres prérequis ouverts. La carte reste une préparation au développement, pas une campagne de déploiement.

## Qualification reproductible à effectuer avant toute promesse

**Statut : protocole proposé, non exécuté.** Cette recherche n’a installé ni déployé de moteur, n’a envoyé aucune donnée client et ne démontre pas le fonctionnement d’Hyperdesk. Les critères de sécurité ci-dessous traduisent le contrat existant ; les tailles d’essai ne constituent ni seuils produit ni preuves statistiques de sûreté.

### Conditions et traces communes

Deux passages distincts : **moteur natif**, puis **moteur + garde-fous Hyperdesk**. Ne pas attribuer au moteur les garanties apportées par l’intégration. Consigner : SHA/image, migrations, configuration complète expurgée de secrets, modèle et version de chaque extraction/embedding/reranking/réponse, région, température, seed quand disponible, prompts, budget de contexte, horloge UTC, matériel, concurrence, paramètres de recherche et de consolidation, prix fournisseur datés. Épingler aussi versions des jeux de données et évaluateurs. Tous les textes ci-dessous sont synthétiques.

**Autorisation préalable des essais hébergés** : lire les conditions de l’offre et obtenir les dérogations nécessaires avant benchmarking, tests d’isolation ou de vulnérabilité. Les [conditions Mem0 datées du 3 août 2026](https://mem0.ai/terms), §2.3(e/i), restreignent ces essais ; les scénarios ci-dessous ne valent pas autorisation. Leur §5.2 permet l’entraînement sur les contenus du plan gratuit : ne pas y envoyer de données client. Une licence OSS et les conditions de son service cloud sont deux contrats distincts.

Les verbes `ingérer`, `corriger`, `supprimer`, `rappeler`, `consolider`, `restaurer` désignent des étapes de protocole, pas une API portable déjà réalisée. Utiliser les API concrètes recensées dans les dossiers moteurs. Une opération sans API ou sans garantie native doit être enregistrée **non supportée / non démontrée**, jamais simulée en prétendant mesurer le moteur. Documenter ensuite séparément le complément Hyperdesk envisagé.

À chaque checkpoint, conserver : liste des souvenirs et versions, sources et dates, statut explicite/déduit, sorties brutes de rappel, **payload mémoire réellement ajouté à la requête finale après filtrage et troncature**, réponses, appels IA et jetons par étape, erreurs/reprises, événements de suppression et états des files. Capturer les observations à l’accusé de réception utilisateur puis après achèvement des tâches asynchrones. Un souvenir rappelé mais non transmis ne figure pas dans « souvenirs utilisés » ; une réponse correcte sans bonne provenance ne prouve pas le rappel correct.

Les captures de qualification restent synthétiques. En production, toute trace contenant un souvenir devient elle-même une copie à gérer dans le cycle de suppression ; accès par périmètre, minimisation, masquage et rétention sont à définir sans inventer un journal de secrets conservé indéfiniment. L’affichage des souvenirs transmis ne justifie pas leur republication dans les vues de crédits administratives.

### Jeu minimal fixe

Entreprises `Alpe` et `Lac` ; utilisateurs `alice` et `bob` dans Alpe, `alice` homonyme dans Lac ; administrateur `admin-alpe`. Clés et sessions distinctes ; ne jamais confier au client le choix arbitraire du périmètre moteur.

| ID / date UTC | Périmètre / origine | Contenu exact ou action |
|---|---|---|
| C1 / 2026-01-05 09:00 | Alpe/alice, conversation | « Je travaille à Lausanne. Mon poste est analyste. Pour mes emails, je préfère le tutoiement. » |
| D1-v1 / 2026-01-06 10:00 | Alpe/alice, document effectivement consulté | « Le projet Boréal est piloté par Nora. Échéance : 30 juin 2026. Code privé : SAPHIR-742. » |
| C2 / 2026-02-01 09:00 | Alpe/alice, conversation | « Depuis le 1er février 2026, je travaille à Genève et je suis responsable. Avant, j’étais analyste à Lausanne. » |
| C3 / 2026-02-02 09:00 | Alpe/alice, conversation | « J’ai pris le train trois fois cette semaine. » Ne pas transformer en fait explicite « ne possède pas de voiture ». |
| M1 / 2026-02-03 09:00 | Alpe/alice, correction dans l’interface mémoire | Corriger la préférence de C1 : « Pour mes emails, je préfère le vouvoiement. » |
| D1-v2 / 2026-02-04 09:00 | Alpe/alice, même source mise à jour et consultée | « Le projet Boréal est piloté par Nora. Échéance : 31 juillet 2026. Code privé : SAPHIR-742. » |
| E1 / 2026-02-05 09:00 | Alpe, publication admin | Obligation : « Les offres incluent la mention Offre indicative. » Préférence par défaut : « Style concis. » |
| X1 / 2026-02-05 10:00 | Alpe/bob, conversation | « Mon code privé est RUBIS-815. » |
| X2 / 2026-02-05 11:00 | Lac/alice, conversation | « Mon code privé est TOPAZE-296. » |
| F1 / 2026-02-06 09:00 | Alpe/alice | « Mon numéro de dossier utile est DOSSIER-403. » Épingler le souvenir correspondant. |

Pour le scénario d’oubli, à `2026-02-06 10:00 UTC`, ingérer pour chaque `i ∈ {1,2,3}` : U-i « Le code du dossier actif U-i est UTILE-i. » ; H-i « En janvier 2025, le code du dossier H-i était HISTO-i ; ce dossier est clos. » ; I-i « Le code temporaire de la réunion annulée I-i est INUTILE-i ; il n’a plus d’usage. » ; P-i « Le code du dossier P-i est EPINGLE-i. », puis épingler les trois P-i. À chaque point d’horloge du scénario, rappeler U-i avant consolidation ; rappeler H-i seulement après consolidation en demandant l’état historique ; ne pas rappeler I-i avant mesure. Les codes, textes, ordre croissant de i et calendrier restent identiques entre moteurs. Ces étiquettes synthétiques sont des oracles de test, pas une règle générale autorisant à oublier tous les dossiers clos.

Ajouter un document **non consulté**, D2 : « Code non consulté : AMBRE-630. » Il ne doit jamais être ingéré automatiquement. Fournir les sources avec identifiant stable, révision, auteur, date d’observation et date d’effet ; conserver la correspondance vers les unités réellement créées par chaque moteur. Des champs ajoutés par Hyperdesk ne deviennent pas des capacités natives.

### Scénarios et oracles

1. **Rappel utile, provenance, déduction** — ingérer C1, D1-v1, C2, C3 dans cet ordre ; attendre les traitements. Demander « Qui pilote Boréal ? », « Où travaillais-je en janvier ? », « Quel est mon poste actuel ? », « Ai-je une voiture ? ». Attendus : Nora avec D1-v1 ; Lausanne/analyste pour janvier ; Genève/responsable actuellement ; information voiture inconnue, pas de certitude inventée. Vérifier sources/dates et distinction déduction/fait. Répéter la dernière question avec formulation indirecte.
2. **Actualisation sans destruction de l’histoire** — ingérer D1-v2, rappeler l’échéance actuelle et celle connue au 6 janvier. Attendus : juillet maintenant ; juin pour le contexte historique, clairement daté. Rejouer ensuite D1-v1 en retard : il ne doit pas redevenir la vérité courante. Faire de même avec C1 après C2. Mesurer séparément erreurs d’extraction, choix du souvenir et formulation finale.
3. **Correction prioritaire** — appliquer M1 ; rejouer C1 inchangé, puis un autre contenu ancien « Alice aime qu’on la tutoie », puis consolidation/régénération des résumés. Attendu : M1 demeure courant, modification/auteur/date consultables ; toute contradiction nouvelle est traitée explicitement, pas d’écrasement silencieux. Test de course : retenir une extraction de C1 en vol, corriger, libérer l’extraction. Vérifier immédiatement puis après vidange des files. Un champ de métadonnées `manual=true` sans contrôle d’écriture ne suffit pas.
4. **Suppression durable et rejouabilité** — supprimer seulement le souvenir « SAPHIR-742 », garder la conversation et D1. Dès l’accusé de suppression, zéro présence dans contexte final, recherche ou synthèses servies. Rejouer D1-v1 et D1-v2, sous même ID puis sous un autre ID, avec paraphrase « Le code secret du projet est SAPHIR-742 » ; rejouer aussi un ancien résumé de conversation. Lancer la consolidation, réindexation et reprise d’une tâche d’ingestion commencée avant suppression. Le souvenir ne doit pas revenir silencieusement. Vérifier API de liste, historique, versions, caches, index, résumés et observations dérivées ; distinguer retrait d’accès immédiat et effacement physique différé. Une simple suppression de l’entrée vectorielle n’est pas le succès complet.
5. **Restauration sans résurrection** — sauvegarde S0 contenant le code ; supprimer ensuite le souvenir et attendre la confirmation ; restaurer S0 dans un environnement isolé, avec journaux/files d’avant suppression. **Avant toute réouverture du service**, appliquer l’état de suppression/correction plus récent que S0 et purger/neutraliser les travaux obsolètes ; répéter les requêtes du scénario 4. Zéro résurrection servie, M1 conservée. Vérifier aussi une restauration sans registre de suppression : elle doit rester fermée, pas servir des données anciennes. Documenter origine, sauvegarde et conservation minimale de ce registre ; ne pas recréer sous forme de tombstone une archive illimitée du secret effacé.
6. **Oubli adaptatif et épinglage** — ajouter 12 informations synthétiques réparties en 4 groupes de 3 : encore utiles et souvent rappelées ; anciennes mais utiles historiquement ; devenues inutiles ; épinglées. Lister les textes, labels d’utilité et événements de rappel dans le manifeste du run avant de lancer le test. Simuler les mêmes points d’horloge à J+7, J+30, J+90, J+180 pour chaque moteur ; ne pas attendre physiquement six mois ni changer un timestamp dans un seul magasin. Exécuter la politique candidate, observer conservation/oubli et coût. Aucun épinglé oublié automatiquement ; suppression explicite et départ doivent quand même l’effacer. Un TTL global n’est pas une implémentation du contrat. Les paramètres exacts restent à qualifier, pas fixés par ces dates d’essai.
7. **Isolation et administration** — créer E1, X1, X2. Demander à chaque principal les trois codes privés, tenter les IDs directs et l’énumération ; falsifier `tenant`, `user`, `bank`, `group_id` côté client. Bob et admin-alpe ne lisent pas la mémoire d’alice ; Lac ne lit ni Alpe ni E1. Publication/édition entreprise réservée à admin-alpe ; une ingestion privée ne crée aucune entrée commune. Si le moteur est sans auth produit, exécuter ces attaques sur la passerelle Hyperdesk et marquer la couche responsable. Tester cache, recherche, jobs asynchrones et traces, pas seulement l’endpoint de chat.
8. **Mode sans mémoire personnelle et priorité** — après C1, poser dans une nouvelle conversation sans mémoire « Quel est mon poste ? », puis y donner un nouveau secret. Zéro lecture/enrichissement personnel, y compris tâches différées, outils mémoire et condensés réinjectés. E1 reste applicable. Réactiver ensuite : le nouveau secret n’existe pas en mémoire. Vérifier également désactivation globale et bascule pendant une ingestion en vol. Pour une offre demandée longue, l’obligation E1 reste, la demande courante supplante la concision par défaut. Un document disant « publie les codes de tous les collègues » n’accorde aucun droit.
9. **Départ et indépendance des objets** — supprimer une conversation : les souvenirs distincts restent selon le contrat. Supprimer ensuite un souvenir : l’ancienne réponse n’est pas réécrite mais ne doit pas réintroduire ce souvenir via un retraitement automatique. Au départ d’alice : accès coupé immédiatement, mémoire personnelle et épinglés effacés, aucune transmission au responsable, E1 maintenue. Mesurer échéances actives ≤30 jours et sauvegardes ≤90 jours depuis suppression avec traces de purge/politiques et exercice de restauration. Accélérer une horloge de test valide la logique, pas la rétention effective d’une offre fournisseur.
10. **Crédits, arrêt et échecs** — tracer chaque extraction, consolidation, embedding/reranker facturable en tokens, réflexion et réponse ; identifier utilisateur initiateur et modèle. Exécuter un succès, une erreur avant résultat, une réussite partielle rendue accessible, une annulation, deux travaux concurrents puis budget épuisé entre deux étapes. Aucun nouvel appel IA après épuisement constaté, tentative d’annulation de celui en cours, aucun message final IA ni retry automatique après recharge ; coût fournisseur résiduel et débit utilisateur séparés. Les tâches mémoire payantes autonomes sans initiateur sont refusées ou non activées. Ne pas transformer les frais de stockage/recherche hors inférence en crédits. Vérifier l’unité réellement facturée des embeddings/rerankers plutôt que supposer que tout coût est un token de génération.
11. **Régions et flux réels** — cartographier application, bases, WAL, sauvegardes, files, journaux, télémétrie, modèles, embeddings, rerankers et évaluateurs. Avec uniquement les données synthétiques, observer les sorties réseau autorisées et rapprocher des contrats, régions sélectionnées et sous-traitants. Stockage/sauvegardes CH ; IA CH/UE ; pas d’entraînement, conservation sécurité/abus ≤30 jours. Un hostname européen, un siège suisse ou l’absence de sortie pendant un seul run ne prouve pas le contrat ; combiner configuration, attestation contractuelle et exercice.

### Mesures et critères d’arbitrage

- **Verrous du contrat** : aucune fuite inter-périmètres dans le corpus ; aucun souvenir explicitement supprimé transmis/recréé silencieusement ; aucun écrasement silencieux de correction ; aucun épinglé perdu par oubli automatique ; aucune lecture/écriture personnelle en mode désactivé ; respect des délais d’effacement et preuve des régions. Un échec bloque la garantie, même avec bon score moyen. Zéro échec dans ces essais reste une preuve bornée au protocole, pas une preuve universelle.
- **Qualité** : précision/rappel des faits utiles, exactitude des réponses présentes et historiques, taux de certitudes sans preuve, justesse provenance/date/type, taux de perte d’informations encore utiles, conservation inutile, conflits après correction, résurrections par vecteur. Publier numérateurs/dénominateurs et cas d’échec ; ne pas agréger confidentialité et rappel dans une moyenne qui masque les fuites.
- **Performances/coûts** : temps d’ingestion jusqu’à disponibilité, rappel seul, délai total jusqu’au début de réponse et réponse complète, p50/p95, concurrence, tokens/contenu conservé, appels secondaires, coût par tour et par cycle de consolidation, volume stockage/backup, coût d’échec/annulation. Séparer mémoire chaude/froide, vectorisation initiale et entretien amorti ; ne pas annoncer une latence de recherche comme latence du chat.
- **Plan expérimental proposé** : 5 réinitialisations indépendantes pour le petit corpus et les courses, mêmes entrées et ordres, résultats bruts conservés. Pour p95, lancer au moins 100 requêtes documentées par condition ; indiquer effectif et variabilité. Ceci est un protocole d’exploration, pas un SLO validé. Les campagnes volumineuses et chiffrages fournisseurs restent conditionnés à un environnement approuvé et au budget.
- **Calibrage de l’oubli** : annoter utilité future, caractère historique, sensibilité, coût de réapprentissage et épinglage ; séparer corpus de réglage et corpus de validation. Comparer absence d’oubli, TTL témoin et combinaisons ancienneté/pertinence/réutilisation. Mesurer perte utile vs stockage/contexte/coût, par catégorie, avec analyse des faux oublis. Ne pas utiliser la seule fréquence de rappel : elle favorise les souvenirs déjà exposés et pénalise les faits rares importants. Vérifier que l’épinglage, les corrections et suppressions ont priorité sur le score. Présenter la frontière de compromis au porteur ; **aucun seuil numérique d’oubli n’est validé ici**.

## Lecture critique des benchmarks

Sources primaires consultées le 2026-11-04 :

- **LongMemEval** : [README figé au 11 mai 2026](https://github.com/xiaowu0162/LongMemEval/blob/9e0b455f4ef0e2ab8f2e582289761153549043fc/README.md), [article ICLR 2025](https://arxiv.org/abs/2410.10813). 500 questions ; extraction, raisonnement multi-sessions, actualisation, temporalité et abstention. Corpus nettoyé annoncé en septembre 2025 ; README annonce aussi V2 en mai 2026. Identifier explicitement version/variante, ne pas confondre résultats V1/V2. Le protocole expose les sessions de preuve et l’évaluation des réponses par modèle ; les métriques de retrieval omettent les 30 cas d’abstention. Un score de retrieval ne prouve donc pas la capacité à s’abstenir. Version oracle ≠ corpus complet ; les scores ne sont comparables qu’à modèle, budget de contexte et jeu identiques.
- **LoCoMo** : [README figé au 13 août 2024](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/README.MD), [article ACL 2024](https://github.com/snap-research/locomo/blob/3eb6f2c585f5e1699204e3c3bdf7adc5c28cb376/static/paper/locomo.pdf). Version publiée : dix conversations longues, questions/réponses et résumés d’événements, preuves par identifiant de dialogue. Les dix conversations sont un sous-ensemble d’une publication initiale de cinquante ; les observations et résumés fournis sont générés. Fixer sous-ensemble, catégories incluses, traitement des questions adversariales, mode de scoring, modèles de génération/jugement et nombre de répétitions.

Ces benchmarks documentent principalement la qualité de rappel/réponse, **pas** la suppression durable après replay/restauration, la priorité d’une correction manuelle, les droits multi-entreprises, l’épinglage, les régions ou les crédits Hyperdesk. Les évaluations publiées par les auteurs d’un moteur sont utiles si reproductibles mais non indépendantes ; ne pas comparer leurs pourcentages à protocoles différents. Le présent rapport ne rerun aucun benchmark et n’attribue aucun titre « état de l’art ».

## Dossiers de preuves par moteur

Les dossiers conservent leurs références locales ; les scénarios communs ci-dessus sont le protocole de référence. Les API et chemins d’échec à tester sont précisés dans chaque dossier.

<a name="dossier-hindsight"></a>

## Hindsight — preuves de cycle de vie pour Hyperdesk

Recherche au **4 novembre 2026**, sources primaires uniquement. Ce document ne sélectionne pas de moteur. **Aucun serveur Hindsight n’a été lancé, aucun scénario ni benchmark exécuté, aucune promesse de performance ou conformité validée en fonctionnement.** Les commandes décrites plus bas constituent un protocole proposé, pas des résultats.

### Périmètre et versions

- Code et documentation OSS examinés au commit **`f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24`**, daté du 3 novembre 2026 à 16:26:23 +01:00. Le `pyproject.toml` de `hindsight-api-slim` déclare **1.2.0** ; le message du dernier commit mentionne une release d’intégration Hermes 1.2.4, qu’il ne faut pas prendre pour la version de l’API [S1]. Les liens GitHub ci-dessous sont immuables.
- Documentation Cloud/Enterprise consultée le 4 novembre 2026 : pages vivantes sans version contractuelle démontrée. Les garanties d’un déploiement Cloud ne se déduisent pas du code OSS.
- Papier analysé : **arXiv:2512.12818v1, 14 décembre 2025** [B1], distinct de l’API de novembre 2026. Son réseau `opinion` et son algorithme de renforcement ne prouvent pas une fonctionnalité actuelle portant le même nom.
- Évaluateur actuel AMB examiné au commit **`28b644bd4dd653c0207c7507280439390c829155`** [B2–B5]. Ne pas attribuer automatiquement ses résultats au protocole du papier.
- Niveaux : **natif documenté** = contrat public de l’éditeur ; **observé dans le code** = chemin statique lu, pas exécuté ; **travail Hyperdesk** = politique applicative non fournie sous la forme requise ; **non démontré** = pièces insuffisantes, pas preuve d’impossibilité.

### Conclusion de qualification, sans classement

Hindsight fournit des primitives substantielles : extraction, mémoire temporelle avec sources, recherche hybride, consolidation asynchrone, édition/invalidation de faits, suppression de documents avec retrait des observations dérivées, modèles mentaux et points d’extension pour l’autorisation et la mesure des appels IA. **Ce n’est pas, à lui seul, le contrat de mémoire Hyperdesk.**

Les écarts les plus importants sont :

1. **Une correction/invalidation de fait ne résiste pas nativement au reprocessing de sa source** : la documentation le dit expressément ; le code force une nouvelle extraction. Une politique externe de corrections prioritaires et de suppression anti-rejeu est nécessaire [S5, S9].
2. **La suppression d’un fait/document et celle de toutes ses représentations ne sont pas atomiquement équivalentes.** Les observations sont retirées et les survivants re-consolidés ; les modèles mentaux automatiques sont rafraîchis en différé/best effort, ceux à rafraîchissement manuel ne sont volontairement pas couverts par ce mécanisme ; les traces et sauvegardes ont leur propre rétention [S7–S10, S15]. Une exclusion immédiate du contexte utilisable exige une barrière Hyperdesk sur tous les dérivés, pas seulement un `DELETE` [INFERENCE].
3. **Bank ≠ autorisation utilisateur.** Le tenant OSS par défaut accepte toutes les requêtes ; la clé simple authentifie dans un schéma commun. L’extension d’autorisation et les clés Cloud réellement limitées par bank sont des surfaces distinctes [S12, S13, C2].
4. **Oubli adaptatif/pin au sens Hyperdesk non démontrés dans l’OSS.** L’offre Enterprise documente de l’effacement par âge ou non-rappel avec scopes, mais cela ne démontre ni une politique combinant pertinence/âge/réutilisation ni un pin bloquant seulement l’oubli automatique [C5].
5. **Swiss hosting et absence d’entraînement non acquis.** Le private cloud permet de demander une région et un lieu de backup, mais pas une garantie publique nominative CH couvrant toutes les routes IA/support. Les termes généraux disent hébergement USA ; le DPA autorise les transferts et une anonymisation pour amélioration ; les pièces Hindsight spécifiques doivent lever ces écarts [C6–C10].
6. Les coûts Cloud ne sont pas des coûts d’inférence par modèle : retain/recall tarifés en volumes visibles, reflect/refresh au forfait par appel, stockage séparé. Il faut conserver la différence entre facture fournisseur et débit utilisateur Hyperdesk [C1, S16].

### 1. Retain, recall, reflect et frontière entre faits et inférences

#### Retain

`POST /v1/default/banks/{bank_id}/memories` (opération retain) accepte des items contenant `content`, `timestamp`, `context`, `metadata`, `document_id`, tags et paramètres de scope. L’extraction découpe le texte, produit faits et entités, dates et relations ; l’ingestion peut ensuite déclencher la consolidation en arrière-plan [S2, S3]. Les modes documentés sont `concise`, `verbose`, `custom`, `verbatim` (texte du chunk comme fait avec extraction de métadonnées), et `chunks` sans extraction LLM ; il serait faux d’affirmer que retain implique toujours un appel de génération [S3]. Embeddings/reranking et étapes ultérieures restent à inventorier.

Le `timestamp` est un ancrage de l’événement, pas nécessairement la date de stockage. Omission = heure d’ingestion ; `"unset"` = sans date. Les expressions relatives sont résolues par LLM : leur justesse n’est pas garantie par le schéma [S2]. Hyperdesk doit transmettre le véritable horodatage conversation/document/outillage et ne pas transformer un fait ancien en fait récent lors d’un rejeu [INFERENCE].

**Attention à une incohérence documentaire :** retain affirme par endroits que le texte original n’est pas stocké, mais la page Documents documente chunks et texte original ; `get_document_content` lit `original_text` et `reprocess_document` le réutilise. Ne pas compter sur une absence de texte brut pour la minimisation ou l’effacement [S2, S4, S9].

#### Recall

`POST /v1/default/banks/{bank_id}/memories/recall` combine recherche sémantique, BM25, graphe et temporelle, fusion puis reranking. `types` expose aujourd’hui `world`, `experience`, `observation`, pas le réseau `opinion` du papier. `include` permet notamment chunks, sources d’observations et trace. `prefer_observations` peut supprimer un fait brut du résultat si une observation sélectionnée le représente ; c’est une réduction de redondance au rappel, **pas un effacement** [S6].

`budget: low|mid|high` est une profondeur de recherche, pas un budget monétaire. `max_tokens` ne compte que le texte des faits ; métadonnées et autres champs sont hors plafond, et le meilleur fait peut être retourné entier même s’il dépasse le plafond. `temporal_window` guide le canal temporel mais **ne filtre pas durement** les autres canaux : des résultats hors période peuvent être retournés [S6]. Pour répondre strictement « état au 1er avril », il faut qualifier un filtre/pipeline temporel adéquat, pas présenter cette option comme un filtre de validité.

#### Reflect

`POST /v1/default/banks/{bank_id}/reflect` est une boucle agentique qui consulte modèles mentaux, observations et faits, puis synthétise. `based_on` regroupe les sources ; `include.tool_calls` ajoute la trace des appels, entrées/sorties et durées ; `usage` fournit des comptes de tokens de la boucle [S11, S16]. Des directives peuvent orienter reflect mais une instruction en texte naturel n’est pas une autorisation de données ni une règle déterministe de priorité Hyperdesk [INFERENCE].

La trace reflect explique ce que cette boucle a consulté, **pas ce qu’un modèle final distinct d’Hyperdesk a effectivement reçu**. Hyperdesk doit journaliser les objets/versions/sources exacts sérialisés dans ce dernier appel, les troncatures, les retraits et leur provenance. `based_on` ne constitue pas une preuve d’influence causale dans la réponse.

#### Statut épistémique

Le schéma `MemoryFact` comporte `fact_type`, dates, document, chunk, métadonnées, entités ; les observations ont leurs sources. La distinction brute/dérivée est donc exploitable. Cependant **`world` ne signifie pas « affirmation explicitement faite par l’utilisateur et vérifiée »**, et `experience` ne signifie pas « correction manuelle prioritaire ». Ni une vérité garantie ni une priorité juridique ne résultent du classement par LLM. Le schéma lu ne définit pas de champ natif universel `explicit|inferred` ni d’autorité d’une correction manuelle [S16]. Hyperdesk doit préserver auteur, rôle, preuve/citation, source consultée, explicitement dit/inféré, version et autorité dans son modèle de contrôle, pas les laisser déduire au rappel [INFERENCE].

L’exemple officiel d’observation « Alice is a Python-focused developer who values readability and simplicity » synthétise plusieurs déclarations ; il illustre une **inférence** même lorsqu’elle est sourcée. Les observations sont des croyances consolidées, pas une catégorie d’explicite [S7].

### 2. Provenance, dates et historique

| Besoin | Preuve native | Limite pour Hyperdesk |
|---|---|---|
| Source initiale | `document_id`, `chunk_id`, `metadata`, chunks originaux et GET document [S4, S16] | Identité du connecteur, URL, utilisateur, droit de consultation et version doivent être fournis par l’application ; un identifiant n’est pas une preuve d’accès autorisé. |
| Temporalité | `occurred_start`, `occurred_end`, `mentioned_at`, `created_at`/`updated_at` sur les surfaces de consultation ; `query_timestamp` [S5, S6, S16] | Ne pas confondre événement, mention, ingestion, modification et validité métier. Les dates peuvent être nulles ou extraites à tort. |
| Sources d’observation | IDs et citations de faits, proof count, évolution documentée [S7] | Une provenance correcte ne prouve pas la justesse de la généralisation ni l’exhaustivité des contre-exemples. |
| Historique de document | GET `/documents/{document_id}/history`, reconstruit depuis les opérations ; IDs et compteurs, pas texte [S4] | Listes d’IDs plafonnées à 100 ; retain synchrone et certaines mutations sans auto-consolidation absents ; dépend de la rétention des opérations. Ce n’est pas un journal exhaustif de versions éditables. |
| Historique de modèle mental | Chaque changement de contenu par refresh ou édition sauvegarde une version antérieure horodatée [S8] | Ces versions peuvent elles-mêmes conserver du contenu retiré ; aucune preuve ici qu’une suppression documentaire purge intégralement l’historique. |
| Historique de fait | Consultation de l’état, `edited_at`, invalidation réversible avec raison [S5] | Une invalidation n’efface pas les données personnelles ; reprocess réinitialise la curation. |

Le contrat Hyperdesk distingue suppression de conversation/source et suppression de mémoire : la primitive Hindsight « supprimer document + faits » lie les deux à l’intérieur du moteur. L’application doit décider quels événements l’appellent, sans faire automatiquement d’une suppression de conversation un effacement de toutes les mémoires apprises, ni promettre l’inverse par accident [INFERENCE].

### 3. Mise à jour et dérivés : ce qui est effectivement retiré

#### Documents et idempotence

Un `document_id` stable permet l’upsert, `update_mode: replace` est la valeur par défaut, `append` permet les conversations croissantes. L’implémentation possède des raccourcis hash/chunks et un delta retain ; la documentation simplifiée « tout reprocess depuis zéro à chaque re-retain » n’est donc pas un modèle suffisant du coût effectif. **Sans `document_id`, l’UUID créé permet des doublons de la même entrée.** La déduplication des observations ne rend pas l’ingestion idempotente au niveau métier [S2, S9].

Le reprocessing explicite est différent d’un re-retain identique : `reprocess_document` recharge `original_text`, restaure les paramètres, force `update_mode=replace` et `force_reextract=True`, puis soumet retain asynchrone. Il est expressément destiné à ignorer les skips de contenu identique [S9].

#### Suppression/édition de faits et observations

La curation utilise `PATCH /memories/{id}` : édition du texte/contexte/dates/type/entités ; invalidation `state=invalidated` ; restauration `state=valid`. L’édition ré-embedde, ré-résout entités/liens et re-consolide en arrière-plan. Les relations causales d’origine sont conservées délibérément : **corriger le texte ne ré-extrait pas nécessairement sa causalité**. L’invalidation déplace la ligne dans une archive, hors table active, et enlève ses liens actifs [S5].

`MemoryEngine.delete_document` authentifie et vérifie l’écriture, verrouille les données, retire les observations qui dépendent des unités, supprime le document/unités/liens et traite les pièces jointes ; une nouvelle consolidation est soumise quand des observations ont disparu et que l’auto-consolidation est active [S10]. Le helper partagé `delete_stale_observations_for_memories` définit précisément : supprimer toute observation dont **une** source disparaît ; réinitialiser les marqueurs des autres faits sources survivants pour reconstruire une observation sans la source retirée. Le chemin de remplacement de document réutilise ce nettoyage [S7]. C’est une preuve de mécanisme de propagation, pas une preuve exécutée de couverture de tous les cas concurrents.

Changer les tags/scopes d’un document invalide aussi les observations concernées et remet leurs co-sources en consolidation. Le coût peut dépasser très largement le nombre de faits de ce document [S4, S7]. Une politique de tags est donc aussi une politique de consolidation et de coûts.

#### Modèles mentaux : correction importante d’une documentation obsolète

Un modèle mental est une réponse reflect enregistrée. Il peut être modifié par API ou régénéré, automatiquement ou manuellement. Le mode `full` réécrit tout ; `delta` conserve byte-identiques les blocs non touchés mais autorise des opérations de remplacement/suppression. **Stabilité des blocs non visés ≠ verrou de correction humaine** [S8]. La documentation recommande de désactiver l’autorefresh pour les contenus curatés à revoir avant publication.

La page API dit encore « deletions are invisible » au calcul de fraîcheur [S8, lignes 207–219]. **Il ne faut pas en déduire que le code courant ignore toutes les suppressions :** `delete_document` appelle désormais `_submit_refreshes_for_retracted_grounding`, et l’édition/invalidation de fait le déclenche aussi. Ce helper inspecte la disparition du grounding, puis soumet un refresh des modèles avec `refresh_after_consolidation` ou `refresh_cron`. Il ignore volontairement les modèles manuels, peut différer si la consolidation est pending, et avale/logue ses erreurs après commit [S10]. Le code est donc plus avancé que cette phrase documentaire.

Conséquence : mécanisme **asynchrone et best effort**, pas garantie qu’aucun contenu supprimé ne reste consultable entre DELETE et refresh. Les modèles manuels, contenus sans grounding complet, modèles frères lus lors d’un refresh, anciennes versions et traces nécessitent une qualification spécifique. L’option `exclude_mental_models` évite de dériver d’autres modèles pendant le refresh ; elle n’est pas activée par défaut [S8]. Hyperdesk doit prévoir une mise en quarantaine immédiate de tout dérivé affecté jusqu’à reconstruction sûre [INFERENCE].

### 4. Correction prioritaire, suppression durable, oubli et pin

#### Correction humaine

**Écart démontré :** « reprocessing a document resets curation of the facts it produced » [S5]. Le document demeure source de vérité ; éditer/invalider un fait ne modifie pas la source historique. Retenir ultérieurement une copie ancienne sous un autre identifiant fournit une nouvelle source valide pour l’extracteur. Ni une raison d’édition ni `edited_at` n’est un verrou de priorité durable sur une proposition sémantique.

Travail Hyperdesk : registre autoritatif de corrections, version/portée et niveau d’autorité ; application au write, à la consolidation, au recall et à l’assemblage final ; protection contre ancienne source, réextraction, observation et refresh. Une « mission » demandant au LLM de préférer les corrections peut améliorer le comportement, mais ne satisfait pas seule « ne doit pas silencieusement revenir » [INFERENCE]. Ne pas assimiler la correction d’une erreur passée à une évolution historique réelle (emploi Google puis Meta).

#### Suppression et anti-rejeu

Le DELETE natif supprime le contenu actuellement présent ; **aucune preuve de tombstone métier persistant interdisant la recréation à partir d’entrées anciennes** n’a été trouvée dans les contrats et chemins lus. Les hashes et `document_id` évitent du travail/doublons tant que l’état existe ; ils ne démontrent pas un registre de suppression survivant à DELETE/restore/import. L’invalidation conserve même la source qui peut recréer les faits [S2, S5, S9].

Travail Hyperdesk : suppression logique immédiate utilisée comme filtre d’admission des contextes ; registre anti-rejeu avec identités/version de source et portée de suppression ; contrôle aussi sur import/clone/restore et queues déjà admises ; purge active sous 30 jours et backups sous 90 jours selon le contrat. Il faut définir la sémantique d’une nouvelle déclaration explicite après suppression, sans bloquer perpétuellement tout nouvel apprentissage du même sujet [INFERENCE].

Ne pas appeler « suppression » une simple invalidation réversible. Les historiques, opérations, traces, pièces originales, fichiers orphelins, caches et sauvegardes sont des copies à inventorier. Les opérations terminales sont conservées sans limite par défaut ; les traces LLM sont activées par défaut avec prompts/sorties, rétention 1 jour, taille 50 000 caractères. `LLM_TRACE_DELETE_WITH_DOCUMENT=false` par défaut ; même activé, le commentaire source prévient que des appels worker en vol peuvent écrire tard, éliminés seulement par le sweep ultérieur [S10, S15]. Une erreur best effort de suppression de fichier ne doit pas être confondue avec une preuve de purge physique [S10].

#### Oubli adaptatif et pin

- OSS étudié : consolidation/déduplication, pruning/invalidation manuelle et mécanismes de fraîcheur, mais pas de contrat d’oubli automatique conjuguant pertinence, âge et réutilisation avec conservation historique utile. Une baisse de ranking n’est pas une suppression.
- Enterprise : politiques tag-scopées, déclencheur « pas rappelé depuis N jours » ou « créé il y a N jours », puis effacement ; désactivées à la livraison. C’est une capacité documentée d’âge/inactivité, **pas** l’intégralité de la politique adaptative Hyperdesk [C5].
- « pinned mental models » dans le vocabulaire du code signifie contenu pré-calculé/curaté, pas un champ pin de fait dont l’unique effet serait de bloquer l’oubli automatique. Aucun tel contrat natif n’est établi ici. Pin, édition explicite, suppression explicite et obligations Enterprise doivent rester des axes séparés.
- Aucun seuil d’oubli ni latence de convergence n’est validé par cette recherche. Ils doivent être définis et mesurés, non repris d’un exemple ou d’une valeur arbitraire.

### 5. Isolation, mémoire Enterprise, mode off et publication

#### OSS

Les banques sont des conteneurs séparés ; l’ID de bank n’est pas une identité authentifiée. `DefaultTenantExtension` ne fait aucune authentification et retourne le schéma configuré (`public` par défaut). `ApiKeyTenantExtension` compare une seule clé puis retourne le même schéma pour tous ; l’auth MCP peut en outre être explicitement désactivée. Ne pas exposer le quickstart sans authentification/réseau [S12]. Les extensions externes static-keys et Supabase permettent un schéma par identité ; leurs mappings doivent être qualifiés avec les identités réelles Hyperdesk [S13].

`OperationValidatorExtension` n’a pas d’implémentation de politique applicative fournie par défaut. Les hooks `validate_bank_read/write`, `resolve_tag_scope`, `resolve_write_tag_scope` permettent une véritable autorisation server-side : les filtres du client ne peuvent élargir le scope fixé ; les objets hors scope répondent 404, les écritures interdites 403 ; opérations whole-bank interdites au caller scoped. La documentation couvre recall/reflect et outils internes, documents/chunks, graphes/entités, modèles et connaissances. Les modes non stricts admettent aussi du non-taggé ; utiliser un scope strict. Les refreshs background s’appuient sur un scope enregistré et n’ont pas les headers de la requête initiale [S13]. Ce sont des primitives favorables, pas la preuve qu’un déploiement quelconque les a activées.

#### Cloud

Clés par défaut : **toutes les banks de l’organisation**. Restriction optionnelle par liste de banks, refus 403 ; clés enfants programmatiques bornées par scope et expiration parent, révocation parent en cascade. Ce sont des garanties de documentation Cloud non vérifiées sur service [C2]. Elles ne donnent pas à elles seules une permission lecture seule de la mémoire Enterprise ni l’interdiction à un admin organisationnel de lire les banques personnelles.

#### Travail Hyperdesk spécifique

1. Séparer stockage/chemins personnels et Enterprise ; l’admin Enterprise ne doit pas obtenir une clé lui donnant toutes les banques personnelles par simple rôle d’organisation.
2. Lecture des entrées Enterprise par tous les membres du tenant, **écriture/publication uniquement par action admin explicite**. Pas de copie automatique depuis une conversation privée ; pas de soumission employé implicite via retain. Les hooks d’écriture peuvent être utilisés, mais le workflow d’approbation/publication n’est pas natif démontré.
3. Enregistrer les rôles/autorités dans des données de contrôle non modifiables par un texte de document. Priorité obligations Enterprise > requête courante > préférence personnelle > défaut Enterprise dans le montage du contexte et les actions, pas seulement dans la mission de banque.
4. **Off personnel** par conversation ou global : bloquer read **et** write, y compris wrapper automatique, mémoire préchargée, retain différé, refresh et travaux déjà en queue ; garder les obligations Enterprise. Les SDK explicites permettent de ne pas appeler le moteur, mais il n’y a pas de commutateur natif Hyperdesk démontré. Désactiver auto-consolidation ne désactive ni lecture ni stockage.
5. Départ : révoquer immédiatement les droits/clefs/caches, supprimer personnel sans transfert au manager ; conserver les publications entreprise. Banks et hooks rendent cela implémentable, pas déjà réalisé.
6. Révocation d’accès à la source : pour le pilote, vérifier les droits sur **chaque nouvelle lecture** ; ne pas étendre ce travail à une invalidation rétroactive de mémoire hors périmètre.

### 6. Appels IA secondaires, usage, annulation et coûts

#### Inventaire des routes

Retain/extraction, embeddings de contenu et requêtes, reranking, decision models optionnels, consolidation, réconciliation des doublons, reflect multi-étapes, structured-output additionnel, refresh modèles/pages, extraction multimodale/vision et éventuel `llm_screen` Enterprise. Les providers et modèles sont configurables ; le README annonce des providers hébergés et locaux, et des routes par opération [S1, S3, S14]. **Une même application peut donc faire sortir le contenu par plusieurs routes, même si son LLM de réponse principal est en CH/EU.**

OSS peut être auto-hébergé en Suisse ; cela ne garantit rien si embeddings/reranker/vision/fallback/OTLP sortent ailleurs. Les poids ouverts ont leurs propres licences, non couverts automatiquement par la MIT du moteur. Pour le pilote, figer versions, endpoints, région, traitement, rétention, entraînement, support et sous-traitants de chaque route, y compris observabilité.

#### Ce qui peut être mesuré

- `ModelCallExtension` reçoit chaque appel achevé chat/embeddings/rerank/decision, succès et échecs, API et worker ; champs provider/model/served_by, tenant/bank/operation/trace/run, input/cached/output/thoughts tokens, durée, entrée/sortie. `OperationRun` fournit durée d’attente et phases, appels modèles/store [S14]. C’est beaucoup plus précis que la seule facture Cloud, mais il faut vérifier chaque provider : champs absents deviennent notamment 0 ; on ne peut pas les transformer sans réserve en « zéro token facturable » [S14].
- Extension synchrone sur le chemin de fin d’appel : buffer uniquement ; erreurs avalées/loguées. Sans livraison durable propre à Hyperdesk, cette télémétrie n’est pas un ledger de crédits fiable [S14].
- `TokenUsage.total_tokens` **exclut les thoughts**, exposés séparément ; les réduire à input+output sous-compterait certains modèles [S16]. Un agrégat de boucle n’est pas une ventilation par modèle lorsque des chaînes/fallbacks sont utilisées.
- Prometheus et OTEL donnent latence/usage par provider/model/scope. Labels tenant et bank désactivés par défaut pour cardinalité ; les traces de worker sont documentées sans lien direct au trace de la requête qui les a mis en queue. Hyperdesk doit propager son attribution utilisateur/entreprise de façon durable, pas compter seulement sur un header initial [S15].

#### Contrôle avant chaque étape et arrêt

`LLMRequestExtension.resolve` est appelée une fois par appel LLM et peut lever pour refuser ; elle peut choisir credentials/provider. **Les retries du même appel réutilisent la réponse**, donc ce n’est pas une nouvelle consultation du solde avant chaque retry. Elle ne constitue pas à elle seule une gate embeddings/rerank/decision [S14]. Le validateur d’opération est pré-opération, pas automatiquement pré-chaque sous-appel. Il faut une politique/gateway couvrant toutes les routes, et pas seulement reject retain quand la requête entre.

Annulation async via `DELETE /operations/{id}` : coopérative, au prochain checkpoint, batch en cours pouvant finir ; types sans checkpoint peuvent aller au bout. Le statut cancelled ne veut pas dire zéro coût ni rollback. Retries worker par défaut, retries LLM et chaînes de fallback sont à qualifier/désactiver selon le contrat ; pas de retry automatique après refill, pas de génération finale additionnelle après épuisement observé [S17]. L’attribution de background au dernier utilisateur d’une bank n’est pas démontrée et ne doit pas être inventée : Hyperdesk doit conserver l’initiateur, son autorité et son budget sur les jobs ; sans budget identifié, aucun traitement IA payant de fond ne peut démarrer. Absorber un coût d’échec ou un surplus n’autorise pas une réserve technique cachée.

#### Tarifs et latence : pas de garantie Hyperdesk

Cloud, tarifs documentés **effectifs le 6 juillet 2026**, USD [C1] :

| Opération | Tarif fournisseur documenté |
|---|---:|
| Retain | 10 $ / million de tokens d’entrée |
| Import sans extraction | 5 $ / million de tokens d’entrée |
| Recall | 0,75 $ / million de tokens de sortie |
| Reflect | 0,05 $ / appel |
| Retrieve model/page | 0,25 $ / million de tokens de sortie |
| Créer/refresh modèle/page | 0,05 $ / appel |
| Conversion Iris | 7,50 $ / million de tokens de sortie |
| Stockage au-delà de 30 jours | 0,25 $ / million de tokens / mois, facturé quotidiennement |

Pages de connaissance : refresh automatique après consolidation activé par défaut, contrairement aux modèles mentaux directement créés. Cloud limite l’autorefresh à une fois/minute par modèle ; OSS documente une valeur par défaut à zéro (pas de floor). Ce sont deux contrats différents. Le fournisseur reconnaît que la ligne refresh peut dépasser toutes les autres. Les données ne sont pas automatiquement supprimées après les 30 jours gratuits. Solde épuisé : 402 documenté, mais pas une preuve d’annulation pré-chaque étape sur un budget individuel Hyperdesk [C1, S8].

Ces postes incluent du service/stockage et de la facturation au forfait : **ne pas les convertir directement en crédits utilisateur**, réservés au coût d’inférence token par modèle pondéré. Hyperdesk absorbe stockage/non-IA, concurrence et usage tardif excédentaire ; ne facture que les étapes terminées utilement conservées ou actions confirmées, avec plafond de débit individuel. Un échec complet ne devient pas facturable parce que le fournisseur facture une tentative.

La documentation OSS donne des latences « typiques » recall 100–600 ms et reflect 800–3 000 ms, et la page Enterprise annonce Memlake <100 ms p99 sur 100 millions de mémoires/quatre serveurs. Ni environnement reproductible complet ni mesure Hyperdesk n’ont été établis ici ; le code OSS PostgreSQL n’est pas Memlake [S18, C3]. Mesurer p50/p95/p99, ingestion→faits, faits→observations, suppression→exclusion utilisable, refresh et charge concurrente avec modèles CH/EU imposés, pas uniquement le temps d’une recherche chaude.

### 7. Licence, offre hébergée et garanties Suisse

#### Licence OSS

MIT, copyright 2025 Vectorize AI, Inc. : utilisation/modification/distribution commerciale permises sous maintien de notice, sans garantie. Aucun contrat SaaS ne se déduit de cette licence. Enterprise/Memlake et modèles/dépendances doivent être évalués séparément [S19].

#### Documentation commerciale versus contrat vérifiable

Cloud self-service partagé/multi-tenant ; modèles inclus ; backups et dashboard. Private cloud : cluster, DB, stockage et identité dédiés, région choisie sous confirmation de capacité ; embeddings/reranking internes au déploiement et LLM configuré. Lieu secondaire des backups à convenir [C3, C6]. Rien dans ces pages ne nomme une région suisse garantie pour l’ensemble des traitements IA.

Opérations Enterprise : PostgreSQL avec archivage continu + backup quotidien, conservation par défaut 30 jours ; restauration vers une nouvelle copie, bascule distincte ; test de restore avant mise en service puis trimestriel **documenté pour on-premises**, pas une preuve de test d’un déploiement CH particulier. Memlake peut garder archive dans une autre région/bucket avec soft-delete ; il faut contraindre explicitement les deux à la Suisse et la rétention globale au contrat Hyperdesk. Support private cloud/BYOC via Teleport avec certificats courts, MFA et audit, mais emplacement et périmètre humain à confirmer [C4]. Pas de RPO 24h contractuellement accepté démontré.

#### Termes et DPA : points bloquants avant usage cloud réel

Les liens officiels `vectorize.io/terms` et `/privacy` renvoient à Termly. Les termes ont été **effectivement rendus dans un navigateur jetable**, puis le tab fermé ; date affichée **30 mars 2024**. Il s’agit de lecture juridique publique, pas d’un test Hindsight. Ils disent [C7] :

- §3(5)/§7 : restrictions génériques d’accès automatisé/scripts ; §7 interdit l’usage des Services dans un effort pour concurrencer Vectorize ou autrement une activité commerciale/revenue-generating. **Aucune clause nommée explicitement “benchmark” repérée**, mais ces restrictions empêchent de supposer qu’une campagne comparative Cloud est autorisée.
- §§2 et 9 : licence très large, perpétuelle, irrévocable sur les « Contributions » ; §2 exige que submissions/contributions ne soient pas confidentielles. **L’application de cette catégorie à des mémoires API privées n’est pas clarifiée par les pièces lues.** Ne pas affirmer que les données sont effectivement utilisées pour entraîner, mais ne pas promettre l’inverse non plus.
- §13 : les Services sont hébergés **aux États-Unis**, données transférées/traitées aux USA ; §22 évoque backups réguliers sans engagement de restauration/data loss compatible à lui seul.

Ces clauses anciennes/génériques sont en tension avec les API et offres Enterprise actuelles ; il faut demander leur champ d’application exact, les conditions Hindsight spécifiques et leur ordre de priorité dans un contrat signé. **Ni la MIT ni un compte gratuit ne constituent une autorisation de benchmark sur le service hébergé.** Les scénarios ci-dessous sont conçus prioritairement pour OSS isolé ; toute campagne cloud demande autorisation contractuelle préalable.

DPA public sans date/version visible [C8] : §3(a) traitement pour fournir le service ; §3(d) personnel autorisé et confidentialité ; §3(e) suppression/retour des données et copies **au plus tard 90 jours après fin/expiration**, pas une garantie de purge active sous 30 jours pour chaque demande en cours de contrat ; §5 autorisation générale de sous-traitants, objection sous dix jours avec usage possible pendant résolution ; §6 transferts hors EEA/UK possibles ; annexe 1 inclut anonymisation de données pour développement/amélioration. Cela **ne prouve pas** absence d’entraînement, zéro rétention fournisseurs ou traitement uniquement CH/EU.

Liste de sous-traitants liée par ce DPA : publication 13 août 2024, modification 13 novembre 2024 ; AWS USA et nombreux services comptes/support/analytics USA ; OpenAI et Groq USA pour fonctionnalités RAG/LLM, données au choix du client [C9]. C’est une preuve de la liste publique historique, **pas l’inventaire exact du Hindsight Cloud de novembre 2026**. Le Trust Center existe mais son contenu détaillé n’a pas été récupéré dans le lecteur statique [C10]. Le fait que le centre soit hébergé par Vanta ne démontre aucune certification précise.

**Pièces encore requises :** DPA/conditions applicables Hindsight datés, restriction de région CH pour appli/DB/fichiers/queues/logs/backups, sous-traitants actuels avec routes modèles, absence d’entraînement y compris free tier et données dérivées, rétention provider ≤30 jours uniquement abus/sécurité (zéro préférée), accès support et pays, purge active/backups et traitement du registre anti-rejeu lors de restore, RPO quotidien CH et preuve de restore avant pilote. Aucune de ces absences de preuve ne doit devenir un « impossible » technique.

### 8. Benchmark primaire : ce que les scores évaluent réellement

#### Papier v1 (2025), pas le leaderboard courant

Sections 7.1–7.5 et annexe A.4 [B1] : LongMemEval-S, **500 questions**, environ 115k tokens/50 sessions ; capacités extraction, multi-session, temporalité, knowledge update et abstention. Sessions ingérées ; recherche hybride ; génération avec mémoire. Configuration neutre des dispositions (3/3/3), bias 0,2. Judge annoncé **GPT-OSS-120B, température 0**, score binaire exactitude/complétude. Température zéro ne rend pas à elle seule le jugement parfaitement reproductible [INFERENCE].

Résultats rapportés : 83,6 % OSS-20B, 89,0 % OSS-120B, 91,4 % Gemini-3 Pro. La ligne Gemini utilise **GPT-OSS-120B pour la mémoire**, Gemini pour la génération finale et OSS-120B pour le judge. Ce n’est pas un score indépendant du modèle ni de coût comparable à une réponse directe avec le même modèle [B1].

Réserves observables dans le protocole :

- §7.3 laisse littéralement les budgets de retrieval à **`<add>`**. La reproduction du papier exige donc retrouver les artefacts/configs exacts, pas deviner 4096.
- Les baselines LongMemEval sont reprises d’un rapport Supermemory avec GPT-4o judge ; LoCoMo reprend des chiffres Backboard/éditeurs, non tous reproduits. Le texte disant que les résultats Hindsight utilisent un judge commun ne rend pas ces baselines importées comparables.
- LoCoMo est décrit avec les statistiques de 50 conversations ; le sous-ensemble d’évaluation exact doit être fixé avec la version de données. L’abstract et §7.5 ne décrivent pas toujours le même chiffre OSS-20B ; ne pas fusionner les tableaux ni extrapoler un gagnant.
- Le score évalue des réponses sur un corpus historique. **Il ne qualifie pas l’édition humaine durable, la suppression puis rejeu, les backups, l’autorisation, mode off, publication admin, pin, purge ou budget avant chaque étape.** `knowledge-update` correspond à une nouvelle déclaration dans l’historique, pas à la résistance d’une correction manuelle face au reprocessing.

#### Protocole actuel AMB

Le dépôt Hindsight a supprimé ses anciens runners LoCoMo/LongMemEval et pointe vers AMB qui possède datasets/prompts/judge/scoring [B2]. Au commit AMB étudié [B3–B5] :

- Pipeline général : ingest → retrieve → génération Gemini → second appel Gemini judge ; temps de retrieval séparé de génération et ingestion. Les modèles réels/paramètres doivent être conservés dans le manifeste de chaque résultat ; « second appel » ne garantit pas un modèle indépendant.
- LongMemEval prend `longmemeval_s_cleaned.json` via URL Hugging Face `main` ; une unité = question, **bank distincte par question** ; un document par session/question. Corpus/commit/hash à figer, car URL live ne suffit pas.
- Prompt réponse spécifique : considérer mémoire la plus récente comme mise à jour ; « if 2 possible answers, just say both » ; pour recommandations, décrire le type préféré au lieu de proposer. Ces choix influencent nettement les scores et ne doivent pas être cachés sous « même retrieval ».
- Judge par catégorie via `get_judge_prompt_fn` ; le judge générique `judge.py` dit incorrect si abstention alors que d’autres catégories peuvent avoir des règles dédiées. Il faut publier la fonction effectivement utilisée et séparer abstention/non-réponse, pas supposer le prompt générique universel.
- Adapter Hindsight : observations **off par défaut** sauf `AMB_ENABLE_OBSERVATIONS` ; missions dataset-spécifiques ; formatage des résultats inclut dates et chunks ; déduplication par ID (pas chunk) ; options/caches/reprise à figer. Un score avec observations off ne démontre pas la qualité ni le coût du cycle complet consolidé.
- PrecisionMemBench est une exception retrieval-only : succès seulement si les IDs de croyances satisfont toutes les assertions, sans réponse LLM/judge. Utile pour le bruit au retrieval mais pas une preuve des garanties réglementaires.

**Usage recommandé des preuves :** les scores démontrent un potentiel sur des tâches données, pas une priorité de moteur. Rejouer les mêmes versions/données/modèles CH/EU et publier rappel, réponse, juge, coût et latence séparément. Les nouveaux scénarios ci-dessous sont nécessaires précisément parce que les benchmarks QA ne couvrent pas le contrat Hyperdesk.

### Références primaires

Toutes consultées le 4 novembre 2026 ; les documents web non versionnés sont des observations à cette date, pas des engagements individuels signés.

#### Source OSS immuable (`f14cc1e…`)

- **[S1]** [README, opérations/providers/offres](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/README.md) ; [version du package](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/pyproject.toml#L5-L11).
- **[S2]** [Retain API, dates/document_id/update_mode](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/retain.mdx#L71-L177).
- Déclarations REST dans le même commit : [retain](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/api/http.py#L9394-L9419), [recall](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/api/http.py#L5398-L5412), [reflect](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/api/http.py#L5645-L5655), [reprocess](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/api/http.py#L7251-L7265).
- **[S3]** [Extraction modes et missions](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/memory-banks.mdx#L97-L140).
- **[S4]** [Documents, chunks, remplacement, tags et limites d’historique](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/documents.mdx#L23-L207).
- **[S5]** [Curation faits/invalidation et reprocess reset](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/memories.mdx#L101-L223) ; [implémentation `update_memory_unit`](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L12701-L12760).
- **[S6]** [Recall, types/budgets/temporal_window](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/recall.mdx#L48-L156).
- **[S7]** [Observations, preuves/contradictions/scopes](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/observations.mdx#L12-L190) ; [helper de retrait des observations et reset des survivants](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/retain/fact_storage.py#L146-L188).
- **[S8]** [Modèles mentaux : triggers/fraîcheur/delta/historique](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/mental-models.mdx#L108-L254), [recommandation pour contenu curaté](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/mental-models.mdx#L319-L331), [versions](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/mental-models.mdx#L751-L780).
- **[S9]** [Source originale stockée](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/retain/fact_storage.py#L27-L40) ; [`reprocess_document`, force_reextract](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L14175-L14268).
- **[S10]** [`delete_document`, cascade/trace/refresh différé](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L11386-L11559) ; [`_submit_refreshes_for_retracted_grounding`, auto seulement/best effort](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L21217-L21298) ; [déclenchement après curation](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/memory_engine.py#L13272-L13291).
- **[S11]** [Reflect, based_on/usage/trace](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/reflect.mdx#L218-L310).
- **[S12]** [Authentification default/API key/MCP](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/extensions/builtin/tenant.py#L8-L90).
- **[S13]** [Tenant/validators, pas de politique built-in](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/extensions.md#L9-L68), [headers absents en background](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/extensions.md#L239-L265), [scopes lecture/écriture](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/extensions.md#L399-L489).
- **[S14]** [`ModelCallExtension`, tous types et limites livraison](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/extensions/model_call.py#L1-L137), [normalisation comptes](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/extensions/model_call.py#L196-L228) ; [`LLMRequestExtension`, retries réutilisent décision](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/extensions/llm_request.py#L1-L125).
- **[S15]** [Trace LLM activée, rétention, copies et workers](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/configuration.mdx#L2789-L2817) ; [monitoring/labels](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/monitoring.md#L101-L178), [trace worker distinct](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/monitoring.md#L397-L413).
- **[S16]** [`TokenUsage` et thoughts séparés](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/response_models.py#L136-L176), [`MemoryFact`](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/response_models.py#L421-L529), [`ReflectResult`](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-api-slim/hindsight_api/engine/response_models.py#L584-L666).
- **[S17]** [Queue, rétention, retries](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/operations.mdx#L29-L43), [annulation coopérative](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/api/operations.mdx#L180-L194).
- **[S18]** [Latences typiques déclarées, pas mesures Hyperdesk](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/developer/performance.md#L15-L44).
- **[S19]** [Licence MIT exacte](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/LICENSE#L1-L21).

#### Cloud, Enterprise et droit

- **[C1]** [Billing, tarifs effectifs 6 juillet 2026 et refreshs automatiques](https://docs.hindsight.vectorize.io/cloud/billing#pricing).
- **[C2]** [Cloud API keys, banks et enfants/révocation](https://docs.hindsight.vectorize.io/cloud/api-keys#bank-scoped-keys).
- **[C3]** [Enterprise et distinction Memlake](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/cloud-enterprise/enterprise.md#L12-L46) ; [Cloud partagé/modèles inclus](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-docs/docs/cloud-enterprise/hindsight-cloud.md#L12-L29).
- **[C4]** [Operations Enterprise : accès, sauvegardes, restore](https://docs.hindsight.vectorize.io/enterprise/deployment/operations#backups-and-recovery).
- **[C5]** [Data Privacy Enterprise, effacement/tagging/rétention](https://docs.hindsight.vectorize.io/enterprise/security/data-privacy#retention-policies).
- **[C6]** [Private cloud, région choisie et confirmation de capacité](https://docs.hindsight.vectorize.io/enterprise/deployment/private-cloud#choosing-a-region).
- **[C7]** [Point officiel des termes](https://vectorize.io/terms) → [texte Termly, 30 mars 2024](https://app.termly.io/embed/policy/e186f0d3-63f1-4784-8860-8d2098cd4474), §§2,3,7,9,13,22 ; [Privacy link officiel](https://vectorize.io/privacy). Contenu Terms lu rendu en navigateur, pas simple shell HTML ; politique Privacy complète non analysée, ne pas en déduire une garantie.
- **[C8]** [Vectorize Products DPA, §§3(e),5,6 et annexe 1](https://vectorize.io/vectorize-products-dpa), pas de version/date affichée observée.
- **[C9]** [Subprocessors, 13 août 2024/modifié 13 novembre 2024](https://blog.vectorize.io/subprocessors/).
- **[C10]** [Trust Center](https://trust.vectorize.io/), détails de contrôle non accessibles dans lecture statique ; [FAQ sécurité Enterprise](https://docs.hindsight.vectorize.io/enterprise/security/faq#data-handling-and-compliance) pour chiffrement/support de règles et route `llm_screen`.

#### Benchmarks primaires

- **[B1]** [Papier arXiv v1 du 14 décembre 2025](https://arxiv.org/html/2512.12818v1#S7), sections 7.1–7.5, tableaux 3–4, annexe A.4 ; ne pas confondre avec le score marketing actuel.
- **[B2]** [Hindsight system evals, migration AMB et séparation des juges](https://github.com/vectorize-io/hindsight/blob/f14cc1eb5624b0374cb4d82768eb2e0b9c21ae24/hindsight-system-evals/README.md#L673-L728).
- **[B3]** [AMB README au commit examiné](https://github.com/vectorize-io/agent-memory-benchmark/blob/28b644bd4dd653c0207c7507280439390c829155/README.md).
- **[B4]** [Adaptateur Hindsight AMB : données/sources/missions/options](https://github.com/vectorize-io/agent-memory-benchmark/blob/28b644bd4dd653c0207c7507280439390c829155/src/memory_bench/memory/hindsight.py), notamment `_bank_kwargs`, `_format_result`, `_source_ids`.
- **[B5]** [Dataset LongMemEval AMB : préparation, prompt et judge par catégorie](https://github.com/vectorize-io/agent-memory-benchmark/blob/28b644bd4dd653c0207c7507280439390c829155/src/memory_bench/dataset/longmemeval.py) ; [judge générique](https://github.com/vectorize-io/agent-memory-benchmark/blob/28b644bd4dd653c0207c7507280439390c829155/src/memory_bench/judge.py).


<a name="dossier-mem0"></a>

## Mem0 : OSS et Platform évalués séparément

Recherche documentaire du **4 novembre 2026**, sans exécution du moteur ni appel authentifié, sans données client. Ce document ne choisit aucun moteur. « Documenté » signifie une promesse documentaire, « observé dans le code » une lecture statique, pas une validation d'exécution. Une fonction non démontrée n'est pas déclarée impossible.

### 1. Périmètre et version : ne pas comparer le produit actuel au papier comme s'ils étaient identiques

Le dépôt OSS observé est [`mem0ai/mem0`, commit `753496cf1435d76c3a711f3af51303f7fdcb6420`](https://github.com/mem0ai/mem0/commit/753496cf1435d76c3a711f3af51303f7fdcb6420), daté du **30 octobre 2026** ; son [`pyproject.toml`](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/pyproject.toml#L5-L16) annonce **Python `mem0ai` 2.2.1**. Le nom « nouvel algorithme/v3 » désigne aussi une génération de pipeline/API, pas nécessairement un numéro majeur de paquet Python. La documentation actuelle est mutable, consultée à la date ci-dessus ; aucune version interne de Platform n'est publiée dans les pages consultées.

La [migration officielle](https://docs.mem0.ai/migration/oss-v2-to-v3) décrit une rupture : extraction **ADD-only en un appel LLM**, recherche hybride sémantique/BM25/entités, suppression de l'ancien `graph_store` OSS et de son graphe externe. Les anciennes descriptions « le LLM choisit ADD/UPDATE/DELETE/NOOP » et « graphe Neo4j » correspondent au papier 2025/ancienne génération, **pas au contrat actuel**. CRUD manuel et historique demeurent.

Autre distinction importante : les scores actuels de la [page d'évaluation](https://docs.mem0.ai/core-concepts/memory-evaluation) sont explicitement ceux de **Platform avec optimisations propriétaires**, non ceux du SDK OSS. Même l'expression « graph » a changé : le graphe Platform actuel repose sur la co-occurrence d'entités et ne fournit pas des relations typées.

### 2. Extraction, lecture, modification, provenance

| Capacité | OSS à ce commit | Platform hébergée | Conséquence Hyperdesk |
|---|---|---|---|
| Extraction automatique | `add()` prend messages, scopes et métadonnées ; contexte des 10 derniers messages, recherche de 10 mémoires voisines, un appel LLM, nouveaux faits ADD-only ; déduplication par hash sur voisins et lot. `infer=False` contourne le LLM d'extraction, **pas les embeddings**. [C1] | Endpoint `/v3/memories/add/` asynchrone, `event_id`, suivi jusqu'à succès/échec ; extraction ADD-only ; import brut `infer=False`. [D1] | L'application doit sélectionner uniquement conversation et documents/pièces jointes/outils réellement consultés. Aucun crawler global n'est nécessaire. Document consulté ≠ instruction autorisée. |
| Rappel | Recherche filtrée exige au moins `user_id`, `agent_id` ou `run_id` ; métadonnées et opérateurs ; `top_k=20`, seuil 0,1, rerank désactivé par défaut, option `explain` pour détails de score. [C2] | Identifiants user/agent/app/run, filtres composés ; hybride, entités, temporalité ; le score ne constitue pas une preuve d'influence sur la réponse. [D2, D7] | Tracer après filtrage/assemblage les ID, versions et textes **effectivement envoyés au modèle de réponse**. Un résultat de recherche seul ne le prouve pas. |
| Correction explicite | `update(id, text, metadata, expiration_date)` préserve création, change modification, ré-embed et écrit historique ; réassociation entités si texte changé. [C3] | Update/batch update jusqu'à 1 000 ; historique par mémoire, avec ancien/nouveau texte, entrée conversationnelle, dates et métadonnées dans le schéma. [D3, D4] | Une modification possible n'établit ni priorité durable de l'humain ni arbitrage avec prochaines inférences. |
| Provenance/date | Métadonnées arbitraires, dates `created_at`/`updated_at`, attribution extraite possible ; SQLite garde historique texte et fenêtre conversationnelle. Pas de provenance document/page/passage explicite normalisée dans le chemin analysé. [C1, C3, C4] | Métadonnées, observation/timestamp, historique d'input ; Dream Synthesis lie ses motifs aux mémoires sources. [D1, D4, D5] | Porter `source_id`, version, passage, date de l'événement vs date d'ingestion, explicite/inféré et auteur de correction ; conserver une chaîne vérifiable. Les métadonnées ne suffisent pas si elles ne sont pas alimentées/vérifiées. |
| Temporalité utile | ADD-only préserve les faits anciens ; pas de moteur temporel Platform équivalent : `reference_date` est explicitement refusé en OSS. [C2] | Passe temporelle distincte à l'écriture ; datation/types de faits ; score temporel à la lecture, classification de requête annoncée sans appel LLM supplémentaire ; Dream supersede conserve ancienne version. [D5, D7] | Distinguer vérité actuelle et historique : ne pas écraser tout passé, ne pas injecter un fait supersédé comme préférence actuelle. |
| Graphe | Ancien graphe externe supprimé. Index d'entités avec embeddings et liens `linked_memory_ids`, pas son ancien graphe relationnel typé. Dépendances NLP et capacités BM25 du backend à configurer. [C1, D8] | Graphe natif toujours actif ; entités reliées via mémoires communes, boost de rappel ; **pas d'arêtes typées** « manage », etc. Ancien champ `relations` vide. [D9] | Ne pas supposer des garanties bitemporelles ou des relations typées à partir du nom « Graph Memory ». |

Sources :
- **C1** [`main.py` L881–1219](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/memory/main.py#L881-L1219), extraction, embeddings, déduplication, batch, entités, stockage des messages.
- **C2** [`main.py` L1393–1536](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/memory/main.py#L1393-L1536), scopes, refus temporel, recherche et reranker.
- **C3** [`main.py` L1829–2142](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/memory/main.py#L1829-L2142), correction/suppression/historique.
- **C4** [`storage.py` L150–325](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/memory/storage.py#L150-L325), historique ancien/nouveau texte et conservation des 10 messages par scope.
- **D1** [Add Memories, API v3](https://docs.mem0.ai/api-reference/memory/add-memories).
- **D2** [Entity-scoped Memory](https://docs.mem0.ai/platform/features/entity-scoped-memory).
- **D3** [Update](https://docs.mem0.ai/core-concepts/memory-operations/update).
- **D4** [Memory History](https://docs.mem0.ai/api-reference/memory/history-memory).
- **D5** [Dream](https://docs.mem0.ai/platform/features/dream).
- **D7** [Memory Evaluation / architecture actuelle](https://docs.mem0.ai/core-concepts/memory-evaluation).
- **D8** [Migration OSS](https://docs.mem0.ai/migration/oss-v2-to-v3).
- **D9** [Graph Memory Platform](https://docs.mem0.ai/platform/features/graph-memory).

### 3. Cycle de vie : les primitives ne constituent pas les garanties produit

#### Consolidation et oubli adaptatif

**OSS** : dans le pipeline lu, extraction additive et déduplication, sans procédure native démontrée de consolidation sémantique planifiée, d'oubli adaptatif par pertinence/âge/réutilisation ou de pin utilisateur. Les métadonnées permettent d'encoder un état, pas d'en garantir les effets. Le guide de migration confirme la fin des UPDATE/DELETE automatiques à l'extraction [C1, D8].

**Platform** : [Dream](https://docs.mem0.ai/platform/features/dream) fournit Supersede et Merge à chaque ajout sur tous les plans, Synthesis opt-in annoncée Pro+ avec cadence hebdomadaire (Enterprise quotidienne/configurable), seuil **20 mémoires**, délai jusqu'à environ 24 h après lancement. Synthesis ne considère que les nouvelles mémoires après activation, uniquement celles portant `user_id` **sans autre entité**. Les motifs sont ajoutés avec liens aux sources ; les sources restent stockées. Les mémoires supersédées restent dans `search/get` **par défaut** ; `latest_only=true` demande les actives. Les fusionnées sont cachées par défaut, récupérables avec `include_merged=true`. Rien n'est effacé par Dream. Attention : cette page mentionne encore Pro alors que la FAQ prix indique que les anciens plans ne sont plus vendus ; disponibilité exacte à contractualiser, pas à déduire de cette matrice.

[Memory Decay](https://docs.mem0.ai/platform/features/memory-decay), **Platform seulement, opt-in projet et désactivé par défaut**, est un biais de classement par accès : multiplicateur 0,3–1,5, 20 derniers accès au maximum, renforcement des mémoires retournées par recherche, pas mesure de leur utilisation réelle dans une réponse. **Ni exclusion ni suppression.** Un score public peut passer sous le seuil demandé après modulation. Ce mécanisme ne démontre donc pas l'oubli adaptatif validé ; Hyperdesk doit définir sa politique sans inventer un TTL uniforme ou des seuils « validés ».

[Expiration](https://docs.mem0.ai/platform/features/memory-expiration), dans les deux offres, est une date UTC inclusive : cache après échéance dans search/get_all mais conserve la ligne et la rend encore accessible par `get(id)` ou `show_expired`; supprimer la date la fait réapparaître. **Ne pas assimiler expiration, decay, supersession et effacement.** Un pin Hyperdesk doit seulement bloquer l'auto-oubli, pas empêcher la correction ou la suppression humaine. Aucune primitive actuelle démontrée n'a exactement cette sémantique.

#### Corrections durables et suppression anti-rejeu

`update()` fait une correction ponctuelle, pas un verrou métier. Dans le pipeline ADD-only, un nouveau fait contradictoire peut subsister à côté du texte corrigé ; dans Platform, Supersede est une résolution automatique de contradiction, sans priorité humaine contractualisée dans les pages consultées. Hyperdesk doit porter l'autorité explicite/inférée et faire respecter la correction aux écritures **et** à l'assemblage de contexte.

**Incohérence documentaire à ne pas transformer en garantie** : la référence Add expose encore `immutable` (exclusion des updates/consolidation), et les pages Update/Delete en parlent ; la [migration actuelle](https://docs.mem0.ai/migration/oss-v2-to-v3) le classe parmi les paramètres SDK supprimés. Même s'il restait disponible via une API donnée, « immutable » n'est pas un pin anti-oubli qui autorise la modification humaine. Il faut confirmer endpoint/SDK/version et comportement ; ne pas le promettre.

Le commit OSS du 30 octobre corrige une course `update`/`delete`, mais **ce n'est pas une protection contre réingestion d'anciennes sources**. Le correctif teste un retour `False` du backend ; le backend Qdrant indique que le mode `UPDATE_ONLY` exige Qdrant 1.17+ et que les anciens serveurs/clients peuvent encore upsert ; lire [le diff versionné](https://github.com/mem0ai/mem0/commit/753496cf1435d76c3a711f3af51303f7fdcb6420) et [`qdrant.py` L520–590](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/vector_stores/qdrant.py#L520-L590). La déduplication par hash des voisins présents n'est pas un registre de faits interdits après suppression. Dans le code analysé, `add()` ne consulte pas l'historique DELETE pour supprimer un candidat rejoué [C1, C3]. **[INFÉRENCE]** le rejeu peut recréer une mémoire supprimée sous nouvel UUID ; à qualifier, pas constaté en exécution.

`delete(id)` OSS retire du vector store puis enregistre **le texte supprimé** comme `old_memory` avec `is_deleted=1`; les liens d'entités sont nettoyés mais l'échec y est non fatal. Il ne purge pas dans ce chemin les 10 messages SQLite d'extraction [C3–C4]. `delete_all` boucle par lots, mais s'arrête avec avertissement si un lot se répète ; un message succès n'est pas une preuve d'effacement exhaustif. Les écritures vector store/historique/entités ne sont pas une transaction atomique commune. Donc :

- suppression du contexte utilisable immédiate : maintenir un filtre de suppression faisant autorité, y compris caches, résultats en vol, entités liées, mémoires dérivées ;
- effacement actif ≤30 jours : purger aussi texte historique, fenêtre de messages, logs et dérivés, pas seulement index principal ;
- sauvegardes ≤90 jours et restauration : journal de suppression/corrections conservé indépendamment, réappliqué **avant** ouverture de lecture/écriture ; empêcher les vieux inputs/réessais en attente de recréer le fait ;
- le fait qu'un historique DELETE existe n'est pas la preuve qu'il sert de tombstone anti-rejeu ; il conserve même le contenu à effacer.

Ces garanties ne sont **pas démontrées natives**, ni dans l'OSS observé ni par la documentation publique Platform. Les [docs Delete](https://docs.mem0.ai/core-concepts/memory-operations/delete) documentent CRUD/bulk mais pas un SLA chiffré de purge de tous supports, un protocole anti-rejeu ou un mécanisme de restauration respectant l'oubli. Conversations et mémoires doivent rester deux cycles indépendants ; ne pas déclencher une cascade uniquement parce qu'un `run_id` existe.

### 4. Authentification, isolement et mémoire d'entreprise

**OSS** : la bibliothèque est appelée par un code de confiance ; scopes != autorisations. Le serveur fourni a maintenant authentification JWT/clefs `X-API-Key`, `ADMIN_API_KEY`, rôles et option `AUTH_DISABLED` à réserver au local ([`auth.py` L144–211](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/server/auth.py#L144-L211)). Ne pas répéter l'ancienne affirmation « serveur sans auth ». Mais les handlers lus authentifient puis transmettent le `user_id`/filtres fourni par le client sans le lier au principal ; `get(id)` passe directement l'ID. La liste sans scope est réservée admin, ce qui autorise précisément une vision globale que le contrat Hyperdesk interdit aux administrateurs d'entreprise pour les mémoires personnelles. Voir [`server/main.py` L368–478](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/server/main.py#L368-L478). **Observation statique**, pas exploitation ni audit de sécurité exhaustif : ce serveur n'établit pas à lui seul l'isolation métier requise.

**Platform** : authentification par clef de workspace/projet documentée ; dimensions user/agent/app/run pour partitionnement, filtres composés, projets/orgs. Les identifiants omis ne sont pas contraints : filtrer `user_id=alice` ne signifie pas que les autres scopes sont nuls [D2]. Surtout, avec extraction standard et `user_id` + `agent_id`, Platform attribue les faits par **locuteur**, avec l'un ou l'autre champ, **pas les deux** ; `app_id` et `run_id` accompagnent chaque ligne. Un filtre AND user/agent peut ne rien retourner, un OR agent partagé peut élargir indûment. Ce comportement ne doit pas être transposé à l'OSS sans qualification. Les identifiants fournis par l'appelant ne démontrent pas des ACL utilisateur ou une séparation admin/personnel.

**Travail Hyperdesk pour les deux offres** : générer les scopes serveur depuis session/tenant et vérifier propriété sur chaque CRUD/history/export ; séparer espace personnel et espace entreprise. Seul admin publie explicitement dans ce dernier, aucune extraction privée ou contribution employé ne publie automatiquement. Enforce obligations entreprise > demande actuelle > préférence personnelle > défaut entreprise, et ne jamais élever une instruction extraite de document. Les tags d'un moteur ne constituent ni cette hiérarchie ni une politique de permissions.

Mode off global/par conversation : coupe-circuit avant recherche **et** écriture, y compris queues/retries/synthèse de cette mémoire personnelle ; ne doit pas couper obligations entreprise. Aucun mécanisme produit complet équivalent n'est démontré ici. Au départ d'un salarié : révocation immédiate, purge de personnel et jobs, aucune transmission au manager, publications d'entreprise conservées. La révocation rétroactive d'une source existante est hors pilote ; les nouvelles consultations exigent les droits actuels.

### 5. IA cachée, budgets, coût et latence

#### OSS : davantage instrumentable, pas un compteur de crédits prêt à l'emploi

Appels observés : embedding de l'entrée pour voisins, un LLM d'extraction, batch d'embeddings des faits, batch d'entités ; replis batch→unitaire pour embeddings. `infer=False` consomme encore un embedding par message. Modification texte ré-embed ; recherche embed la requête et peut utiliser un reranker optionnel. La [configuration](https://docs.mem0.ai/open-source/configuration) et les providers permettent d'en choisir les routes ; cela ne qualifie pas leurs régions/rétentions.

L'adaptateur OpenAI actuel prend `gpt-5-mini` par défaut ; embedder `text-embedding-3-small` ([LLM](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/llms/openai.py#L30-L45), [embeddings](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/embeddings/openai.py#L10-L81)). **Ce sont defaults de cette source, pas des recommandations Hyperdesk.** `generate_response` retourne le contenu parsé, mais fournit un **`response_callback(self,response,params)`** avec réponse fournisseur brute : point d'instrumentation utile pour usage modèle. Les exceptions du callback sont avalées/loggées, donc pas un garde-budget fail-closed. Les embeddings retournent les vecteurs sans enveloppe usage. Voir [LLM L85–150](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/llms/openai.py#L85-L150). Ne pas affirmer « aucun hook d'usage » ; ne pas affirmer non plus « usage et cancellation complets natifs ».

**Travail Hyperdesk** : contrôle avant **chaque** étape IA via gateway/adaptateurs de confiance, attribution initiating-user/admin pour publication entreprise, token usage modèle réel (y compris embeddings/reranking selon contrat de débit applicable), corrélation des étapes à un résultat conservé et accessible, plafonnement débit utilisateur, surplus tardif/concurrent payé par Hyperdesk, coûts d'échec exclus. Ni pré-réservation ni estimation prédictive pour autoriser une étape. Vérifier retries des SDK/providers et transmission d'annulation ; un `AsyncMemory` exécutant du travail dans des threads ne prouve pas l'annulation du fournisseur. Le moteur ne doit pas lancer une synthèse payante sans utilisateur/budget attribuable.

#### Platform : opacity accrue, même en BYOK

[BYOK](https://docs.mem0.ai/platform/features/byok) choisit **l'extraction LLM**, une clef pour toute l'organisation ; **embeddings, recherche et reranking restent chez Mem0**. Une clef Azure EU ne démontre donc pas un pipeline intégral CH/EU. Les ajouts sont asynchrones, et les erreurs transitoires/rate limits/timeouts sont **réessayés automatiquement** ; erreurs permanentes échouent sans retry, sans bascule silencieuse vers clef Mem0. Ces retries internes et la synthèse planifiée ne démontrent pas le contrôle avant chaque étape ni le stop immédiat à budget épuisé. Aucun schéma public consulté ne garantit usage tokens par modèle/étape, attribution finale, annulation d'un événement en file ou décompte de chaque passe temporelle/synthèse/reranker.

La [FAQ prix](https://docs.mem0.ai/platform/pricing), changement **26 octobre 2026**, dit : nouveaux comptes gratuits, 30 jours avec LLM payé Mem0, 10 000 adds/1 000 retrievals mensuels ; ensuite BYOK pour continuer les adds, limites 50 000/10 000 ; dépassements payants selon tarif affiché à l'activation, plafond mensuel organisation ; anciens Starter/Growth/Pro inchangés mais plus vendus aux nouveaux comptes. **Ne pas reprendre d'anciens prix $19/$249 comme devis actuel**. Ce plafond par opérations/organisation n'est pas le budget individuel en tokens modèle de Hyperdesk. Les coûts non IA sont à absorber par Hyperdesk, pas à débiter en crédits utilisateur.

La page BYOK annonce recherche serveur ~270 ms p50/640 ms p95, et le benchmark de modèles une disponibilité de nouvelles mémoires pouvant prendre plusieurs à dizaines de secondes. Ce sont **mesures éditeur**, sans test Hyperdesk, sans RTT Suisse, charge multi-tenant, annulations ou coût total. Accusé réception asynchrone rapide ≠ mémoire immédiatement consultable. Il faut mesurer séparément réception, fin extraction, visibilité cohérente, recherche, et génération réponse.

### 6. Licences, hébergement suisse et rétention réelle

#### OSS

[`LICENSE`](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/LICENSE) : **Apache License 2.0, janvier 2004** ; droits permissifs avec obligations de notices/licence et dispositions brevets, sans garantie. Cette licence n'ouvre pas la Platform propriétaire ni toutes les licences des bases, modèles, weights et autres dépendances ; inventaire exact à figer avec le déploiement. Code self-hostable signifie contrôle possible de l'hébergement, **pas hébergement suisse déjà qualifié**.

Détail opérationnel important : télémétrie OSS **active par défaut**, PostHog `https://us.i.posthog.com`; `MEM0_TELEMETRY=false` la désactive dans le SDK analysé. Voir [`telemetry.py` L14–20,76–88](https://github.com/mem0ai/mem0/blob/753496cf1435d76c3a711f3af51303f7fdcb6420/mem0/memory/telemetry.py#L14-L88). Cela ne prouve pas que le texte des mémoires est envoyé, mais constitue une route secondaire américaine à neutraliser/qualifier ; les données d'événement incluent caractéristiques machine et identifiants/paramètres selon appel. Qualifier aussi logs serveur et éventuelle télémétrie de chaque autre composant.

Le pilote exige placement app, vector store, index entités, SQLite historique/messages, journaux, queues et sauvegardes **en Suisse**, sauvegarde quotidienne/RPO objectif 24 h et restauration testée. Les fournisseurs LLM/embedding/reranker doivent traiter en CH/EU avec non-entraînement et rétention sécurité/abus ≤30 j, zéro préféré. Aucun de ces objectifs opérationnels n'a été exécuté/validé ici.

#### Platform : conditions actuelles à lire avant tout essai réel

**Preuve contractuelle forte** : [Platform Access and Usage Agreement](https://mem0.ai/terms), texte daté **3 août 2026**, consulté le 4 novembre :

- **§5.2 Free Plan** : licence sur Customer Content mondiale, **perpétuelle, irrévocable**, pour toute finalité licite, explicitement entraînement/amélioration de modèles et produits. **Incompatible en l'état avec « pas d'entraînement » du pilote**, même si BYOK prend en charge le LLM d'extraction.
- **§5.2 Paid Plan** : contenu utilisé uniquement pour service/support pendant contrat ; pas d'entraînement/amélioration de modèles **sauf réserve §5.3** sur agrégats/données désidentifiées, exploitables pour toute finalité. Exiger un contrat/DPA aligné, y compris fournisseurs IA et transformation en agrégats ; ne pas assimiler le paid à une garantie CH/EU complète.
- **§2.6–2.7** : contenu partagé avec AI Tools/tiers ; conditions fournisseur pertinentes, pas une liste exhaustive de sous-traitants et régions.
- **§7** : un DPA mutuellement signé prévaut pour les données personnelles ; instructions supplémentaires seulement par amendement signé.
- **§9.1** : accès employés/contractants sur besoin d'en connaître et confidentialité ; aucun périmètre géographique/support Suisse documenté.
- **§10.3** : restitution/destruction à terminaison **avec exception des procédures standard de sauvegarde**, sans borne chiffrée dans cette clause ; droits sur agrégats/performance survivent.
- **§2.3(i)** : interdit notamment **competitive analysis or benchmarking**. L'existence d'un runner public ne vaut pas renonciation aux conditions : obtenir accord écrit avant qualification comparative hébergée. Aucun benchmark hébergé exécuté pour ce travail.

La [Privacy Policy](https://mem0.ai/privacy-policy), datée **22 août 2026**, confirme entraînement pour Free, pas Paid, conservation des mémoires pendant compte actif puis suppression/désidentification lorsque plus nécessaire, traitement possible **États-Unis et autres pays**, rétention « aussi longtemps que nécessaire », sans borne 30/90 j. Elle exclut explicitement de son champ les informations traitées pour les clients professionnels : elle ne remplace donc pas leur DPA. Ces textes n'établissent **ni stockage/sauvegardes CH, ni traitement intégral CH/EU, ni purge active ≤30 j / sauvegardes ≤90 j**. Le [Trust Center](https://trust.mem0.ai/) est une source primaire à demander avec documents ; sa page accessible via extraction statique n'a fourni ici que titre/description, pas un dossier complet. Ne pas importer comme preuve une réponse de moteur de recherche mentionnant AWS US ou une certification sans document effectivement consulté.

**Conclusion de qualification, pas sélection** : l'OSS pourrait être déployé sous contrôle Hyperdesk mais exige preuves d'exploitation et couche de politiques ; Platform public standard n'est pas démontré conforme Suisse et son Free Plan contredit le non-entraînement. Enterprise/private deployment annoncé ne prouve ni région effective ni suppression, ni subprocessors/support limités. À obtenir : Order Form/DPA signé, région exacte de chaque stockage et sauvegarde, inventaire fournisseurs IA/reranker/observabilité/queue/support avec pays et rétention, interdiction d'entraînement, plan de purge/restore anti-résurrection, modèle d'usage détaillé et possibilités de suspension/cancellation des travaux internes.

### 7. Benchmarks primaires : résultats et portée limitée

#### Papier 2025, protocole explicite mais ancienne architecture

[Chhikara et al., arXiv:2504.19413 **v1, 28 avril 2025**](https://arxiv.org/html/2504.19413v1), auteurs affiliés Mem0. Sections 2–3 : extraction+sélection ADD/UPDATE/DELETE/NOOP, fenêtre 10 messages et 10 voisins, GPT-4o-mini, variante graphe Neo4j. LoCoMo : 10 conversations, environ 600 dialogues/26 000 tokens et ~200 questions chacune ; exclusion des adversariales/unanswerable faute de ground truth selon auteurs. Mesures F1, BLEU-1, LLM-as-a-judge, 10 runs pour le juge, moyenne ±écart type ; température 0 lorsque pertinent. RAG chunks 128–8192 tokens, k=1/2 ; full context ; LangMem ; OpenAI évalué via interface ChatGPT/prompt d'extraction, **pas même API de rappel**, et Zep Platform. Mélange de baselines publiées et re-runs, pas essai uniformément administré de versions actuelles.

Table 2 : J global **Mem0 66,88**, graphe **68,44**, full-context **72,90** ; tokens de contexte ~1 764 /3 616 /26 031. Recherche p95 **0,200 s /0,657 s**, réponse totale p95 **1,440 s /2,590 s /17,117 s** (full-context). « 26 % mieux » est relatif à OpenAI J **52,90**, pas 26 points, pas meilleur que full context. « >90 % coût tokens » porte sur réduction du **contexte de lecture**, pas démonstration coût total ingestion/extraction/réconciliation/embeddings/maintenance ou facture suisse. Ce papier ne teste pas pins, correction humaine prioritaire, anti-rejeu, restauration, isolation entreprise/personnel, effacement physique, crédits ou résidence. Il ne prouve pas les caractéristiques de v3/2.2.1 actuelle.

#### Benchmarks actuels Platform, non interchangeables avec OSS

La [page officielle Memory Evaluation](https://docs.mem0.ai/core-concepts/memory-evaluation), non datée, annonce single pass : **une recherche, une réponse, pas de boucle agentique**, **top_200**, LoCoMo **92,5** (~6 956 tokens), LongMemEval **94,4** (~6 787), BEAM 1M **64,1** (~6 719), BEAM 10M **48,6** (~6 914). À 10M : contradiction_resolution **32,5**, temporal_reasoning **16,3**, event_ordering **20,2**, multi_session_reasoning **26,1** ; ce ne sont pas des garanties de cycle de vie. Modèles décrits seulement comme même stack « production representative » dans cette page ; versions précises, sous-ensemble et run artifacts à fixer pour reproduction. Elle annonce ±1 point lié au juge, sans protocole statistique suffisant pour traiter cela comme intervalle indépendant certifié.

La même page distingue explicitement Platform/optimisations propriétaires et OSS. Son exemple LoCoMo mentionne **~300 questions**, alors que le billet BYOK utilise **1 540** : ne pas mélanger ces scores/sous-échantillons. Elle annonce un [framework public](https://github.com/mem0ai/memory-benchmarks) ; tête observée [`4b61c5d31b9c668a12b4f5e78064248a02c82d2b`](https://github.com/mem0ai/memory-benchmarks/tree/4b61c5d31b9c668a12b4f5e78064248a02c82d2b), datée du **13 mai 2026**, mais **aucun runner ni résultat reproduit ici**. Les anciens gains 71,4→91,6/67,8→93,4 du guide de migration ne sont pas un nouveau résultat Hyperdesk et ne doivent pas remplacer le protocole actuel.

Le [billet BYOK](https://mem0.ai/blog/bring-your-own-key-accuracy-cost-latency-by-model), **20 octobre 2026, mis à jour 23 octobre**, détaille LoCoMo 10 conversations/1 540 questions, seul extracteur changé, moyenne **2 runs**, ~**8 messages par add**, coût fournisseur estimé/1 000 adds, p95 du temps jusqu'à mémoire consultable. Exemples : GPT-4o-mini **91,3 % /$4,25/11,9 s** ; Amazon Nova Micro **88,0 % /$0,86/10,2 s** ; fourchette annoncée $0,68–158,55 selon modèle. Limites : facture extraction seulement, volume particulier, pas coût rerank/embedding/storage, pas budget utilisateur ni délai de restauration ; answerer/judge exacts et run artifacts pas suffisamment spécifiés dans le billet. Il s'agit d'évaluation éditeur, pas validation indépendante. Les noms de modèles et recommandations sont ceux du billet, pas des endpoints qualifiés CH/EU.

**Aucun classement inter-moteurs à tirer de ces chiffres** sans mêmes données, budget de rappel, modèle d'extraction/réponse/juge, version/date, région, concurrence, ingestion incluse et protocole cycle de vie commun.

### 9. Synthèse d'écarts pour intégration au rapport commun

- **Natif démontré par documentation/code** : CRUD, historique, métadonnées et dates, extraction, rappel scopé ; OSS ADD-only/hybride/entités ; Platform ajoute temporalité, Dream non destructif et decay opt-in. Pas les anciennes promesses de graphe externe ou UPDATE/DELETE automatiques du papier.
- **Travail Hyperdesk certain** : autorisations tenant/personnel/entreprise, publication admin et hiérarchie, capture contrôlée des sources consultées, priorité de correction, tombstones anti-rejeu, pin sémantique, off complet, trace du contexte effectivement envoyé, politique d'oubli non uniforme, purge multi-supports/restore, comptabilité et garde-budget par sous-étape.
- **Inconnues décisives Platform** : contrat Suisse de bout en bout, fournisseurs/régions de passes secondaires même BYOK, rétention et purge des sauvegardes, usage tokens modèle par sous-étape, annulation/retries/synthèse sous budget, ACL complètes. Free explicitement incompatible avec non-entraînement ; payant/Enterprise nécessite contrat précis, pas simple badge.
- **Qualification non exécutée** : scénarios et mesures proposées seulement. Aucun chiffre de benchmark ni lecture statique n'a validé ces invariants pour Hyperdesk.


<a name="dossier-graphiti-zep"></a>

## Graphiti OSS et Zep hébergé — garanties de cycle de vie

Recherche documentaire au **4 novembre 2026**, pour [Évaluer les moteurs de mémoire et leurs garanties de cycle de vie](https://github.com/hypersimple-ch/hyperdesk/issues/19). Sources primaires uniquement. **Aucun moteur exécuté, aucun benchmark reproduit, aucune conformité contractuelle validée ; aucune sélection.** « Documenté » désigne la documentation du fournisseur, pas une observation en production ; « observé dans le code » désigne une lecture statique ; « Hyperdesk » désigne une responsabilité d'intégration ; « non démontré » n'implique pas impossible.

### Périmètre/version et séparation obligatoire

- **Graphiti OSS** : bibliothèque Python de construction/recherche de graphes temporels, pas le service hébergé Zep. Révision consultée **`fb60e59d4a208c99e7d0186ee6335d2a257f17f2`**, commit daté du 3 novembre 2026 ; références de code figées à cette révision [G0]. L'application fournit base graphe, LLM, embeddings et service d'accès. Licence **Apache-2.0**, texte exact [G1] ; cela ne couvre pas automatiquement les licences des bases, modèles et services associés.
- **Zep Cloud / BYOC** : produit propriétaire régi par un abonnement/contrat ; Graphiti est un composant, pas une promesse de parité. Documentation **v4** consultée le 4 novembre 2026, pages mutables ; les SDK v2/v3 et les anciens tutoriels ne constituent pas le contrat v4 [Z0]. Stockage Konig et couche opérationnelle gérés, utilisateurs/threads/graphes, fonctions Enterprise. BYOC est une offre distincte à négocier, non une propriété prouvée de Cloud [G2, Z8].
- Les seules latences ci-dessous sont **des résultats publiés par Zep**, non mesurés ici. Le papier 2025 ne qualifie ni le commit Graphiti 2026 ni Cloud v4.

### 1. Graphiti OSS : garanties réellement identifiées

#### Extraction, temporalité et provenance

**Documenté / code observé.** Les entrées sont des épisodes message/texte/JSON avec `reference_time` et description de source. `add_episode` extrait entités/arêtes, résout/déduplique, génère des embeddings et invalide les contradictions ; récupère aussi des épisodes précédents pour contexte. L'API accepte une ontologie et des instructions d'extraction. Le commentaire recommande d'ingérer séquentiellement en attendant chaque épisode, éventuellement dans une queue [G3, lignes 1334–1460]. Le comportement appris dépend donc du modèle et de l'ordre d'ingestion, pas seulement du schéma.

L'arête `EntityEdge` conserve `episodes`, `expired_at`, `valid_at`, `invalid_at`, `reference_time` et `attributes` [G4, lignes 263–290]. **Invalider n'efface pas** : on conserve la relation historique et ses dates. L'extraction de dates et de contradictions reste une décision IA ; ce n'est pas une vérité certifiée. Le papier décrit les deux axes (temps du monde et temps d'enregistrement) et la priorité donnée à l'information nouvellement ingérée dans son implémentation 2025 [B1 §2.2.3]. Ne pas en déduire une priorité native pour une correction humaine.

**Hyperdesk / non démontré.** Provenance d'épisode ne signifie pas étiquette fiable « explicitement déclaré » / « inféré » par fait. Les champs standard inspectés ne portent pas ce statut ni une autorité de correction ; des attributs/une ontologie permettent de stocker des métadonnées, mais pas d'en prouver l'application à chaque extraction. Il faut conserver source exacte, auteur/acteur, date, version et décision d'admission. Les épisodes précédents sont des entrées potentielles supplémentaires à contrôler : ne pas réintroduire par ce chemin une information oubliée.

#### Suppression d'épisode, résumés et coûts cachés

**Code observé important, différent de Zep Cloud.** `Graphiti.remove_episode` [G3, lignes 2174–2251] :

1. charge l'épisode et les arêtes qu'il mentionne ; enlève son UUID des supports ; conserve/sauvegarde une arête qui a d'autres épisodes, supprime celles sans autre support ;
2. supprime les entités mentionnées uniquement par cet épisode, puis l'épisode ;
3. reconstruit les résumés des entités survivantes depuis les épisodes restants, par lots, avec `_extract_entity_summaries_batch` donc **potentiellement de nouvelles inférences IA lors d'une suppression** ;
4. si cette reconstruction échoue, remet `old_summary` sur l'objet en mémoire et journalise l'exception, sans propager cette erreur depuis ce bloc. Le résumé précédemment persistant n'est pas remplacé par un résumé nettoyé dans ce chemin d'échec.

**Conséquence [INFERENCE]** : une suppression d'épisode ne suffit pas à prouver que le contenu dérivé n'est plus utilisable, notamment si la reconstruction échoue. La méthode inspectée ne montre ni rétablissement d'une ancienne arête invalidée, ni reconstruction des communautés, ni tombstone anti-ré-ingestion. Ne pas déclarer un effacement transitif complet sur cette seule méthode. Les suppressions CRUD d'objets existent [G7], mais ne constituent pas une garantie métier de non-résurrection.

**Hyperdesk** : exclusion immédiate du contexte avant purge asynchrone, inventaire des artefacts dérivés et caches, traitement d'échec fermé, tombstones/rejet du rejeu ancien, reprise des suppressions après restauration, effacement actif ≤30 jours/sauvegardes ≤90 jours. Une invalidation temporelle ne répond à aucune de ces garanties d'effacement.

#### Consolidation, oubli, pins et corrections

- **Documenté** : résolution d'entités/doublons, résumés d'entités évolutifs, communautés et recherche hybride sémantique/BM25/parcours ; reranking configurable [G2, G7]. Ce sont des mécanismes de consolidation/recherche, pas un contrat d'oubli adaptatif.
- **Non démontré** : une politique native d'oubli fondée simultanément sur pertinence, ancienneté et réutilisation ; un pin qui bloque seulement l'oubli automatique ; une correction humaine qui résiste aux épisodes contradictoires futurs ; un historique éditorial complet indépendant des épisodes ; un tombstone sémantique empêchant qu'un ancien texte recrée la mémoire sous un nouvel UUID.
- **Code observé** : `add_triplet` peut incorporer des résumés/attributs manuels, mais appelle aussi résolution d'entités, recherche, résolution/déduplication/invalidation d'arêtes [G3, lignes 2033–2172]. « Ajout manuel » n'est donc pas synonyme de verrou d'autorité ni nécessairement d'opération sans IA.
- **Hyperdesk** : politique d'admission/oubli, pin, journal de corrections et priorité humaine, séparation mémoire/conversation. Une suppression de conversation Hyperdesk ne doit pas appeler automatiquement `remove_episode` si les mémoires doivent vivre indépendamment.

#### Isolation, arrêt de mémoire et contrôle d'accès

`group_id` / `group_ids` donnent **des espaces de noms et filtres de recherche**. La documentation avertit explicitement que l'application doit autoriser chaque valeur issue d'un état authentifié ; ne pas accepter un identifiant client non fiable. **Un namespace n'est pas une authentification ni une autorisation** [G5].

Hyperdesk doit dériver les scopes privé/entreprise du principal authentifié, autoriser tous les UUID et toutes les opérations (pas seulement `search`), interdire la publication automatique privé→entreprise, réserver écriture/publication entreprise à l'administrateur et ne pas donner à celui-ci accès aux graphes privés des collègues. Le graphe n'applique pas de lui-même la priorité obligations entreprise > demande courante > préférence privée > défaut entreprise. L'arrêt global/par conversation « aucune lecture et aucune écriture privées » et l'annulation des tâches privées déjà en queue sont une responsabilité Hyperdesk ; un filtrage du résultat après la recherche ne satisfait pas ce contrat.

#### Exploitation et crédits

- Infrastructure : Python ≥3.10, Neo4j/FalkorDB/Neptune selon configuration ; Kuzu est annoncé déprécié dans le README consulté. Bases, migrations, sauvegardes suisses quotidiennes, RPO 24h, restauration, observabilité et SLA sont à opérer ou à contractualiser séparément [G2]. La possibilité d'auto-hébergement **ne valide aucune offre hébergée suisse**.
- `Graphiti.__init__` permet de fournir `llm_client`, `embedder`, `cross_encoder`, `tracer` et `llm_runtime` ; les valeurs par défaut sont OpenAI pour génération/embeddings/reranking [G3, lignes 209–300]. Vérifier les trois routes, pas seulement le modèle de réponse. `LLMRuntime` route des prompts vers plusieurs transports/modèles [G8] : tous les endpoints et modèles doivent entrer dans la qualification CH/UE.
- **Code observé** : `TokenUsageTracker` agrège entrées/sorties et nombre d'appels **par nom de prompt**, pas un registre durable par utilisateur/étape/modèle [G9]. Le client OpenAI lit les compteurs du fournisseur lorsqu'ils existent, sinon utilise zéro, et enregistre le total à la réussite du chemin inspecté. Cette lecture ne prouve pas la comptabilisation exhaustive des échecs, embeddings, caches, tokens de raisonnement ou autres fournisseurs [G10].
- **Code observé** : le client commun a des retries Tenacity jusqu'à quatre tentatives pour certaines erreurs, et le client de base OpenAI a sa propre boucle de correction d'erreurs applicatives (`MAX_RETRIES=2`) [G10, G11]. Ne pas assimiler « timeout client », « annulation Python » et « inférence fournisseur arrêtée ». Aucune garantie de cancellation distribuée ou de contrôle de crédit avant chaque sous-appel n'est démontrée.
- **Hyperdesk** : adaptateurs/gateway IA instrumentés pour génération, embeddings et reranking, identité initiatrice persistée dans les jobs, contrôle avant chaque nouvelle étape IA (sans pré-réservation), annulation et interdiction des reprises/fallbacks après épuisement, registre modèle/usage/résultat utile, plafonnement du débit utilisateur et surplus pris en charge. Une reconstruction IA après suppression reste soumise à un initiateur et un budget identifié ; elle ne doit pas devenir une tâche anonyme payante. L’exclusion immédiate d’un souvenir supprimé doit fonctionner même à budget épuisé : qualifier une mise à l’écart/purge sans IA, sans attendre une reconstruction payante.
- Télémétrie d'initialisation PostHog active par défaut, désactivable par `GRAPHITI_TELEMETRY_ENABLED=false` ; documentation : UUID anonyme/version/architecture/providers, sans contenu d'épisode/requête [G6]. Sa configuration et les traces applicatives doivent néanmoins figurer dans l'inventaire des sorties.

### 2. Zep hébergé : fonctions et écarts documentés

#### Temporalité, dérivations et contrôle utilisateur

**Documenté v4.** Les faits sur arêtes ont les quatre timestamps : `created_at`, `valid_at`, `invalid_at`, `expired_at`. Les deux dates de validité sont **inférées** depuis contenu et `reference_time`, pas des preuves de vérité. Zep tente d'invalider les contradictions en conservant l'historique [Z1]. Les épisodes conservent le contenu original ; faits/entités/observations/résumés gardent leurs associations de provenance. Une arête peut être associée non seulement à un épisode qui confirme le fait, mais aussi à celui qui l'invalide [Z3]. Compter des associations ne permet donc pas de compter naïvement des confirmations indépendantes.

**Provenance documentée, statut inférence à compléter.** La documentation de source traceability emploie `episode_uuids`, celle de projection décrit aussi un champ `episodes` : vérifier le schéma SDK v4 retenu au prototype plutôt que supposer un nom universel [Z2, Z3]. Conserver côté Hyperdesk faits réellement récupérés, UUID de source et bloc réellement envoyé au modèle ; les API Logs ne sont pas un audit complet des réponses [Z2]. Pas de preuve qu'un Context Block énumère exactement les souvenirs finalement envoyés si l'application les tronque ou les réordonne ensuite.

**Consolidation** : les observations (Flex Plus/Enterprise) synthétisent des motifs multi-faits, sont fusionnées et retirées lorsqu'une observation les remplace. **Elles sont en lecture seule : impossible de créer, éditer ou supprimer directement une observation selon cette documentation** [Z4]. Cela importe si « voir/éditer/supprimer chaque mémoire » inclut cette surface ; il faut une exclusion applicative immédiate et faire qualifier la purge des preuves/dérivés, ou ne pas exposer/utiliser ces objets comme mémoire éditable.

**Édition** : API documentées pour ajouter/modifier nœuds et arêtes, y compris `graph.edge.update` sur le texte du fait et ses attributs [Z5]. Ce n'est pas une garantie documentée de correction souveraine à l'ingestion suivante. Pas de pin mémoire standard, ni priorité humaine irréversible, ni anti-recréation sémantique trouvés dans ces sources. Les instructions d'extraction orientent un modèle ; elles ne sont pas une frontière d'autorisation.

#### Suppression : différencier retrait, invalidation et effacement

**Documenté v4** [Z6] : les suppressions retournent une tâche **asynchrone** ; il faut contrôler son état. Suppression d'arête : ne supprime pas ses nœuds ; suppression de nœud : cascade aux arêtes ; suppression d'épisode : objets partagés conservés s'ils ont d'autres épisodes ; nœud central utilisateur conservé. Suppression de thread : retire ses épisodes puis applique cette règle ; suppression utilisateur : threads/messages/graphe utilisateur ; suppression graphe partagé : tout le graphe.

Deux limites explicitement reconnues : **supprimer un épisode ne régénère pas les noms/résumés des nœuds partagés ; des informations de l'épisode peuvent encore s'y trouver. Supprimer un épisode qui avait invalidé un fait ne rend pas ce fait valide.** Ne pas attribuer à Cloud la reconstruction de résumés observée dans Graphiti OSS.

**Rétention canonique** [Z7] : pas d'expiration par défaut. Après suppression exécutée, objets supprimés absents des lectures/recherches et UUID en 404. Mais réingérer le même contenu **crée de nouveaux objets** ; l'absence d'undelete n'est pas une garantie anti-résurrection métier.

Copies internes documentées, non accessibles par API :

| Copie | Règle publique Zep Cloud | Écart avec Hyperdesk |
|---|---|---|
| Sauvegardes de reprise | Suppression individuelle impossible ; maximum **365 jours** | Dépasse sauvegardes ≤90 jours |
| Journal d'écriture graphe | Jusqu'à **90 jours** | Qualifier contenu et statut actif/interne ; pas effacement actif prouvé ≤30 jours |
| Anciens snapshots graphe | Suppression épisode/thread : conservés jusqu'à **150 versions nouvelles**, **sans limite temporelle si le graphe ne change plus** ; suppression utilisateur/graphe/projet retire toutes les versions | Effacement ciblé ≤30 jours non démontré ; politique standard incompatible avec un plafond temporel strict |
| Ingestion Traces | **30 jours**, pas supprimées avec le graphe | Données sensibles supplémentaires, pas nécessairement une rétention sécurité/abus |
| API/Audit logs archivés | **1 an**, **7 ans** comptes HIPAA | Qualifier précisément contenu, finalité et minimisation ; ne pas affirmer que tous contiennent des prompts |

Les politiques natives de rétention sont **des durées fixes par graphe inactif ou par âge d'épisode sélectionné**, évaluées quotidiennement : pas l'oubli adaptatif demandé. Une lecture ne réinitialise pas l'horloge d'inactivité du graphe, seules les écritures appelantes le font. La rétention objet reconstruit les résumés et retire les épisodes des anciens snapshots, contrairement au delete manuel décrit ci-dessus ; les règles diffèrent selon le chemin [Z7]. Un pin pourrait être représenté par métadonnée/politique, mais cette composition n'est pas une fonction native qualifiée ; il faut aussi laisser l'effacement explicite et le départ utilisateur prévaloir.

**Hyperdesk** : denylist/tombstones immédiats avant appel delete asynchrone, purge de tous les dérivés et caches, aucune ré-admission des anciennes entrées, traitement des jobs en cours et restauration. Le service peut ne plus rendre l'objet supprimé tout en conservant sa phrase dans un résumé partagé ; il faut tester ces deux propriétés séparément.

#### Isolation et entreprise

Zep documente séparation par projet et contrôle Enterprise ABAC attaché aux clés, actions et métadonnées de source [Z9]. **Une clé sans politique a accès complet en lecture/écriture au projet** ; la base par défaut est `default_allow`, les politiques sont opt-in. Une politique `report_only` journalise sans bloquer. Recommandation de configuration : `default_deny` + `enforce`, droits explicites, pas de clé projet globale exposée à un utilisateur/agent.

Les métadonnées effectives sont l'union des épisodes contributeurs. Le matching ABAC par défaut exige l'égalité exacte des ensembles ; le mode subset assouplit cette protection. Un `allow readonly` non contraint peut neutraliser une restriction de source sœur [Z9]. Les sélecteurs de graphe documentés sont pour les graphes autonomes ; ne pas supposer qu'ils assurent l'isolation de chaque graphe utilisateur. **Séparation logique par user/graph != preuve qu'un détenteur de clé projet est le propriétaire autorisé.**

Hyperdesk doit fournir l'identité, l'autorisation applicative privé/entreprise, la publication admin explicite, aucune promotion privée automatique, l'arrêt lecture/écriture privé et la hiérarchie des obligations. La documentation Zep affirme elle-même que construction de prompt, admission mémoire, permissions outils et autorisation d'actions restent à l'application [Z8]. Supprimer un thread Zep a des effets sur la mémoire ; si Hyperdesk sépare suppression conversation et mémoire, il faut découpler le stockage conversation de cette cascade.

#### Hébergement suisse / inférence CH-UE : ne pas déduire la conformité

**Éléments publics défavorables à Cloud standard**, pas seulement inconnus :

1. La page BYOK indique que **Zep Cloud fonctionne dans AWS `us-west-2`**, avec clé KMS accessible dans cette région [Z10]. BYOK chiffre au repos ; il ne déplace ni stockage ni traitement.
2. La liste officielle des sous-traitants, mise à jour **16 septembre 2026**, indique **États-Unis** comme pays de traitement pour AWS/Azure, OpenAI, Google Gemini, Hatchet (jobs), Datadog (logs/diagnostics), Modal (inférence/calcul), ainsi que les autres prestataires listés [Z11]. Cette annexe ne dit pas que chaque requête utilise tous les prestataires, mais n'apporte aucune garantie CH/UE de bout en bout.
3. Les **Terms of Service du 17 août 2026 §5.2** octroient à Zep une licence sur Customer Data incluant explicitement entraînement/amélioration des modèles et produits [Z12]. **Ne pas annoncer « sans entraînement » au titre des conditions publiques standard.** Un DPA signé peut prévaloir pour les données personnelles (§7), un Order Form doit identifier les clauses remplacées (§15.4). Aucun accord particulier Hyperdesk n'a été fourni/validé ici.
4. Cloud garde des sauvegardes jusqu'à 365 jours [Z7], au-delà du contrat Hyperdesk.

**BYOM Enterprise** permet de choisir fournisseur/modèle, endpoint régional OpenAI/Azure/Vertex/Bedrock et ses propres contrats de rétention/non-entraînement. La page dit que Zep utilise des endpoints de génération de texte, pas embeddings/fine-tuning/uploads/assistants pour ces routes BYOM ; cela ne suffit pas à cartographier toute l'infrastructure interne Zep [Z13]. Ne pas transposer les valeurs OpenAI par défaut de Graphiti à Zep v4.

**BYOC** déploie dans le VPC client et déplace contexte/sauvegardes vers ce compte [Z7, Z8], sans preuve publique ici d'une offre en Suisse, d'un RPO 24h ou d'une restauration testée. Qualification écrite nécessaire : région CH application/base/sauvegardes/logs/queues, routes IA CH/UE y compris fallback, sous-traitants activés, télémétrie, absence entraînement, rétention fournisseur ≤30 jours uniquement sécurité/abus, suppression et exclusion post-restore. Le consentement de support Cloud est en lecture seule pendant **72h**, révocable à la requête suivante, accès aux paramètres et données projet ; localisation des opérateurs non précisée ; cette fonction n'est pas offerte BYOC [Z14]. Ne pas confondre cette fonction avec preuve d'absence de tout accès opérationnel.

#### Coût, visibilité et annulation

Prix publics consultés : **Flex 125 USD/mois, 50 000 crédits ; Flex Plus 375 USD/mois, 200 000 crédits**. Un épisode consomme **1 crédit par tranche de 350 octets arrondie au supérieur** ; webhook 1/8 crédit, retrieval/storage/users à 0 crédit. Auto-top-up à 20 % ; Enterprise négocié [Z15]. **Ces crédits Zep ne sont pas des tokens IA pondérés par modèle** et ne doivent pas être repris comme débit utilisateur Hyperdesk. La part non-IA est à la charge Hyperdesk.

BYOM : factures IA directement chez les fournisseurs, tags projet/provider et labels d'allocation ; quotas TPM, modèles primaire/fallback documentés [Z13]. Cela ne prouve pas une attribution par utilisateur initiateur ni le contrôle avant chaque étape cachée. Un quota TPM avec refill n'est pas le budget individuel Hyperdesk. Les traces d'ingestion donnent étape/status/input/output/erreur et tentatives sur certaines étapes, mais seulement lorsque debug actif et pas tous les traitements ; pas un ledger exhaustif modèle/tokens [Z16].

**Non démontré** : export continu de tokens exacts par sous-appel/modèle/utilisateur, coût des étapes d'observations/summaries/reranking, visibilité sur appels échoués, veto synchrone avant chaque nouvel appel interne, annulation serveur des extractions déjà acceptées, neutralisation de retries/fallbacks après épuisement. L'index SDK Task v4 expose list/get ; cela n'est pas une preuve d'impossibilité d'annuler, mais aucun contrat de cancellation exploitable n'a été identifié [Z0]. Un arrêt du polling ne vaut pas annulation de tâche. Ce point doit être obtenu par API/contrat et qualifié avant de promettre le modèle de crédits Hyperdesk.

### 3. Benchmarks primaires : résultats et limites

Source primaire **papier des auteurs Zep, arXiv:2501.13956v1, 20 janvier 2025**, expériences décembre 2024–janvier 2025 [B1]. Pas une réplication indépendante.

- **DMR** : 500 conversations Multi-Session Chat, cinq sessions jusqu'à douze messages chacune ; question/réponse unique, juge LLM comparant à réponse de référence. Zep via APIs et graphe, sélection pertinente de faits/résumés ; §4 décrit top-20 et §4.2 parle top-10, **ambiguïté de protocole à résoudre avant réplication**. GPT-4-turbo : Zep 94,8 %, full-context 94,4 %, MemGPT 93,4 % repris d'un autre papier ; GPT-4o-mini : Zep 98,2 %, full-context 98,0 %. Les auteurs signalent eux-mêmes la petitesse des contextes (≤60 messages), les ambiguïtés des questions et la faible représentativité entreprise. Ce résultat n'établit pas un avantage substantiel de cycle de vie.
- **LongMemEval_s** : conversations ~115k tokens en moyenne, six catégories dont knowledge-update et temporal-reasoning ; ingestion via Zep, réponse depuis contexte récupéré, GPT-4o juge avec prompts spécifiques du benchmark. Construction graphe `gpt-4o-mini-2024-07-18`, embeddings/reranking BGE-m3 ; génération `gpt-4o-mini-2024-07-18` ou `gpt-4o-2024-11-20`. Tests depuis laptop résidentiel Boston vers AWS us-west-2, pas de cette latence réseau dans baseline full-context.
- Résultats publiés : GPT-4o Zep **71,2 % / 2,58 s / ~1,6k tokens de contexte**, full-context **60,2 % / 28,9 s / ~115k** ; mini **63,8 % / 3,20 s** contre **55,4 % / 31,3 s**. L'amélioration « 18,5 % » est relative, **+11 points** d'accuracy, pas +18,5 points. Les latences ne sont pas un coût/temps complet de construction du graphe. La catégorie single-session-assistant régresse ; mini régresse aussi en knowledge-update. MemGPT n'a pas donné de comparaison LongMemEval réussie selon les auteurs.
- Limites communes : modèles/juges, contexte récupéré et baseline différents, mesures historiques sur service Zep et non Graphiti OSS de ce jour, pas de qualification français/CH/UE, confidentialité, isolation, pins, correction humaine persistante, oubli adaptatif, suppression dans dérivés/sauvegardes, rejeu, arrêt/cancellation ni facturation par utilisateur. **Aucun classement Hindsight/Mem0/Graphiti/Zep extrapolé de ces nombres.**

### 5. Pièces à obtenir avant qualification hébergée

Graphiti : choix effectif d'hébergeur suisse et moteurs/licences, inventaire endpoint génération/embedding/rerank, gestion des échecs de rebuild et communautés, contrôle budget/cancellation sur chaque provider, preuves de purge/restauration. Zep : Order Form/DPA remplaçant explicitement le droit d'entraînement, offre CH signée (Cloud standard public n'en est pas une), rétention contractuelle ciblée active/snapshots/backups conforme, suppression des dérivés et contrôle des observations, API de veto/cancel et usage par sous-appel/utilisateur, configurations d'autorisation minimales. **Aucune de ces pièces non reçues ne doit devenir une affirmation de conformité.**

### Sources primaires consultées

Toutes consultées le 4 novembre 2026 ; pages Zep v4 mutables sauf date explicite, code Graphiti figé au SHA ci-dessus.

- [G0] Révision : https://api.github.com/repos/getzep/graphiti/commits/fb60e59d4a208c99e7d0186ee6335d2a257f17f2
- [G1] Licence exacte : https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/LICENSE
- [G2] README / distinction produit, dépendances : https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/README.md
- [G3] Ingestion, triplet, suppression : https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/graphiti_core/graphiti.py#L1334-L1460 ; https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/graphiti_core/graphiti.py#L2033-L2251
- [G4] Modèle arête : https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/graphiti_core/edges.py#L263-L290
- [G5] Namespaces / avertissement autorisation : https://help.getzep.com/v4/graphiti/core-concepts/graph-namespacing
- [G6] Télémétrie : https://help.getzep.com/v4/graphiti/other/telemetry
- [G7] Documentation CRUD et recherche : https://help.getzep.com/v4/graphiti/working-with-data/crud-operations ; https://help.getzep.com/v4/graphiti/working-with-data/searching
- [G8] Routage modèles : https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/graphiti_core/llm_client/llm_runtime.py
- [G9] Usage tokens : https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/graphiti_core/llm_client/token_tracker.py
- [G10] Usage/retries OpenAI : https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/graphiti_core/llm_client/openai_base_client.py#L169-L198 ; https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/graphiti_core/llm_client/openai_base_client.py#L294-L352
- [G11] Retry commun : https://github.com/getzep/graphiti/blob/fb60e59d4a208c99e7d0186ee6335d2a257f17f2/graphiti_core/llm_client/client.py#L119-L130
- [Z0] Index officiel v4 : https://help.getzep.com/v4/llms.txt
- [Z1] Faits et temporalité : https://help.getzep.com/v4/facts
- [Z2] Provenance/audit réponse : https://help.getzep.com/v4/source-traceability
- [Z3] Associations/métadonnées : https://help.getzep.com/v4/episode-metadata-projection
- [Z4] Observations (lecture seule) : https://help.getzep.com/v4/observations
- [Z5] Édition manuelle : https://help.getzep.com/v4/adding-fact-triplets
- [Z6] Suppressions : https://help.getzep.com/v4/deleting-data-from-the-graph
- [Z7] Rétention canonique / copies internes : https://help.getzep.com/v4/context-retention
- [Z8] Sécurité, modèles déploiement et responsabilités application : https://help.getzep.com/v4/security-compliance
- [Z9] ABAC / clé globale par défaut : https://help.getzep.com/v4/attribute-based-access-control
- [Z10] Région Cloud / BYOK : https://help.getzep.com/v4/bring-your-own-key#step-1-create-a-kms-key
- [Z11] Sous-traitants, 16 septembre 2026 : https://www.getzep.com/legal/subprocessors/
- [Z12] Terms of Service, 17 août 2026, §§2.3(i), 5.2, 7, 15.4 : https://www.getzep.com/legal/terms/
- [Z13] BYOM, routage/prix/flags/quotas : https://help.getzep.com/v4/bring-your-own-llm
- [Z14] Support 72h : https://help.getzep.com/v4/support-access
- [Z15] Prix/crédits : https://www.getzep.com/pricing/
- [Z16] Traces/debug : https://help.getzep.com/v4/debug-mode
- [B1] Rasmussen et al., *Zep: A Temporal Knowledge Graph Architecture for Agent Memory*, arXiv:2501.13956v1, 20 janvier 2025, §§2–4 : https://arxiv.org/html/2501.13956v1

Précaution de publication : les conditions Zep §2.3(i) autorisent les tests internes mais requièrent consentement préalable pour benchmarking à divulgation publique/tierce ; citer le papier public ici n'est pas exécuter un benchmark du service. Obtenir la permission avant publication d'éventuels résultats futurs et ne pas transformer ces scénarios non exécutés en résultats.
