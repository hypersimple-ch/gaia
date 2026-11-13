# Hyperdesk — directions d’architecture arrêtées le 13 novembre 2026

## Statut

Planification de [Choisir le socle technique et les interfaces des modules](https://github.com/hypersimple-ch/hyperdesk/issues/16). Directions confirmées par le porteur, **pas résolution finale ni qualification de production**. Aucun code produit, modèle réel, OAuth Google, écriture externe, déploiement ou achat exécuté. Rapports publiés sur branche de recherche, sans PR ni fusion.

Les commentaires d’arbitrage du ticket sont les décisions canoniques ; cette note rassemble leur articulation et les preuves restant nécessaires. Les contrats produit indexés dans [la carte Hyperdesk](https://github.com/hypersimple-ch/hyperdesk/issues/1) restent applicables.

## Directions confirmées

| Module ou choix | Direction | Limite de la décision |
|---|---|---|
| Déploiement | Infomaniak Public Cloud, **serveur/instance/base dédiés par entreprise**, même code maintenu | Pas de plateforme de données mutualisée ; dimensionnement/restauration non qualifiés |
| Cœur | Monolithe modulaire, traitements de fond séparables | Pas de microservices généralisés ni de nouvelle boucle agent |
| Harness | **Mastra + AgentController**, sous qualification | Versions exactes et mécanismes de reprise/branches/contrôle à qualifier ; aucune direction Strands/Pydantic retenue |
| Interface | **assistant-ui + @mastra/client-js** | UI produit et adapter Controller assumés ; aucun fork LibreChat/Open WebUI ; framework web complet non sélectionné implicitement |
| Mémoire personnelle | **Hindsight**, auto-hébergé suisse, direction conditionnelle | Qualification native correction/suppression/dérivés/concurrence d’abord ; aucune reconstruction par générations approuvée |
| Mémoire entreprise | Publications administrées séparées | Aucune promotion automatique de conversations/mémoires privées |
| Inférence | API gérées suisses privilégiées ; **Infomaniak AI Services + Sunrise MaaS à qualifier** | Pas de route activée, modèle/rôle/version exact choisi, achat ou repli automatique ; Everyware alternative documentée |
| Lecture documentaire | **Docling + Tesseract local**, **openpyxl lecture seule** | Couverture et limites mesurées avant ouverture ; pas de recalcul/écriture Office |
| Connexions Google | **workspace-mcp** dans le périmètre dédié entreprise, comptes individuels | Isolation intra-entreprise, scopes et garde de version Docs non qualifiés |
| Google Sheets | **MCP officiel privilégié**, sous qualification | Preview/conditions, création, révisions et opérations requises non démontrées |
| Produit documentaire | Backend/designer autonomes, UI réutilisée et MCP versionné | Pas de tables communes ni règles dupliquées ; conception interne dans sa propre carte |
| Console fournisseur | Contrôle central, données privées conservées dans chaque instance | Impersonation dans l’instance cible ; traces minimales fournisseur ; pas de copie centrale des contenus/jetons |
| Authentification | Email/mot de passe par défaut, Google activable par entreprise | Identité de connexion distincte du compte Google autorisé pour les outils |
| Appartenance | Comptes indépendants par instance, aucune exclusivité entre entreprises | Aucun registre global ni coordination d’appartenance ; aucun sélecteur interentreprises ajouté |
| MFA fournisseur | Principe accepté pour plus tard, **hors pilote** | Impersonation et journalisation existantes inchangées ; step-up précis non décidé |

## Interfaces et invariants retenus

### Chat et exécution

- Une seule boucle : Agent Mastra piloté par AgentController. L’UI projette messages/état et transmet des intentions authentifiées ; elle ne réexécute pas les outils.
- Une autorité pour transcript et chemin sélectionné. Les variantes doivent conserver les anciennes réponses sans mélanger les chemins ni rejouer les effets externes. `cloneThread` intégral ne démontre pas la branche à un tour arbitraire.
- Reconnexion : réhydrater messages **et** état, pas supposer un replay SSE. Une ancienne carte de confirmation n’est pas une autorisation actuelle.
- Changement de modèle dans le catalogue approuvé pour les réponses suivantes ; afficher le modèle réel par réponse. Condensation visible, historique original conservé.
- Le choix Mastra n’active pas automatiquement OM ni une mémoire personnelle. Memory/stockage/gestion du contexte sont à composer ; aucune configuration OM définitive approuvée.
- Extensions/adapters publics, aucun fork fournisseur indispensable accepté. Une interface récente est acceptable sous qualification, pas par présomption de stabilité.

### Identités, administration et secrets

- Entreprise liée à son instance ; utilisateur effectif et acteur réel distincts pendant impersonation. IDs/credentials jamais choisis librement par le modèle ou navigateur.
- Comptes indépendants dans chaque instance ; une même personne/adresse peut accéder à plusieurs entreprises, sans coordination globale. Invitation nominative unique 14 jours par espace, renvoi invalidant le lien précédent ; protection du dernier administrateur. Départ définitif dans l’entreprise concernée, sans suspension réversible, accès/jobs/connexions révoqués au plus tôt ; pas de restauration de données privées à la réinvitation.
- Un compte Google individuel autorisé par utilisateur ; remplacement après déconnexion, révocation revalidée avant opérations ; aucun compte entreprise partagé déduit du serveur dédié.
- Console fournisseur : inventaire et commandes administratives authentifiées vers chaque instance ; contenus privés, mémoire, jetons Google et registres métier restent dans l’instance. Pas de base centrale parallèle pour ces données.
- Authentification applicative et mécanisme précis de délégation interinstances restent à spécifier/qualifier ; aucune bibliothèque d’auth sélectionnée implicitement.

### Consommation

- Chaque instance possède ses contrôles et registre ; chaque tentative IA attribuée à un utilisateur/travail, y compris résumés, embeddings, reranking, mémoire et retries.
- Vérification avant tentative : route approuvée, droits/mode/arrêt et solde actuel. **Aucune réservation ni estimation préalable.** Secrets fournisseurs et sortie réseau empêchent les contournements à qualifier.
- Mesure attestée et règlement dédupliqués ; raisonnement/cache non comptés deux fois, usage inconnu jamais assimilé à zéro. Débit plafonné au solde ; surplus et échecs techniques selon le contrat existant absorbés par Hyperdesk.
- À épuisement observé : aucune nouvelle étape, annulation coopérative, partiel conservé, « Limites atteintes » sans génération supplémentaire. Aucun redémarrage automatique après recharge.
- Budget mensuel réservé par utilisateur distinct de réservation par appel ; augmentations immédiates, baisses au cycle suivant, ajouts ponctuels expirants, consommations jamais remises à zéro par redistribution. Invariants transactionnels et alertes uniques par cycle à vérifier.

### Actions Google et produit documentaire

- Plan confirmé lié au compte, cibles, arguments, versions et périmètre ; changement = nouvelle confirmation. Confirmation serveur, jamais booléen auto-déclaré par le modèle.
- Batch atomique lorsque disponible, sans présumer une transaction multiappels/multifichiers. Résultats partiels déjà réalisés acceptés, arrêt au premier échec observé ; état par opération et issue inconnue explicite. Réconciliation sans replay/compensation aveugle ; réparation reconfirmée.
- Gmail : lectures et opérations métier décidées ; interdiction serveur d’envoi, transfert automatique et effacement définitif, même en impersonation. Les scopes autorisant brouillons/modifications ne suffisent pas à interdire l’envoi : allowlist imposée sur dispatch et accès direct aux credentials interdit.
- Produit documentaire : lister/lire modèles publiés, préparer sans écriture, exécuter plan confirmé, consulter résultat/réconcilier. Schémas versionnés, versions charte/modèle/document distinctes ; incompatibilité explicite. Les agents ne conçoivent/publient pas les modèles.
- UI du designer réutilisée pour administrateurs/designers, même fonctionnalité canonique ; aucune copie divergente. Tout appel IA du produit autonome respecte attribution et routes approuvées.

### Conservation et fichiers

- Fichiers privés liés à la conversation, analyse isolée et sans accès réseau/credentials ; références originales et statut exploitable/partiel/inexploitable. Dépassements explicites, aucune exhaustivité inventée.
- Suppression conversation : toutes variantes/pièces/contexte dérivé retirés immédiatement de l’usage ; données actives sous 30 jours et sauvegardes sous 90 jours. Mémoires distinctes et fichiers Google restent soumis à leurs propres contrats.
- Journaux techniques/actions externes 30 jours ; administration/impersonation 90 jours ; sauvegardes purgées sous 90 jours après expiration. Pas de copie systématique des prompts/emails/fichiers ; journal administratif client sans activité privée.
- Sauvegardes cohérentes quotidiennes en Suisse, perte maximale 24 h, restauration exercée et suppressions réappliquées avant réouverture. Réplication seule non suffisante.

## Ce qui bloque encore une résolution complète

1. Conditions commerciales/contractuelles et environnement autorisé pour Infomaniak/Sunrise : versions non substituées sans approbation, SaaS/sensibles, conservation, routes acteur/auxiliaires et budget d’essais. Aucune pièce manquante remplacée par une promesse marketing.
2. Hindsight natif : comportement concret des corrections/suppressions et dérivés, jobs concurrents, retraitement et restauration ; compléments à choisir seulement après preuve des écarts.
3. Mastra/Controller + assistant-ui : variantes persistées sans replay, confirmations/reconnexion, contrôle de chaque appel auxiliaire/retry, limites privées du Controller ; composition publique compatible sans fork.
4. Google : jetons de révision Docs/Sheets et refus périmé, préservation, révocation, permissions/scopes, conditions MCP officiel et résultats incertains ; aucun assouplissement implicite.
5. Choix restants après ces preuves : modèles/rôles exacts, gestion définitive du contexte, compléments mémoire, mécanisme d’auth/délégation, stores/versions de déploiement et limites chiffrées. Ces choix ne sont pas acquis par les directions ci-dessus.

## Preuves documentaires de cette session

- [Défauts et interfaces de remplacement de dix harness](https://github.com/hypersimple-ch/hyperdesk/blob/7d8c82dafc3f5507e50ac4c2913e67e4910ecead/docs/research/hyperdesk-harness-defaults-comparison.md).
- [Approfondissement Strands](https://github.com/hypersimple-ch/hyperdesk/blob/0ee2f1b422de8731e23fc2fb223cd85b72d6a19d/docs/research/hyperdesk-strands-fit.md).
- [Mastra + AgentController](https://github.com/hypersimple-ch/hyperdesk/blob/57bfa18377e2464161830f477b5e99179d296f7c/docs/research/hyperdesk-mastra-agentcontroller-fit.md).
- [Réutilisation de l’interface avec Controller](https://github.com/hypersimple-ch/hyperdesk/blob/dccdf92d6a3b7eed9e3d323a3a91d298b44f80ba/docs/research/hyperdesk-chat-controller-reuse.md).
- [API gérées suisses](https://github.com/hypersimple-ch/hyperdesk/blob/0ee63f610d6c13c42b337b18d346d3f0ec69ae76/docs/research/hyperdesk-swiss-managed-inference.md).

Toutes ces preuves sont documentaires/statiques. Les publications ont été relues via l’API GitHub et comparées exactement aux artefacts ; cela vérifie leur publication, pas les comportements produits décrits.

## Préalables désormais explicités sur la carte

- [Réunir les accords et accès de qualification du socle](https://github.com/hypersimple-ch/hyperdesk/issues/22) : accès et autorisations explicites, aucune dépense implicite.
- [Vérifier le cycle de vie natif de Hindsight avant ses compléments](https://github.com/hypersimple-ch/hyperdesk/issues/23).
- [Vérifier les versions et confirmations des connecteurs Google retenus](https://github.com/hypersimple-ch/hyperdesk/issues/24).
- [Éprouver les contrats conversationnels de Mastra et AgentController](https://github.com/hypersimple-ch/hyperdesk/issues/25).

Ces préalables bloquent nativement la décision d’architecture. Les trois investigations attendent les accords et accès. Aucun de ces tickets n’est résolu dans cette session ; la décision d’architecture reste ouverte.

La [révision de l’appartenance et du MFA](https://github.com/hypersimple-ch/hyperdesk/issues/16#issuecomment-6863535499) remplace la contrainte mono-entreprise antérieure. Le glossaire local et la décision d’administration portent cette correction.
