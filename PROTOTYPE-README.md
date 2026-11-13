# Prototype jetable — Navigation et chat

**Décision : B retenu**, sections et conversations à gauche, pour les repères familiers de ChatGPT, Claude et Gemini. B est le défaut ; A reste capturé pour comparaison. Le porteur a validé l’organisation et les grands parcours, sans blocage structurel restant. Les détails visuels et contrôles ne sont pas figés ; l’exemple du slider n’était pas une préférence. Ce fichier n’est pas le pilote de production. [Résolution et limites de validation](https://github.com/hypersimple-ch/hyperdesk/issues/15#issuecomment-6859545856).

## Ouvrir

Depuis ce dossier :

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

- http://127.0.0.1:8765/navigation-prototype.html — B par défaut
- http://127.0.0.1:8765/navigation-prototype.html?variant=A — comparaison historique
- http://127.0.0.1:8765/navigation-prototype.html?variant=B — choix retenu

Ou ouvrir le fichier directement. Aucun paquet, compte, API, stockage ni appel externe. Les flèches du bandeau et les touches gauche/droite changent A/B sans perdre le parcours ; les touches ne sont pas interceptées dans les champs éditables. Recharger ou Réinitialiser remet les données à zéro et conserve la variante de l’URL.

## Chat libre à essayer

Écrire dans le compositeur, puis **Envoyer** ou **Entrée**. **Maj+Entrée** ajoute une ligne ; la composition IME n’envoie pas. Une saisie vide ne fait rien. Il n’y a plus de boutons de scénarios.

Ce chat **n’utilise aucune IA réelle** : quelques intentions françaises sont reconnues localement, avec des réponses et données fixes. Il ne comprend pas toutes les formulations et ne lit aucun fichier réel. Une demande non reconnue reçoit un refus explicite, sans effet. Le PILOT de production devra employer le véritable harness de modèle ; ce prototype ne l’implémente pas.

Exemples à saisir :

1. `Bonjour, aide-moi à organiser mon travail` : réponse générique annoncée comme simulée.
2. `Crée un document pour Atelier du Lac` : aperçu d’une proposition fictive fixe, à adapter dans les champs modèle, nom, dossier et contenu. Confirmer crée seulement une référence locale `SIM-DOC-*`. Annuler ne crée rien.
3. `Compare les documents fictifs` ou `Inspecte le devis PDF` : données fictives décembre/janvier, limites de lecture visibles. Avec **Modèle texte**, lecture bloquée sans remplacement silencieux.
4. `Que sais-tu de mes préférences ?` : inspecter **Contexte transmis**. Désactiver la mémoire personnelle et recommencer : seuls les éléments entreprise restent transmis. Corriger/épingler/supprimer un souvenir dans Mémoire ; le retraitement simulé ne le recrée pas.
5. `Lis le mail de Camille` ; `Recherche dans Gmail "novembre"` ; `Lis les mails` : lecture des seuls messages locaux, avec identifiants, dossier et libellés. Aucun accès Gmail réel.
6. `Prépare un brouillon pour Camille` : aperçu fixe d’une demande de date, destinataire et objet visibles, confirmation obligatoire. Brouillon non envoyé, édition et envoi éventuel dans Gmail uniquement.
7. `Archive le mail de Camille`, `Mets le mail de Camille à la corbeille`, `Restaure le mail de Camille`, `Ajoute le libellé "Projet Lac" au mail de Camille` : proposer, vérifier la cible, confirmer ou annuler. Chaque demande exige sa propre confirmation. Sans cible unique, demander de préciser ; les deux cibles sont Camille / `SIM-MAIL-2` et newsletter partenaire / `SIM-MAIL-1`.
8. `Envoie le mail de Camille`, `Transfère le mail de Camille`, `Supprime définitivement le mail de Camille`, `Archive automatiquement les prochains mails`, `Modifie le mail de Camille` : refus, aucun effet. Pas d’autonomie, de consignes futures ou de supervision e-mail. Aucun module e-mail séparé ni interrupteur fournisseur associé.
9. `Calcule la météo de demain` : fallback explicite non pris en charge, pas une fausse réponse intelligente.

Une nouvelle demande remplace l’aperçu non confirmé, sans appliquer l’ancienne proposition. Changer de conversation l’abandonne aussi. Les conversations et réponses restent consultables en naviguant entre sections. Le compte Google personnel reste accessible via **Connexions privées** ; sa déconnexion ou la désactivation fournisseur du connecteur bloque les lectures et mutations Gmail/Drive. La désactivation du module documentaire ne bloque pas Gmail.

## Autres parcours conservés

- Designer : modifier/enregistrer charte et modèle, tester Arial (compatible) ou Police Introuvable (blocage), inspecter l’essai fictif, publier explicitement. Aucun vrai test Google Docs.
- Administration : invitations nominatives 14 jours, renvoi invalidant l’ancien lien, annulation, droit designer ; dernier administrateur protégé ; départ avec nom exact. Budgets : motif, aperçu présent/futur, consommation protégée, enveloppes respectées, ponctuel distinct du récurrent. Mémoire entreprise : brouillon, aperçu audience, publication explicite. Journal secondaire sans contenus privés.
- Fournisseur : console séparée, apparence, connecteur Google Workspace et module documentaire, hausse immédiate/baisse future proportionnelle de l’enveloppe ; impersonation marquée, droits représentés et sortie explicite.

Les personas et l’inspecteur d’état sont des outils de laboratoire hors produit. Le même jeu de conversation/mémoire/Gmail est partagé entre personas de démonstration : aucune isolation multi-utilisateur démontrée. Les garanties mémoire, confidentialité, coûts, délais de purge et intégrations ne sont pas prouvés.

## Interface publique de smoke à adapter

`window.demo.state` donne la référence d’état courant ; `demo.act(action, ...args)` exécute et rerend ; `demo.render()` rerend ; `demo.search(texte)` filtre l’historique. Pour soumettre, affecter **composer.value**, puis appeler `submit` (ou déclencher le formulaire). Affecter seulement `state.draft` ne remplace pas la valeur du champ déjà rendu.

```js
demo.act('reset');
const submit = text => {
  document.getElementById('composer').value = text;
  demo.act('submit');
};
submit('Crée un document pour Atelier du Lac');
// Rien dans state.created avant confirmation.
// Champs : previewModel, previewName, previewFolder, previewContent
demo.act('confirmDocument');
// state.created : SIM-DOC-1, contenu, modèle, dossier, statut

demo.act('personal', false);
submit('Que sais-tu de mes préférences ?');
// Dernière réponse : personal === false, memories = entreprise uniquement.

submit('Lis le mail de Camille');
submit('Archive le mail de Camille');
// state.preview.kind === 'gmail', operation === 'archive'
// state.gmail.items[1].folder === 'Réception' avant confirmation.
demo.act('cancelPreview'); // aucun changement
submit('Archive le mail de Camille');
demo.act('confirmGmail'); // folder === 'Archives', history confirmé
submit('Prépare un brouillon pour Camille');
demo.act('confirmGmail'); // state.gmail.drafts[0], jamais envoyé
// Autres mutations : trash, restore, label ; même action confirmGmail.
// État : gmail.items [{id,from,subject,body,folder,labels}], drafts, history.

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
// previewBudget puis confirmBudget ; state.budgetPreview avant validation
// enterpriseNew ; enterpriseText, enterpriseCategory ; enterprisePreview, enterprisePublish

demo.act('persona', 'supplier');
// companyName, companyLogo, companyColor, companyRadius puis appearance
// capability('docs', false), capability('connector', false)
// supplierEnvelope (champ) puis supplierEnvelope (action)
// impersonationIdentity [employee|designer|admin], impersonationReason puis impersonate
// exitImpersonation ; state.supplierLogs
```

L’ancien smoke jsdom doit remplacer les appels `scenario(document|answer|sources|mail)` par saisie + `submit`, et remplacer les assertions `state.mail` / `company.mail`, `confirmMail`, les scénarios activation/arrivée/pause/conflit/consignes par lecture Gmail et mutations proposées/confirmées/annulées via `state.gmail` / `confirmGmail`. Ces anciens handlers sont supprimés, sans alias. Le défaut attendu est maintenant B ; `?variant=A` reste explicite. Les actions mémoire, conversation, designer, admin, fournisseur et les champs listés ci-dessus restent disponibles.

À exercer aussi : soumission par clic et clavier, Maj+Entrée et IME, vide, fallback inconnu, toutes les mutations Gmail et refus, connexion coupée, connecteur coupé, module documentaire coupé sans couper Gmail, conservation de conversation, A/B par URL et flèches avec protection des champs éditables. Les dialogues natifs `confirm`/`prompt` servent aux suppressions/renommages/corrections : les remplacer dans un smoke DOM. Données et dates fixes au 13 novembre 2026.

Révision exercée avec jsdom sur A et B : saisie libre et soumission par clic, création documentaire après confirmation, lecture Gmail et archivage après confirmation sans effet avant validation, refus d’envoi/suppression définitive/traitement automatique, mode sans mémoire personnelle, conservation de conversation, protection du dernier administrateur et sortie d’impersonation. Ces preuves portent sur la simulation uniquement. Revue visuelle laissée à l’utilisateur ; aucune intégration réelle exercée.

Sources : `GLOSSARY.md` local ; décisions produit sur conversations, mémoires, Gmail, documents, administration et crédits. [Décision de navigation](https://github.com/hypersimple-ch/hyperdesk/issues/15). Branche de capture : `prototype/navigation-20261113`.
