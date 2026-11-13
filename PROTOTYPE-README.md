# Prototype jetable — Éprouver les parcours du produit par un prototype

Question : les sections restent-elles plus compréhensibles en haut (A), ou avec les conversations à gauche (B) ? Les parcours sont identiques. Aucun choix n’est validé par ce prototype.

## Ouvrir

Depuis le dossier contenant ce fichier :

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

- http://127.0.0.1:8765/navigation-prototype.html?variant=A
- http://127.0.0.1:8765/navigation-prototype.html?variant=B

Le fichier peut aussi être ouvert directement. Aucun paquet, API, stockage ou compte externe. Les flèches du bandeau et les touches gauche/droite changent A/B sans perdre le parcours ; les touches ne sont pas interceptées dans les champs éditables. Recharger réinitialise les données, mais conserve le paramètre de navigation. Le bouton Réinitialiser fait de même.

## Parcours fictifs

1. Employé : saisir une demande puis cliquer sur **Préparer un document** (scénario, pas IA réelle). Contrôler/modifier modèle, nom, dossier et contenu ; confirmer. La référence `SIM-DOC-*` ne désigne aucun vrai fichier. Ouvrir Mémoire puis revenir au Chat : conversation conservée.
2. Inspecter les souvenirs transmis sous une réponse. Désactiver la mémoire près du champ de saisie, déclencher **Réponse avec souvenirs**, constater que les obligations entreprise restent transmises. Corriger/épingler/supprimer un souvenir ; simuler le retraitement des anciennes sources.
3. Gestion d’e-mail : activer explicitement les nouveaux emails, autoriser ou non la corbeille, simuler une arrivée, pause, décision ponctuelle. Annuler l’archivage et choisir une alternative. Le brouillon initial a un conflit volontaire : son annulation ne réussit pas. Valider séparément une consigne future modifiable/supprimable. Ni ces actions ni le chat ne permettent un envoi.
4. Designer : modifier/enregistrer la charte et le modèle, tester avec Arial (compatible) ou Police Introuvable (blocage), inspecter l’essai fictif, publier explicitement. Aucun vrai essai Google Docs n’a lieu.
5. Administration : invitations nominatives 14 jours avec renvoi invalidant l’ancien lien, annulation et droit designer ; protection du dernier administrateur ; départ avec nom exact. Budgets réservés : motif, aperçu présent/futur, consommé protégé, enveloppes respectées, ponctuel distinct du récurrent. Mémoire entreprise : brouillon, aperçu audience, publication explicite ; l’entrée active reste inchangée avant publication. Journal administratif secondaire sans activité documentaire privée.
6. Fournisseur : console séparée, apparence, capacités, hausse immédiate/baisse future proportionnelle de l’enveloppe ; impersonation marquée et sortie explicite. Les droits représentés suivent les droits du membre. Un membre parti n’a plus de surface produit.

Les personas sont une commande de laboratoire **hors produit**, pas une fonction de changement d’identité du client. Le jeu de conversation/mémoire reste le même jeu démonstratif lors du changement de persona ; ce n’est pas une démonstration d’isolation multi-utilisateur. Le panneau d’état complet est lui aussi hors produit. La confidentialité, les délais de purge, les garanties mémoire, les coûts, les capacités de lecture et les intégrations ne sont pas démontrés techniquement.

## Interface publique de smoke

`window.demo.state` donne l’état courant (lecture de référence), `window.demo.act(action, ...arguments)` exécute et rerend, `window.demo.render()` rerend, `window.demo.search(texte)` filtre l’historique. Les identifiants de champs ci-dessous sont stables ; affecter `.value`, puis appeler l’action correspondante. Les actions ne sont pas une API sécurisée de production.

```js
demo.act('reset');
demo.act('scenario', 'document');
// Champs : previewModel, previewName, previewFolder, previewContent
demo.act('confirmDocument');
demo.state.created; // référence SIM-DOC-1, contenu, modèle, dossier, statut

demo.act('personal', false);
demo.act('scenario', 'answer');
demo.state.conversations[0].messages.at(-1).memories;

demo.act('section', 'Gestion d’e-mail');
demo.act('mailToggle');
demo.act('incoming');
demo.act('mailUndo', 3); // conflit déterministe
demo.act('mailUndo', 1); // succès, puis alternatives
// mailAlternative(1, 'Inchangé') ; ruleDraft puis saveRule

demo.act('persona', 'designer');
demo.act('section', 'Documents');
// font, docColor, templateName, templateBody
// saveTemplate, incompatible, testTemplate, publishTemplate

demo.act('persona', 'admin');
demo.act('section', 'Administration');
// toggleAdmin(0) : refus dernier admin ; departure(2), departureName, confirmDeparture
// inviteEmail, inviteAdmin, inviteDesigner puis invite
// resendInvite(0), cancelInvite(0), inviteRights(0)
// budgetMember, budgetType [recurring|oneoff|future], budgetAmount, budgetReason
// previewBudget puis confirmBudget ; résultat state.budgetPreview avant validation
// enterpriseNew ; enterpriseText, enterpriseCategory ; enterprisePreview, enterprisePublish

demo.act('persona', 'supplier');
// companyName, companyLogo, companyColor, companyRadius puis appearance
// capability('docs', false), supplierEnvelope puis supplierEnvelope (action)
// impersonationIdentity [employee|designer|admin], impersonationReason puis impersonate
// exitImpersonation ; traces dans state.supplierLogs
```

Les dialogues natifs `confirm`/`prompt` servent à suppression, renommage et corrections ; les remplacer dans un environnement DOM de smoke. Les données et dates sont fixes au 13 novembre 2026.

Vérification : smoke interactif exécuté avec jsdom sur les deux variantes : confirmation documentaire, conservation de conversation, mémoire personnelle désactivée et obligations maintenues, conflit d’annulation email, absence de consigne implicite, dernier administrateur protégé, invalidation d’invitation, protection du budget consommé, publication explicite et sortie d’impersonation. Navigation par clic/clavier, paramètre URL, protection des champs éditables et blocage de modèle incompatible également exercés. Aucun essai visuel navigateur ni service réel.

Sources : `GLOSSARY.md` local ; résolutions de la carte produit sur conversations, mémoires, emails, documents, administration et crédits. [Décision à éprouver](https://github.com/hypersimple-ch/hyperdesk/issues/15). Branche de capture : `prototype/navigation-20261113`.
