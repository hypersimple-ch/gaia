import { reissueStatuses, slugPattern } from './workspaces.ts';
import type { Workspace } from './workspaces.ts';

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escape(text: string) {
  return text.replace(/[&<>"']/g, (match) => escapes[match]);
}

export function page(title: string, body: string, notice?: string) {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)} · Gaia</title>
<style>
  :root { color-scheme: light; font: 100%/1.5 system-ui, sans-serif; color: #1c2523; background: #f4f7f5; }
  body { margin: 0; }
  main { box-sizing: border-box; max-width: 54rem; margin-inline: auto; padding: clamp(1rem, 4vw, 2.5rem); }
  h1, h2, h3, p { margin-block: 0 .65rem; }
  h1 { line-height: 1.15; }
  section, article { background: white; padding: 1.25rem; margin-block: 1rem; border: 1px solid #c8d4cf; border-radius: .85rem; }
  article { overflow-wrap: anywhere; }
  a { color: #174b39; }
  form { max-width: 32rem; }
  fieldset { min-inline-size: 0; margin: 1rem 0; padding: 0; border: 0; }
  legend { font-weight: 700; margin-block-end: .5rem; }
  label { display: grid; gap: .25rem; margin-block-end: .9rem; }
  input, button { box-sizing: border-box; min-block-size: 3rem; font: inherit; padding: .5rem .75rem; border-radius: .5rem; }
  input { inline-size: 100%; border: 1px solid #66746d; }
  button { background: #244c3d; border: 1px solid #244c3d; color: white; font-weight: 600; cursor: pointer; }
  :focus-visible { outline: 3px solid #0d6448; outline-offset: 3px; }
  .kicker { color: #3e6556; letter-spacing: .06em; font-weight: 700; text-transform: uppercase; }
  .notice { border-inline-start: 4px solid #a42929; background: #fff0ee; padding: .75rem; }
  .mutations form, .mutations details { margin-block-start: .75rem; }
</style></head>
<body><main><header><p class="kicker">Gaia · Exploitation</p><h1>${escape(title)}</h1></header>
${notice ? `<p class="notice" role="alert" tabindex="-1" autofocus>${escape(notice)}</p>` : ''}${body}</main></body></html>`;
}

function csrfInput(token: string) {
  return `<input type="hidden" name="csrf" value="${escape(token)}">`;
}

export function login(notice?: string) {
  return page('Console fournisseur', `
<section aria-labelledby="login-title"><h2 id="login-title">Connexion fournisseur</h2>
<form action="/login" method="post" aria-labelledby="login-title">
  <label for="login-email">Adresse e-mail<input id="login-email" name="email" type="email" autocomplete="username" spellcheck="false" maxlength="254" required></label>
  <label for="login-password">Mot de passe<input id="login-password" name="password" type="password" autocomplete="current-password" maxlength="512" enterkeyhint="done" required></label>
  <button type="submit">Se connecter</button>
</form></section>`, notice);
}

const statusLabel: Record<Workspace['status'], string> = {
  deploying: 'Déploiement en cours. Cette étape peut prendre plusieurs minutes.',
  deployment_uncertain: 'Déploiement non confirmé. Vérifiez son état dans l’outil d’exploitation avant de reprendre.',
  issuing: 'Préparation de l’invitation en cours.',
  invitation_pending: 'Invitation non confirmée. Reprenez cette étape sans redéployer l’espace.',
  invitation_blocked: 'L’instance refuse la reprise : invitation déjà acceptée, expirée ou différente. Aucun nouveau lien n’a été créé par la console.',
  ready: 'Invitation prête à transmettre.',
  complete: 'Transmission confirmée. Le lien n’est plus conservé dans la console.',
  expired: 'Le lien d’invitation a expiré.',
  reissuing: 'Renouvellement de l’invitation en cours.',
  reissue_uncertain: 'Renouvellement non confirmé. Le lien précédent n’est plus affiché. Vous pouvez demander explicitement un autre lien.',
  invitation_closed: 'L’instance refuse le renouvellement : la première invitation a déjà été utilisée ou n’existe pas.',
};

function workspaceCard(workspace: Workspace, csrf: string) {
  const { name, origin, slug, status } = workspace;
  const action = `/workspaces/${encodeURIComponent(slug)}`;
  const recovery = `<details><summary>${status === 'deployment_uncertain' ? 'Renseigner le déploiement vérifié' : 'Corriger le secret de provisionnement'}</summary>
<form action="${action}/recover" method="post" aria-label="Renseigner le déploiement vérifié : ${escape(name)}">
  ${csrf}${origin ? '' : `<label for="origin-${slug}">Origine HTTPS confirmée (sans barre oblique finale)<input id="origin-${slug}" name="origin" type="url" maxlength="512" required></label>`}
  <label for="secret-${slug}">Secret de provisionnement<input id="secret-${slug}" name="provisionSecret" type="password" autocomplete="off" maxlength="512" required></label>
  <button type="submit">Reprendre sur l’instance vérifiée</button>
</form></details>`;
  return `<article id="espace-${escape(slug)}"><h3>${escape(name)}</h3>
<p>${escape(slug)}${origin ? ` · ${escape(origin)}` : ''}</p><p>${statusLabel[status]}</p>
<div class="mutations">
${status === 'ready' ? `<form action="${action}/handoff" method="post" aria-label="Transmission : ${escape(name)}">${csrf}<button type="submit">Afficher le lien d’invitation</button></form>` : ''}
${status === 'invitation_pending' ? `<form action="${action}/resume" method="post" aria-label="Reprendre l’invitation : ${escape(name)}">${csrf}<button type="submit">Reprendre l’invitation</button></form>${recovery}` : ''}
${status === 'deployment_uncertain' ? recovery : ''}
${reissueStatuses.includes(status) ? `<details><summary>Renouveler la première invitation</summary>
<p>Le lien précédent sera invalidé. L’adresse du premier administrateur ne change pas.</p>
<form action="${action}/reissue" method="post" aria-label="Renouveler la première invitation : ${escape(name)}">
  ${csrf}
  <button type="submit">Renouveler le lien</button>
</form></details>` : ''}
</div></article>`;
}

export function dashboard(workspaces: Workspace[], token: string, notice?: string) {
  const csrf = csrfInput(token);
  return page('Console fournisseur', `
<form action="/logout" method="post" aria-label="Déconnexion">${csrf}<button type="submit">Se déconnecter</button></form>
<section aria-labelledby="create-title"><h2 id="create-title">Nouvel espace</h2>
<p>Tous les champs sont obligatoires sauf le logo.</p>
<form action="/workspaces" method="post" aria-labelledby="create-title">
  ${csrf}
  <label for="workspace-slug">Identifiant de l’espace <small>1 à 30 caractères : lettres minuscules, chiffres et tirets. Commencez par une lettre.</small><input id="workspace-slug" name="slug" pattern="${slugPattern}" maxlength="30" autocapitalize="none" spellcheck="false" required></label>
  <fieldset><legend>Apparence</legend>
    <label for="workspace-name">Nom de l’entreprise<input id="workspace-name" name="name" maxlength="100" required></label>
    <label for="workspace-logo">Logo (facultatif) <small>Une URL HTTPS ou un chemin de l’espace, par exemple /gaia.svg.</small><input id="workspace-logo" name="logoUrl" maxlength="2048" spellcheck="false" autocapitalize="none"></label>
    <label for="workspace-color">Couleur principale <small>Format #RRGGBB.</small><input id="workspace-color" name="color" value="#24624D" pattern="#[0-9A-Fa-f]{6}" maxlength="7" spellcheck="false" required></label>
    <label for="workspace-radius">Rayon des angles (px)<input id="workspace-radius" name="radius" type="number" min="0" max="48" step="1" value="12" required></label>
  </fieldset>
  <label for="workspace-email">Adresse e-mail du premier administrateur<input id="workspace-email" name="email" type="email" autocomplete="off" maxlength="254" spellcheck="false" required></label>
  <button type="submit">Créer l’espace</button>
</form></section>
<section aria-labelledby="inventory-title"><h2 id="inventory-title">Inventaire</h2>
<p><a href="/?suivi=${Date.now()}#inventory-title">Actualiser le suivi</a></p>
${workspaces.length ? workspaces.map((workspace) => workspaceCard(workspace, csrf)).join('') : '<p>Aucun espace provisionné.</p>'}</section>`, notice);
}

export function handoffPage(slug: string, token: string, handoff: { email: string; invitationUrl: string }) {
  return page('Transmission de l’invitation', `
<section aria-labelledby="handoff-title"><h2 id="handoff-title">Invitation nominative</h2>
<p>Transmettez ce lien en privé à <strong>${escape(handoff.email)}</strong>. Il est à usage unique. Confirmez la transmission une fois le lien envoyé : la console cessera de le conserver, sans révoquer l’invitation.</p>
<label for="handoff-link">Lien d’invitation<input id="handoff-link" name="invitationUrl" value="${escape(handoff.invitationUrl)}" readonly></label>
<form action="/workspaces/${encodeURIComponent(slug)}/acknowledge" method="post" aria-labelledby="handoff-title">
  ${csrfInput(token)}<button type="submit">Confirmer la transmission</button>
</form></section>
<p><a href="/#espace-${encodeURIComponent(slug)}">Retour à l’inventaire</a></p>`);
}
