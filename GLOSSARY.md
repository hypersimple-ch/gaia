# Gaia

Assistant IA d’entreprise destiné aux PME suisses. Une entreprise dispose d’un espace commun, sans mise en commun automatique des conversations personnelles.

## Language

**Espace d’entreprise** : Environnement propre à une entreprise, regroupant ses utilisateurs, ses ressources et sa configuration.
_Avoid_ : Compte entreprise lorsque le terme peut être confondu avec un compte utilisateur.

**Identité utilisateur** : Identité personnelle permettant d’accéder à Gaia. Une même personne peut avoir accès à plusieurs espaces d’entreprise ; ces accès ne mettent pas leurs données en commun. Elle est distincte du compte Google connecté.

**Invitation** : Proposition nominative de rejoindre un espace d’entreprise, adressée par email par un administrateur d’entreprise ou le fournisseur. Elle ne constitue pas encore un accès actif.

**Départ définitif** : Retrait de l’accès d’un utilisateur à l’entreprise, entraînant la suppression de ses données personnelles sans transfert au responsable. Il est distinct d’une suspension réversible, non proposée au pilote.

**Apparence de l’espace** : Identité visuelle de l’interface d’une entreprise : nom affiché, logo et couleur primaire, dont sont issues les nuances de marque. Les couleurs de statut et les arrondis relèvent du thème Gaia ; la charte documentaire est distincte.

**Couleur primaire** : Couleur de marque choisie par l’entreprise pour son espace. Elle marque le bouton principal et la sélection, et donne leur teinte aux nuances de marque. Dans la console fournisseur, elle est le bleu nuit Gaia.
_Avoid_ : Couleur d’action, couleur principale.

**Couleur primaire corrigée** : Couleur que les écrans peignent à la place d’une couleur primaire qui se verrait mal : trop pâle, elle est assombrie jusqu’à un contraste de 1,30:1 avec le blanc, en gardant teinte et saturation ; grise et plus claire que `#404040`, elle est amenée à la clarté de celui-ci. Une couleur primaire qui se voit assez reste telle qu’elle est enregistrée.

**Nuance de marque** : Teinte douce d’une surface de l’espace (barre latérale, bulle du message envoyé, bord des champs, pastille d’initiales), qui suit la teinte de la couleur primaire à clarté fixe ; seul le bord des champs est assombri au besoin, pour garder 3:1 sur le blanc. Les gris du texte n’en font pas partie : ils restent neutres.

**Rôle** : Ensemble de droits d’un utilisateur dans un périmètre donné. Il est distinct du niveau d’usage et du mode de déploiement.
_Avoid_ : Niveau de compte.

**Administrateur d’entreprise** : Utilisateur chargé de la gestion fonctionnelle de l’entreprise dans Gaia, notamment des accès et des crédits, sans contrôle de la configuration technique ni ajout de connecteurs. Ce rôle ne donne pas accès aux conversations, mémoires personnelles ou emails des autres utilisateurs ; l’administration par département est ultérieure au pilote.

**Fournisseur Gaia** : Entité qui fournit et administre le service Gaia pour les entreprises clientes. Distincte d’Hypersimple, prestataire externe partenaire.

**Super administrateur** : Représentant du fournisseur Gaia chargé d’administrer le service pour les entreprises, seul habilité à ajouter des connecteurs MCP et à configurer les modèles disponibles. Il peut prendre l’identité de tout utilisateur sans accord préalable, y compris pour agir via ses connexions externes.

**Impersonation** : Prise de l’identité d’un utilisateur par le super administrateur pour déboguer dans le même contexte et environnement, avec ses droits, connexions, limites et confirmations, sans contourner une suspension ou une révocation. Les opérations sont journalisées en distinguant le super administrateur réel de l’utilisateur représenté.

**Niveau d’usage** : Offre déterminant la quantité de crédits IA disponible, sans modifier les fonctions accessibles ni le catalogue de modèles.
_Avoid_ : Rôle, niveau de permission.

**Nom de modèle affiché** : Nom choisi par le fournisseur Gaia pour présenter un modèle sélectionnable dans le chat, à la place de son nom officiel. Il désigne un moteur du même assistant généraliste, pas un assistant spécialisé ni un ensemble de droits différent.

**Service IA** : API compatible OpenAI déclarée une fois dans le registre commun de la console fournisseur, par son endpoint HTTPS public. L’endpoint est immuable après la déclaration.

**Connexion d’inférence** : Accès nommé à un service IA au moyen d’une clé. Un service peut avoir plusieurs connexions, et une même connexion peut servir plusieurs espaces d’entreprise.

**Modèle préenregistré** : Modèle que le fournisseur Gaia retient parmi ceux qu’un service IA déclare disponibles pour une connexion donnée. Le même identifiant de modèle accessible par deux connexions constitue deux choix distincts.

**Route IA** : Affectation, dans un espace d’entreprise, d’un modèle préenregistré précis à un usage : chat, condensation du contexte ou mémoire persistante. Son nom local et ses tarifs d’entrée et de sortie sont propres à l’affectation ; sa configuration ne vaut pas qualification pour le pilote.

**Crédit IA** : Unité représentant uniquement le coût des tokens d’inférence, pondéré selon le modèle utilisé ; les frais techniques sans inférence en sont exclus. Le débit est fractionnaire, calculé en microcrédits exacts (10⁻⁶ crédit) à partir des tarifs en crédits par million de tokens propres à chaque affectation, sans arrondi supérieur par appel. Les administrateurs d’entreprise voient les montants en crédits, tandis que les employés voient uniquement un pourcentage de leur limite individuelle lorsqu’une limite leur est fixée.
_Avoid_ : Token comme unité affichée à l’utilisateur ; crédit comme compteur de tous les frais techniques.

**Enveloppe mensuelle** : Quantité de crédits IA disponible pour une entreprise au titre de son abonnement, partagée par défaut entre tous les membres de l’entreprise et renouvelée chaque mois sans report des crédits inutilisés. Sa limite est modifiable par le super administrateur.

**Limite individuelle** : Plafond mensuel optionnel et non réservé fixé par l’administrateur d’entreprise pour un membre sur l’enveloppe mensuelle partagée, permanent d’un cycle à l’autre jusqu’à modification ou retrait.
_Avoid_ : Budget réservé ; part exclusive retirée de l’enveloppe commune.

**Mode de déploiement** : Fonctionnement local chez le client avec modèles locaux, ou hébergé avec modèles accessibles par API.

**Conversation** : Échange privé entre un utilisateur et le chat Gaia, avec son historique et ses pièces jointes. Elle est distincte des mémoires persistantes et n’est pas partagée entre utilisateurs.

**Variante de conversation** : Chemin alternatif issu de la modification d’un message ou de la régénération d’une réponse, conservé à côté du chemin précédent. La conversation se poursuit sur le chemin sélectionné, sans mélange des variantes.

**Contexte de conversation** : Informations mobilisées par le chat pour répondre dans une conversation. Il est distinct de l’historique conservé et des mémoires persistantes ; sa condensation ne constitue pas une nouvelle mémoire.

**Pièce jointe de conversation** : Fichier privé fourni au chat et réutilisable dans cette conversation. Les informations tirées de sa consultation peuvent enrichir la mémoire utilisateur ; le fichier ne devient pas une ressource commune à l’entreprise.

**Mémoire utilisateur** : Informations persistantes propres à un utilisateur, enrichies et actualisées automatiquement au fil des échanges et des consultations de sources : préférences, contexte et connaissances. Elle est consultable, corrigeable et supprimable par l’utilisateur, et peut oublier les informations devenues inutiles.

**Souvenir épinglé** : Information de la mémoire utilisateur protégée de l’oubli automatique par son utilisateur. L’épinglage n’empêche pas sa suppression explicite ni celle liée au départ de l’utilisateur.

**Mémoire entreprise** : Informations et consignes communes publiées sous contrôle de l’administrateur, lisibles par tous les utilisateurs de l’entreprise au pilote. Elle est distincte des fichiers externes et n’est pas alimentée automatiquement par les conversations privées.

**Source de connaissances** : Document ou ressource que l’assistant peut consulter pour fonder une réponse et dont il peut tirer des informations à mémoriser. La source originale et les informations mémorisées restent distinctes.

**Avis d’utilisateur** : Message libre qu’un utilisateur adresse au fournisseur Gaia depuis l’application pendant le pilote : un problème, une idée ou une remarque. Il n’est lu que par le fournisseur Gaia ; il est distinct d’une conversation et des avis de crédits.
_Avoid_ : Retour, feedback.

**Assistant généraliste** : Interlocuteur du chat capable de traiter des demandes variées sans spécialisation métier ni sélection d’un assistant dédié.

**Assistant spécialisé** : Employé IA dédié à un périmètre particulier, avec lequel l’utilisateur peut converser et qui peut prendre des actions en autonomie dans son périmètre autorisé. Il ne se réduit pas à une configuration de prompt du chat.
_Avoid_ : Assistant préconfiguré lorsque le terme désigne seulement un mode du chat.

**Automatisation** : Exécution d’un travail sans demande conversationnelle immédiate de l’utilisateur. Elle est distincte de la spécialisation d’un assistant et de l’interface d’un module métier.

**Module métier** : Fonctionnalité intégrée disposant de son interface et de ses actions, également utilisable depuis la conversation. Un module n’est pas simplement un agent muni d’un prompt.

**Charte documentaire** : Identité visuelle commune appliquée aux documents d’une entreprise : logo, couleurs, typographies et règles de mise en page. Elle est distincte des modèles de documents qui la respectent.

**Autorisation designer** : Droit de définir et publier la charte documentaire de l’entreprise, également détenu par l’administrateur d’entreprise. Elle ne constitue pas un niveau d’usage.

**Modèle de document** : Structure de document adaptée à un usage, publiée par un administrateur ou un titulaire de l’autorisation designer et sélectionnable par les utilisateurs. Le contenu est personnalisable, dans le respect de la charte documentaire.

**Messagerie d’origine** : Service de courrier connecté à Gaia, dans lequel restent les emails et les brouillons, et où l’utilisateur les édite manuellement et effectue les envois. Elle est distincte du chat Gaia, qui permet de consulter et de demander des actions autorisées sur ces emails.

**Cliquet** : Contrôle qui refuse tout écart de design que `main` ne connaît pas.

**Écart hérité** : Écart de design déjà connu, qui réapparaît sur un nouvel écran ou un nouvel état.
