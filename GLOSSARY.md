# Hyperdesk

Assistant IA d’entreprise destiné aux PME suisses. Une entreprise dispose d’un espace commun, sans mise en commun automatique des conversations personnelles.

## Language

**Espace d’entreprise** : Environnement propre à une entreprise, regroupant ses utilisateurs, ses ressources et sa configuration.
_Avoid_ : Compte entreprise lorsque le terme peut être confondu avec un compte utilisateur.

**Rôle** : Ensemble de droits d’un utilisateur dans un périmètre donné. Il est distinct du niveau d’usage et du mode de déploiement.
_Avoid_ : Niveau de compte.

**Administrateur d’entreprise** : Utilisateur chargé de la gestion fonctionnelle de l’entreprise dans Hyperdesk, notamment des accès et des crédits, sans contrôle de la configuration technique ni ajout de connecteurs. Ce rôle ne donne pas accès aux conversations, mémoires personnelles ou emails des autres utilisateurs ; l’administration par département est ultérieure au pilote.

**Fournisseur Hyperdesk** : Entité qui fournit et administre le service Hyperdesk pour les entreprises clientes. Distincte d’Hypersimple, prestataire externe partenaire.

**Super administrateur** : Représentant du fournisseur Hyperdesk chargé d’administrer le service pour les entreprises, seul habilité à ajouter des connecteurs MCP et à configurer les modèles disponibles. Il peut prendre l’identité de tout utilisateur sans accord préalable, y compris pour agir via ses connexions externes.

**Impersonation** : Prise de l’identité d’un utilisateur par le super administrateur pour déboguer dans le même contexte et environnement, avec ses droits, connexions, limites et confirmations, sans contourner une suspension ou une révocation. Les opérations sont journalisées en distinguant le super administrateur réel de l’utilisateur représenté.

**Niveau d’usage** : Offre déterminant la quantité de crédits IA disponible, sans modifier les fonctions accessibles ni le catalogue de modèles.
_Avoid_ : Rôle, niveau de permission.

**Crédit IA** : Unité représentant uniquement le coût des tokens d’inférence, pondéré selon le modèle utilisé ; les frais techniques sans inférence en sont exclus. Les administrateurs d’entreprise voient les montants en crédits, tandis que les employés voient uniquement un pourcentage de leur budget individuel.
_Avoid_ : Token comme unité affichée à l’utilisateur ; crédit comme compteur de tous les frais techniques.

**Enveloppe mensuelle** : Quantité de crédits IA disponible pour une entreprise au titre de son abonnement, renouvelée chaque mois sans report des crédits inutilisés. Sa limite est modifiable par le super administrateur.

**Budget individuel** : Part de l’enveloppe mensuelle réservée à un utilisateur par l’administrateur d’entreprise, indisponible pour les autres utilisateurs. Les crédits non consommés peuvent être redistribués ; le total attribué reste limité à l’enveloppe disponible.
_Avoid_ : Simple plafond sur une réserve commune non répartie.

**Mode de déploiement** : Fonctionnement local chez le client avec modèles locaux, ou hébergé avec modèles accessibles par API.

**Conversation** : Échange privé entre un utilisateur et le chat Hyperdesk, avec son historique et ses pièces jointes. Elle est distincte des mémoires persistantes et n’est pas partagée entre utilisateurs.

**Variante de conversation** : Chemin alternatif issu de la modification d’un message ou de la régénération d’une réponse, conservé à côté du chemin précédent. La conversation se poursuit sur le chemin sélectionné, sans mélange des variantes.

**Contexte de conversation** : Informations mobilisées par le chat pour répondre dans une conversation. Il est distinct de l’historique conservé et des mémoires persistantes ; sa condensation ne constitue pas une nouvelle mémoire.

**Pièce jointe de conversation** : Fichier privé fourni au chat et réutilisable dans cette conversation. Les informations tirées de sa consultation peuvent enrichir la mémoire utilisateur ; le fichier ne devient pas une ressource commune à l’entreprise.

**Mémoire utilisateur** : Informations persistantes propres à un utilisateur, enrichies et actualisées automatiquement au fil des échanges et des consultations de sources : préférences, contexte et connaissances. Elle est consultable, corrigeable et supprimable par l’utilisateur, et peut oublier les informations devenues inutiles.

**Souvenir épinglé** : Information de la mémoire utilisateur protégée de l’oubli automatique par son utilisateur. L’épinglage n’empêche pas sa suppression explicite ni celle liée au départ de l’utilisateur.

**Mémoire entreprise** : Informations et consignes communes publiées sous contrôle de l’administrateur, lisibles par tous les utilisateurs de l’entreprise au pilote. Elle est distincte des fichiers externes et n’est pas alimentée automatiquement par les conversations privées.

**Source de connaissances** : Document ou ressource que l’assistant peut consulter pour fonder une réponse et dont il peut tirer des informations à mémoriser. La source originale et les informations mémorisées restent distinctes.

**Module métier** : Fonctionnalité intégrée disposant de son interface et de ses actions, également utilisable depuis la conversation. Un module n’est pas simplement un agent muni d’un prompt.

**Charte documentaire** : Identité visuelle commune appliquée aux documents d’une entreprise : logo, couleurs, typographies et règles de mise en page. Elle est distincte des modèles de documents qui la respectent.

**Autorisation designer** : Droit de définir et publier la charte documentaire de l’entreprise, également détenu par l’administrateur d’entreprise. Elle ne constitue pas un niveau d’usage.

**Modèle de document** : Structure de document adaptée à un usage, publiée par un administrateur ou un titulaire de l’autorisation designer et sélectionnable par les utilisateurs. Le contenu est personnalisable, dans le respect de la charte documentaire.

**Section Gestion d’e-mail** : Vue de supervision d’Hypermail dans Hyperdesk, présentant les emails reçus et les actions autonomes effectuées ou proposées, leurs validations et leurs corrections. Elle est distincte du client email autonome et de la messagerie d’origine où l’utilisateur rédige, modifie ses brouillons et envoie ses emails.

**Messagerie d’origine** : Service de courrier connecté à Hyperdesk, dans lequel restent les emails et les brouillons. Elle est distincte de la section Gestion d’e-mail de supervision.

**Consigne email personnelle** : Instruction durable explicitement validée par un utilisateur pour orienter le traitement de ses futurs emails. Consultable, modifiable et supprimable, elle est distincte d’une décision ponctuelle et ne s’applique pas aux collègues.
