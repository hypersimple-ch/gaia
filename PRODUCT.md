# Gaia

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Gaia s’adresse d’abord aux collaborateurs administratifs et aux responsables d’équipe des PME suisses de services. Leur travail part souvent d’un document ou d’un échange existant : retrouver ce qu’un client a demandé, comparer deux versions d’une offre, traduire une réponse ou tirer les décisions d’une transcription fournie.

| Personne | Ce qu’elle fait dans Gaia | Limite de son rôle |
| --- | --- | --- |
| Collaborateur | Travaille dans son chat privé, avec ses pièces jointes et le compte Google qu’il a autorisé. | Ses conversations ne sont pas partagées avec ses collègues. |
| Administrateur d’entreprise | Invite les membres, attribue les droits et gère les limites individuelles de crédits, publie la mémoire entreprise. | Gérer la consommation ne donne accès ni aux échanges privés ni à la configuration technique. |
| Titulaire de l’autorisation designer | Prépare la charte documentaire et éprouve les modèles sur des Google Docs fictifs avant publication. | L’autorisation est distincte du rôle ; utiliser un modèle ne permet pas de modifier la charte. |
| Super administrateur du fournisseur Gaia | Provisionne les espaces, remet le premier accès, configure capacités, catalogue IA, enveloppe et apparence. | La console fournisseur n’est pas un explorateur des données métier. L’accès de débogage relève d’une session d’impersonation distincte. |

## Product Purpose

Le pilote hébergé accompagné donne à chaque personne **un assistant généraliste** pour passer d’une question à un résultat qu’elle peut vérifier et utiliser dans son travail. Hypersimple accompagne l’installation ; le fournisseur Gaia administre le service. Un changement de modèle ne change ni d’assistant ni de droits.

Exemple de réussite visé : retrouver une demande dans Gmail, la confronter à une offre dans Drive, vérifier les passages cités puis préparer un brouillon sur le bon compte. Gaia ne l’envoie pas : la personne le relit et l’envoie dans Gmail. Ce parcours est une cible du pilote, pas une déclaration de disponibilité.

## Operating Context

- **Espace d’entreprise (`apps/web`).** Une invitation nominative ne donne accès qu’après acceptation. Une même adresse dans deux entreprises correspond à des comptes et sessions indépendants. Conversations, réglages personnels et administration d’entreprise ont des périmètres distincts. Revenir au chat doit permettre de reprendre le fil choisi.
- **Console fournisseur (`apps/provider`).** Un espace a son instance, son origine et son PostgreSQL. L’inventaire central sert à exploiter les espaces sans répliquer leurs conversations, mémoires ou jetons Google. La console partage le formulaire de connexion avec les espaces, mais garde son identité Gaia et sa propre session. L’apparence d’un espace client et la charte de ses documents sont deux réglages différents.
- **Outils métier.** Se connecter à Gaia, y compris avec Google si cette option est activée, n’autorise pas les outils Google. Les lectures se font à la demande avec les droits actuels de la personne, pas par collecte permanente. Une ancienne réponse n’atteste pas d’un accès encore valide.

## Capabilities and Constraints

Contrat visé par le [pilote hébergé (#28)](https://github.com/hypersimple-ch/gaia/issues/28) :

- **Lire et citer.** Comparer des PDF, y compris scannés, des DOCX ou XLSX joints et des sources Google autorisées. Identifier la source par son titre, sans date ni version affichée, et donner un renvoi vérifiable : page, extrait ou plage de cellules. Signaler lecture partielle, actualité non vérifiée et contradictions ; distinguer ce que dit la source de ce que Gaia en déduit.
- **Écrire après confirmation.** Montrer compte, cible et changements avant toute écriture externe. Créer un Google Doc à partir d’un modèle publié ou réviser la version confirmée ; travailler dans des Sheets natifs sans promettre de verrou contre les modifications concurrentes. Dans Gmail : brouillon, libellé, archivage, corbeille ou restauration ; jamais d’envoi, de transfert automatique ni d’effacement définitif. DOCX et XLSX joints restent en lecture seule.
- **Garder la main sur ses données.** La mémoire utilisateur est inspectable, corrigeable, supprimable et désactivable. La mémoire entreprise ne reçoit que du contenu explicitement publié, jamais un échange privé par défaut. Effacer une conversation n’efface ni les mémoires distinctes ni les originaux Google. Un départ définitif coupe les accès et entraîne la suppression des données privées sans transfert au responsable.
- **Maîtriser les crédits IA.** Tous les membres partagent l’enveloppe mensuelle par défaut ; l’administrateur peut fixer des limites individuelles optionnelles non réservées et voit la ventilation de la consommation par modèle, sans ventilation par module. Le collaborateur voit uniquement le pourcentage de sa limite individuelle lorsqu’elle existe, jamais l’enveloppe commune ni les montants de ses collègues. Alerte à 80 %. Au plafond de la limite individuelle ou de l’enveloppe commune, aucune nouvelle étape d’inférence : conserver le résultat partiel et laisser accessibles les fonctions sans inférence.
- **Rendre l’accès support explicite.** Le super administrateur peut prendre une identité sans accord préalable pour déboguer. La session est marquée, limitée à 30 minutes et journalise séparément l’acteur réel et la personne représentée. Ses droits, confirmations et plafonds restent ceux de la personne représentée.
- **Ne pas étendre le pilote par implicite.** Pas d’inscription autonome, d’assistants spécialisés, de workflows automatisés, de Microsoft 365 ni de déploiement local chez le client. La recette Docker locale n’est pas ce mode de déploiement.

## Product Principles

1. **Un résultat doit pouvoir se contrôler à la source.** Si une page est illisible ou une version incertaine, le dire au moment où la personne s’appuie dessus.
2. **Une proposition n’est pas une action.** Distinguer préparation, confirmation et effet constaté. Une réponse perdue ne justifie pas un deuxième brouillon ; naviguer entre variantes ne rejoue aucune écriture.
3. **Administrer n’est pas lire.** Donner à chaque rôle les informations nécessaires à sa tâche sans transformer un budget, un journal ou une publication en accès aux contenus privés.
4. **Une promesse d’hébergement exige une preuve.** Le contrat vise la Suisse pour l’application, le stockage Gaia et les sauvegardes ; les traitements IA approuvés peuvent avoir lieu en Suisse ou dans l’UE. Les flux Google sont documentés à part. Ne pas présenter tout le parcours comme exclusivement suisse.

## Evidence on Hand

- [Carte du produit (#1)](https://github.com/hypersimple-ch/gaia/issues/1) et [spécification consolidée (#28)](https://github.com/hypersimple-ch/gaia/issues/28) : décisions et périmètre cible. Le [glossaire](GLOSSARY.md) fixe les termes ; les [références du prototype](docs/design/gaia-2026-11-24/README.md) illustrent les parcours sans remplacer les critères des tickets.
- Le [README](README.md) décrit le parcours disponible pour provisionner un espace, remettre ou renouveler l’invitation, activer l’accès et modifier l’apparence. Les instructions d’[exploitation](infra/README.md) distinguent la recette locale des vérifications hébergées.
- **Ouverture non acquise.** La [qualification des routes IA (#57)](https://github.com/hypersimple-ch/gaia/issues/57) et la [recette intégrée (#58)](https://github.com/hypersimple-ch/gaia/issues/58) conditionnent l’accueil de données client. Il faut notamment démontrer la restauration suisse d’un espace fictif, vérifier les effets dans Google et recueillir le jugement d’un représentant métier. Une maquette, un essai local ou un ticket de réalisation ne vaut pas autorisation d’ouverture.
