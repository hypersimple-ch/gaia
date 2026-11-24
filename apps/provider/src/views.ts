import type { Branding } from '@gaia/provisioning';
import { canEditBranding, reissueStatuses, slugPattern } from './workspaces.ts';
import type { Workspace } from './workspaces.ts';

const escapes: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escape(text: string) {
  return text.replace(/[&<>"']/g, (match) => escapes[match]);
}

const iconPaths = {
  alert: 'M12 4l9 16H3zM12 10v4.5M12 17.5h.01',
  back: 'M15 6l-6 6 6 6',
  building: 'M4 20h16M6 20V7l6-3 6 3v13M10 20v-4h4v4M10 10h.01M14 10h.01',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  chevron: 'M6 9l6 6 6-6',
  lock: 'M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3',
  logout: 'M10 5H5v14h5M9 12h11m-4-4 4 4-4 4',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7',
};

function icon(name: keyof typeof iconPaths) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${iconPaths[name]}"/></svg>`;
}

const logo = '<img class="logo" src="/assets/gaia.svg" width="600" height="256" alt="Gaia">';

function document(title: string, layout: 'auth' | 'admin', body: string) {
  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(title)} · Gaia</title>
  <link rel="stylesheet" href="/assets/console.css">
</head>
<body class="${layout}">${body}</body>
</html>`;
}

function alert(notice?: string) {
  return notice ? `<p class="notice" role="alert" tabindex="-1" autofocus>${icon('alert')}${escape(notice)}</p>` : '';
}

function centeredPage(title: string, card: string) {
  return document(title, 'auth', `<main class="auth-stack">${logo}<div class="auth-card">${card}</div></main>`);
}

export function page(title: string, body: string, notice?: string) {
  return centeredPage(title, `<div class="error-content"><h1>${escape(title)}</h1>${alert(notice)}${body}</div>`);
}

function csrfInput(token: string) {
  return `<input type="hidden" name="csrf" value="${escape(token)}">`;
}

export function login(notice?: string) {
  const title = 'Connexion fournisseur';
  return centeredPage(title, `
<h1 id="login-title">${title}</h1>
<p class="auth-subtitle">Console de gestion des espaces Gaia</p>
${alert(notice)}
<form action="/login" method="post" class="form-stack" aria-labelledby="login-title">
  <div class="field">
    <label for="login-email">Adresse e-mail</label>
    <input id="login-email" name="email" type="email" autocomplete="username" enterkeyhint="next" spellcheck="false" maxlength="254" required>
  </div>
  <div class="field">
    <label for="login-password">Mot de passe</label>
    <input id="login-password" name="password" type="password" autocomplete="current-password" maxlength="512" enterkeyhint="done" required>
  </div>
  <button type="submit" class="control primary">Se connecter</button>
</form>
<p class="auth-footer">${icon('lock')}Accès réservé à l’équipe d’exploitation.</p>`);
}

type WorkspaceStatus = {
  label: string;
  detail: string;
  tone?: 'warning' | 'danger' | 'complete';
};

const workspaceStatuses: Record<Workspace['status'], WorkspaceStatus> = {
  deploying: { label: 'Déploiement en cours', detail: 'Cette étape peut prendre plusieurs minutes.' },
  deployment_uncertain: { label: 'Déploiement non confirmé', detail: 'Vérifiez son état dans l’outil d’exploitation avant de reprendre.', tone: 'danger' },
  issuing: { label: 'Préparation de l’invitation', detail: 'Cette étape est en cours.' },
  invitation_pending: { label: 'Invitation non confirmée', detail: 'Reprenez cette étape sans redéployer l’espace.', tone: 'danger' },
  invitation_blocked: { label: 'Reprise refusée', detail: 'L’instance refuse la reprise : invitation déjà acceptée, expirée ou différente. Aucun nouveau lien n’a été créé par la console.', tone: 'danger' },
  ready: { label: 'Invitation prête', detail: 'Transmettez le lien en privé au premier administrateur.' },
  complete: { label: 'Transmission confirmée', detail: 'Le lien n’est plus conservé dans la console.', tone: 'complete' },
  expired: { label: 'Invitation expirée', detail: 'Vous pouvez renouveler la première invitation.', tone: 'warning' },
  reissuing: { label: 'Renouvellement en cours', detail: 'Un nouveau lien est en préparation.' },
  reissue_uncertain: { label: 'Renouvellement non confirmé', detail: 'Le lien précédent n’est plus affiché. Vous pouvez renouveler le lien ou soumettre à nouveau l’adresse corrigée.', tone: 'danger' },
  invitation_closed: { label: 'Renouvellement refusé', detail: 'L’instance refuse le renouvellement : la première invitation a déjà été utilisée ou n’existe pas.', tone: 'danger' },
};

function workspaceRow(workspace: Workspace, csrf: string) {
  const { name, origin, slug, status } = workspace;
  const id = escape(slug);
  const escapedName = escape(name);
  const action = `/workspaces/${encodeURIComponent(slug)}`;
  const recoveryLabel = status === 'deployment_uncertain' ? 'Renseigner le déploiement vérifié' : 'Corriger le secret de provisionnement';
  const recovery = status === 'invitation_pending' || status === 'deployment_uncertain'
    ? `<details class="disclosure">
  <summary class="control secondary">${icon('chevron')}${recoveryLabel}</summary>
  <form action="${action}/recover" method="post" class="form-stack disclosure-body" aria-label="${recoveryLabel} : ${escapedName}">
    ${csrf}
    ${origin ? '' : `<div class="field">
      <label for="origin-${id}">Origine HTTPS confirmée (sans barre oblique finale)</label>
      <input id="origin-${id}" name="origin" type="url" maxlength="512" required>
    </div>`}
    <div class="field">
      <label for="secret-${id}">Secret de provisionnement</label>
      <input id="secret-${id}" name="provisionSecret" type="password" autocomplete="off" maxlength="512" required>
    </div>
    <button type="submit" class="control primary">Reprendre sur l’instance vérifiée</button>
  </form>
</details>`
    : '';
  const handoff = status === 'ready'
    ? `<form action="${action}/handoff" method="post" aria-label="Transmission : ${escapedName}">${csrf}<button type="submit" class="control primary">Afficher le lien d’invitation</button></form>`
    : '';
  const resume = status === 'invitation_pending'
    ? `<form action="${action}/resume" method="post" aria-label="Reprendre l’invitation : ${escapedName}">${csrf}<button type="submit" class="control primary">Reprendre l’invitation</button></form>`
    : '';
  const reissue = reissueStatuses.includes(status)
    ? `<details class="disclosure">
  <summary class="control secondary">${icon('chevron')}Renouveler la première invitation</summary>
  <form action="${action}/reissue" method="post" class="form-stack disclosure-body" aria-label="Renouveler la première invitation : ${escapedName}">
    ${csrf}
    <p class="notice">${icon('alert')}Le lien précédent sera invalidé. L’adresse du premier administrateur ne change pas.</p>
    <button type="submit" class="control primary">Renouveler le lien</button>
  </form>
</details>`
    : '';
  const correctEmail = reissueStatuses.includes(status)
    ? `<details class="disclosure">
  <summary class="control secondary">${icon('chevron')}Corriger l’adresse e-mail</summary>
  <form action="${action}/correct-email" method="post" class="form-stack disclosure-body" aria-label="Corriger l’adresse e-mail : ${escapedName}">
    ${csrf}
    <p class="notice" id="first-email-help-${id}">${icon('alert')}Le lien précédent sera invalidé. Un nouveau lien sera créé pour cette adresse si l’invitation n’a pas encore été utilisée.</p>
    <div class="field">
      <label for="first-email-${id}">Nouvelle adresse du premier administrateur</label>
      <input id="first-email-${id}" name="email" type="email" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="254" aria-describedby="first-email-help-${id}" required>
    </div>
    <button type="submit" class="control primary">Corriger l’adresse et créer un nouveau lien</button>
  </form>
</details>`
    : '';
  const branding = canEditBranding(workspace)
    ? `<a class="control secondary" href="${action}/branding">Modifier l’apparence</a>`
    : '';
  const { label, detail, tone } = workspaceStatuses[status];
  const statusIcon = tone === 'complete' ? icon('check') : tone ? icon('alert') : '';
  const mutations = handoff + resume + recovery + reissue + correctEmail + branding;
  return `<tr id="espace-${id}" tabindex="-1" role="row">
  <th scope="row" role="rowheader">
    <span class="workspace-name">${escapedName}</span>
    <span class="workspace-id">${id}</span>
    ${origin ? `<span class="workspace-origin">${escape(origin)}</span>` : ''}
  </th>
  <td role="cell">
    <span class="mobile-table-label" aria-hidden="true">Suivi</span>
    <span class="status${tone === 'danger' || tone === 'warning' ? ` ${tone}` : ''}">${statusIcon}${label}</span>
    <p class="status-detail">${detail}</p>
    ${workspace.brandingUnconfirmed ? '<p class="status-detail">Dernière modification de l’apparence non confirmée.</p>' : ''}
  </td>
  <td class="actions-cell" role="cell">${mutations ? `<div class="mutations">${mutations}</div>` : ''}</td>
</tr>`;
}

function adminPage(title: string, csrf: string, body: string, sections = '') {
  return document(title, 'admin', `
<a class="skip-link" href="#main-title">Aller au contenu</a>
<aside class="sidebar">
  <div class="sidebar-brand">${logo}</div>
  <nav class="sidebar-nav" aria-label="Console fournisseur">
    <a class="control sidebar-current" href="/"${sections ? ' aria-current="page"' : ''}>${icon('building')}Administration</a>
  </nav>
  <footer class="sidebar-footer">
    <p>Exploitation</p>
    <form action="/logout" method="post" aria-label="Déconnexion">
      ${csrf}<button type="submit" class="control quiet">${icon('logout')}Se déconnecter</button>
    </form>
  </footer>
</aside>
<main class="admin-main">
  <header class="topbar"><h1 id="main-title" tabindex="-1">${escape(title)}</h1></header>
  ${sections}
  <div class="admin-content">${body}</div>
</main>`);
}

function appearanceFields(prefix: string, branding?: Branding) {
  return `<fieldset><legend>Apparence</legend>
      <div class="appearance-fields">
        <div class="field wide">
          <label for="${prefix}-name">Nom de l’entreprise</label>
          <input id="${prefix}-name" name="name"${branding ? ` value="${escape(branding.name)}"` : ''} maxlength="100" required>
        </div>
        <div class="field wide">
          <label for="${prefix}-logo">Logo (facultatif)</label>
          <small id="${prefix}-logo-help">Une URL HTTPS ou un chemin de l’espace, par exemple /gaia.svg.</small>
          <input id="${prefix}-logo" name="logoUrl"${branding ? ` value="${escape(branding.logoUrl)}"` : ''} aria-describedby="${prefix}-logo-help" maxlength="2048" spellcheck="false" autocapitalize="none">
        </div>
        <div class="field">
          <label for="${prefix}-color">Couleur principale</label>
          <small id="${prefix}-color-help">Format #RRGGBB.</small>
          <input id="${prefix}-color" name="color" aria-describedby="${prefix}-color-help" value="${escape(branding?.color ?? '#263E6C')}" pattern="#[0-9A-Fa-f]{6}" maxlength="7" spellcheck="false" required>
        </div>
        <div class="field">
          <label for="${prefix}-radius">Rayon des angles (px)</label>
          <input id="${prefix}-radius" name="radius" type="number" min="0" max="48" step="1" value="${branding?.radius ?? 16}" required>
        </div>
      </div>
    </fieldset>`;
}

export function dashboard(workspaces: Workspace[], token: string, notice?: string) {
  const csrf = csrfInput(token);
  return adminPage('Console fournisseur', csrf, `
${alert(notice)}
<section class="inventory">
  <header class="section-heading">
    <div>
      <h2 id="inventory-title" tabindex="-1">Inventaire</h2>
      <p>Suivez le déploiement des espaces et les invitations des premiers administrateurs.</p>
    </div>
    <a class="control secondary" href="/?suivi=${Date.now()}#inventory-title">${icon('refresh')}Actualiser le suivi</a>
  </header>
  <div class="table-area">
    <table class="workspace-table" role="table" aria-labelledby="inventory-title">
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">Espace</th>
        <th scope="col" role="columnheader">Suivi</th>
        <th scope="col" role="columnheader">Actions</th>
      </tr></thead>
      <tbody role="rowgroup">${workspaces.length ? workspaces.map((workspace) => workspaceRow(workspace, csrf)).join('') : '<tr class="empty-row" role="row"><td colspan="3" role="cell">Aucun espace provisionné.</td></tr>'}</tbody>
    </table>
  </div>
</section>
<section class="creation">
  <header class="section-heading">
    <div>
      <h2 id="create-title" tabindex="-1">Nouvel espace</h2>
      <p>Tous les champs sont obligatoires sauf le logo.</p>
    </div>
  </header>
  <form action="/workspaces" method="post" class="form-stack creation-form" aria-labelledby="create-title">
    ${csrf}
    <div class="field">
      <label for="workspace-slug">Identifiant de l’espace</label>
      <small id="workspace-slug-help">1 à 30 caractères : lettres minuscules, chiffres et tirets. Commencez par une lettre.</small>
      <input id="workspace-slug" name="slug" aria-describedby="workspace-slug-help" pattern="${slugPattern}" maxlength="30" autocapitalize="none" spellcheck="false" required>
    </div>
    ${appearanceFields('workspace')}
    <div class="field">
      <label for="workspace-email">Adresse e-mail du premier administrateur</label>
      <input id="workspace-email" name="email" type="email" autocomplete="off" maxlength="254" spellcheck="false" required>
    </div>
    <button type="submit" class="control primary">${icon('plus')}Créer l’espace</button>
  </form>
</section>`, `
<nav class="section-nav" aria-label="Sections de la console">
  <a class="inventory-link" href="#inventory-title">Inventaire</a>
  <a class="creation-link" href="#create-title">${icon('plus')}Nouvel espace</a>
</nav>`);
}

export function brandingPage(slug: string, token: string, branding: Branding, confirmed: boolean) {
  const csrf = csrfInput(token);
  const pathSlug = encodeURIComponent(slug);
  return adminPage('Modifier l’apparence', csrf, `
<a class="control quiet back-link" href="/#espace-${pathSlug}">${icon('back')}Retour à l’inventaire</a>
${alert(confirmed ? undefined : 'La dernière modification n’est pas confirmée. Le formulaire affiche les valeurs actuellement renvoyées par l’espace.')}
<section class="creation">
  <header class="section-heading"><div>
    <h2 id="branding-title">${escape(branding.name)}</h2>
    <p>Tous les champs sont obligatoires sauf le logo.</p>
  </div></header>
  <form action="/workspaces/${pathSlug}/branding" method="post" class="form-stack creation-form" aria-labelledby="branding-title">
    ${csrf}
    ${appearanceFields('branding', branding)}
    <button type="submit" class="control primary">Enregistrer l’apparence</button>
  </form>
</section>`);
}

export function handoffPage(slug: string, token: string, handoff: { email: string; invitationUrl: string }) {
  const csrf = csrfInput(token);
  return adminPage('Transmission de l’invitation', csrf, `
<a class="control quiet back-link" href="/#espace-${encodeURIComponent(slug)}">${icon('back')}Retour à l’inventaire</a>
<section class="handoff-panel">
  <h2 id="handoff-title">Invitation nominative</h2>
  <div class="handoff-information">
    <p>Transmettez ce lien en privé à <strong>${escape(handoff.email)}</strong>. Il est à usage unique.</p>
  </div>
  <div class="field">
    <label for="handoff-link">Lien d’invitation</label>
    <input id="handoff-link" name="invitationUrl" value="${escape(handoff.invitationUrl)}" readonly>
  </div>
  <form action="/workspaces/${encodeURIComponent(slug)}/acknowledge" method="post" class="form-stack" aria-labelledby="handoff-title">
    ${csrf}
    <p class="muted">Confirmez la transmission une fois le lien envoyé : la console cessera de le conserver, sans révoquer l’invitation.</p>
    <button type="submit" class="control primary">Confirmer la transmission</button>
  </form>
</section>`);
}
