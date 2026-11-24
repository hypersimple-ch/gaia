# Gaia — proposition de style pour le pilote

Ce dossier répond à « à quoi pourrait ressembler Gaia ? ». Il propose un thème Gaia par défaut, pas une identité imposée à toutes les entreprises ni une nouvelle spécification. Dès [#29](https://github.com/hypersimple-ch/gaia/issues/29), le fournisseur règle **le nom, le logo, la couleur et le rayon d’arrondi** de chaque espace. Appliquer ces réglages aux écrans réels ; la mention « personnalisation plus tard » de la note d’origine ne fait pas foi. L’apparence de l’application est distincte de la charte des documents produits.

## Par où commencer

- **Style** : [note de Gilbert pour Mateo, § 3–4](interface/pour-mateo-2026-11-24.md). Geist pour le texte, Outfit pour les titres ; fond clair, couleur d’accent réservée aux actions, erreurs reconnaissables sans dépendre de la couleur. Les valeurs et arrondis illustrent le thème par défaut. Vérifier les noms de variables contre la version de HeroUI utilisée.
- **Assets** : [logo horizontal](brand/logo/kit/gaia-logo-horizontal.svg), [variantes et règles d’usage](brand/logo/kit/regles-usage.md), [icônes web](brand/logo/kit/web/), [polices WOFF2 et licences OFL à conserver](brand/polices/). Le kit est une proposition de marque, non une validation par les associés.
- **Écrans** : télécharger le dossier puis ouvrir localement les HTML du [tour 9](interface/tour-9-2026-11-24/). Commencer par la connexion et ses états pour #29 ; par le chat vide et les états de génération pour #33. Les pages d’administration illustrent utilisateurs, crédits et mémoire d’entreprise. Certaines animations dépendent d’Internet.
- **Recette visuelle** : [cas difficiles](interface/essais-pire-cas-2026-11-24/LISEZ-MOI.md) et démonstrateurs du [chat](interface/essais-pire-cas-2026-11-24/chat-tour-9.html) et des [crédits](interface/essais-pire-cas-2026-11-24/credits-tour-9.html). Basculer les données pour comparer listes vides, libellés longs et grandes listes.

## Autorité et limites

La [spec pilote](https://github.com/hypersimple-ch/gaia/issues/28) et le ticket de réalisation font foi. La [navigation B](https://github.com/hypersimple-ch/gaia/issues/15#issuecomment-6859545856) fixe l’organisation, pas les pixels. Les maquettes sont statiques : ne pas copier leur CSS comme bibliothèque, transformer les `???` en valeurs produit, ni implémenter tous les contrôles d’une planche dans un seul ticket. Les petits écrans (< 900 px pour le chat et l’administration) et le mode sombre ne sont pas dessinés.

Sélection du ZIP `gaia-interface-pour-mateo-2026-11-24.zip`. Les sources d’origine sont conservées telles quelles ; leurs renvois aux anciens tours, aux exports PNG et aux fichiers de construction ne font pas partie de cette sélection.
