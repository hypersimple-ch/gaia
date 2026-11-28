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
  dots: 'M6 12h.01M12 12h.01M18 12h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.5M12 7.7v.01',
  link: 'M10.5 13.5a4 4 0 0 0 5.65 0l2.85-2.85a4 4 0 0 0-5.65-5.65l-1 1M13.5 10.5a4 4 0 0 0-5.65 0L5 13.35A4 4 0 0 0 10.65 19l1-1',
  lock: 'M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3',
  logout: 'M10 5H5v14h5M9 12h11m-4-4 4 4-4 4',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7',
};

function icon(name: keyof typeof iconPaths) {
  return `<svg class="icon icon-${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${iconPaths[name]}"/></svg>`;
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
  return notice ? `<p class="notice grave" role="alert" tabindex="-1" autofocus>${icon('alert')}<span>${escape(notice)}</span></p>` : '';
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

type Field = {
  id: string;
  name: string;
  label: string;
  help?: string;
  type?: string;
  value?: string;
  attributes?: string;
};

function field({ id, name, label, help, type = 'text', value, attributes = '' }: Field) {
  return `<div class="field">
      <label for="${id}">${label}</label>
      ${help ? `<small id="${id}-help">${help}</small>` : ''}
      <input id="${id}" name="${name}" type="${type}"${value === undefined ? '' : ` value="${escape(value)}"`}${help ? ` aria-describedby="${id}-help"` : ''} ${attributes}>
    </div>`;
}

export function login(notice?: string) {
  const title = 'Connexion fournisseur';
  return centeredPage(title, `
<h1 id="login-title">${title}</h1>
<p class="auth-subtitle">Console de gestion des espaces Gaia</p>
${alert(notice)}
<form action="/login" method="post" class="form-stack" aria-labelledby="login-title">
  ${field({ id: 'login-email', name: 'email', label: 'Adresse e-mail', type: 'email', attributes: 'autocomplete="username" enterkeyhint="next" spellcheck="false" maxlength="254" required' })}
  ${field({ id: 'login-password', name: 'password', label: 'Mot de passe', type: 'password', attributes: 'autocomplete="current-password" maxlength="512" enterkeyhint="done" required' })}
  <button type="submit" class="control primary large">Se connecter</button>
</form>
<p class="auth-footer">${icon('lock')}Accès réservé à l’équipe d’exploitation.</p>`);
}

/* ---------- Suivi des espaces ---------- */

// problem : une action de l'opérateur débloque l'espace ; todo : la suite normale attend l'opérateur.
type Tone = 'problem' | 'todo' | 'progress' | 'done' | 'info';
type WorkspaceStatus = { label: string; detail: string; tone: Tone };

const workspaceStatuses: Record<Workspace['status'], WorkspaceStatus> = {
  deploying: { label: 'Déploiement en cours', detail: 'Cette étape peut prendre plusieurs minutes.', tone: 'progress' },
  deployment_uncertain: { label: 'Déploiement non confirmé', detail: 'Vérifiez son état dans l’outil d’exploitation avant de reprendre.', tone: 'problem' },
  issuing: { label: 'Préparation de l’invitation', detail: 'Cette étape est en cours.', tone: 'progress' },
  invitation_pending: { label: 'Invitation non confirmée', detail: 'Reprenez cette étape sans redéployer l’espace.', tone: 'problem' },
  invitation_blocked: { label: 'Reprise refusée', detail: 'L’instance refuse la reprise : invitation déjà acceptée, expirée ou différente. Aucun nouveau lien n’a été créé par la console.', tone: 'problem' },
  ready: { label: 'Invitation prête', detail: 'Transmettez le lien en privé au premier administrateur.', tone: 'todo' },
  complete: { label: 'Transmission confirmée', detail: 'Le lien n’est plus conservé dans la console.', tone: 'done' },
  expired: { label: 'Invitation expirée', detail: 'Vous pouvez renouveler la première invitation.', tone: 'problem' },
  reissuing: { label: 'Renouvellement en cours', detail: 'Un nouveau lien est en préparation.', tone: 'progress' },
  reissue_uncertain: { label: 'Renouvellement non confirmé', detail: 'Le lien précédent n’est plus affiché. Vous pouvez renouveler le lien ou soumettre à nouveau l’adresse corrigée.', tone: 'problem' },
  invitation_closed: { label: 'Renouvellement refusé', detail: 'L’instance refuse le renouvellement : la première invitation a déjà été utilisée ou n’existe pas.', tone: 'info' },
};

const statusIcons: Record<Tone, string> = {
  problem: icon('alert'),
  todo: icon('link'),
  progress: '<span class="spinner" aria-hidden="true"></span>',
  done: icon('check'),
  info: icon('info'),
};

function needsAction(workspace: Workspace) {
  const { tone } = workspaceStatuses[workspace.status];
  return Boolean(workspace.brandingUnconfirmed) || tone === 'problem' || tone === 'todo';
}

type Action = 'handoff' | 'resume' | 'recover' | 'secret' | 'reissue' | 'email' | 'branding';
const actionLabels: Record<Action, string> = {
  handoff: 'Afficher le lien',
  resume: 'Reprendre l’invitation',
  recover: 'Renseigner le déploiement vérifié…',
  secret: 'Corriger le secret de provisionnement…',
  reissue: 'Renouveler le lien…',
  email: 'Corriger l’adresse e-mail…',
  branding: 'Modifier l’apparence',
};

// La première action s'affiche dans la ligne ; les autres passent derrière les trois points.
function workspaceActions(workspace: Workspace) {
  const { status } = workspace;
  const reissuable = reissueStatuses.includes(status);
  const blocked = workspaceStatuses[status].tone === 'problem';
  const actions: Action[] = [];
  if (status === 'ready') actions.push('handoff');
  if (status === 'invitation_pending') actions.push('resume');
  if (status === 'deployment_uncertain') actions.push('recover');
  if (reissuable && blocked) actions.push('reissue');
  if (canEditBranding(workspace)) actions.push('branding');
  if (reissuable && !blocked) actions.push('reissue');
  if (reissuable) actions.push('email');
  if (status === 'invitation_pending') actions.push('secret');
  return actions;
}

const dialogActions: readonly Action[] = ['recover', 'secret', 'reissue', 'email'];
const dialogId = (action: Action, slug: string) => `dialog-${action}-${escape(slug)}`;

function actionControl(action: Action, workspace: Workspace, csrf: string, inMenu: boolean) {
  const path = `/workspaces/${encodeURIComponent(workspace.slug)}`;
  const label = action === 'branding' && workspace.brandingUnconfirmed ? 'Vérifier l’apparence' : actionLabels[action];
  const className = inMenu ? 'menu-item' : 'control tertiary';
  if (dialogActions.includes(action)) {
    return `<button type="button" class="${className}" commandfor="${dialogId(action, workspace.slug)}" command="show-modal">${label}</button>`;
  }
  if (action === 'branding') return `<a class="${className}" href="${path}/branding">${label}</a>`;
  const endpoint = action === 'handoff' ? 'handoff' : 'resume';
  return `<form action="${path}/${endpoint}" method="post" aria-label="${label} : ${escape(workspace.name)}">${csrf}<button type="submit" class="${className}">${label}</button></form>`;
}

function dialogEnd(id: string, submit: string, focusCancel = false) {
  return `<div class="dialog-end">
      <button type="button" class="control secondary small" commandfor="${id}" command="close"${focusCancel ? ' autofocus' : ''}>Annuler</button>
      <button type="submit" class="control primary small">${submit}</button>
    </div>`;
}

const correctionTitle = 'Corriger l’adresse du premier administrateur';
function correctionForm(slug: string, csrf: string, retryEmail?: string) {
  const id = dialogId('email', slug);
  const pathSlug = encodeURIComponent(slug);
  const inDialog = retryEmail === undefined;
  const submit = 'Corriger et créer un nouveau lien';
  const emailField = field({ id: `${id}-email`, name: 'email', label: 'Nouvelle adresse e-mail', type: 'email', value: retryEmail, help: 'Le lien précédent sera invalidé. Un nouveau lien sera créé pour cette adresse si l’invitation n’a pas encore été utilisée.', attributes: `autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" maxlength="254" required${inDialog ? ' autofocus' : ''}` });
  return `<form action="/workspaces/${pathSlug}/correct-email" method="post" class="${inDialog ? 'dialog-body' : 'form-page'}" aria-labelledby="${inDialog ? `${id}-title` : 'main-title'}">
    ${csrf}
    ${inDialog ? emailField : `<div class="form-section">${emailField}</div>`}
    ${inDialog ? dialogEnd(id, submit) : `<div class="form-end">
      <button type="submit" class="control primary">${submit}</button>
      <a class="control secondary" href="/#espace-${pathSlug}">Annuler</a>
    </div>`}
  </form>`;
}

function actionDialog(action: Action, workspace: Workspace, csrf: string) {
  const { slug, name, origin } = workspace;
  const id = dialogId(action, slug);
  const path = `/workspaces/${encodeURIComponent(slug)}`;
  const subject = `<p class="dialog-subject">« ${escape(name)} »</p>`;
  const secret = (focus: boolean) => field({ id: `${id}-secret`, name: 'provisionSecret', label: 'Secret de provisionnement', type: 'password', attributes: `autocomplete="off" maxlength="512" required${focus ? ' autofocus' : ''}` });
  let title: string;
  let body: string;
  if (action === 'reissue') {
    title = 'Renouveler la première invitation ?';
    body = `<form action="${path}/reissue" method="post" class="dialog-body">
    ${csrf}
    <dl class="effect">
      <div><dt>Ce qui change</dt><dd>Le lien précédent cesse de fonctionner. Un nouveau lien est préparé.</dd></div>
      <div><dt>Ce qui reste</dt><dd>L’adresse du premier administrateur.</dd></div>
    </dl>
    ${dialogEnd(id, 'Renouveler le lien', true)}
  </form>`;
  } else if (action === 'email') {
    title = correctionTitle;
    body = correctionForm(slug, csrf);
  } else {
    title = action === 'recover' ? 'Renseigner le déploiement vérifié' : 'Corriger le secret de provisionnement';
    const originField = origin ? '' : field({ id: `${id}-origin`, name: 'origin', label: 'Origine HTTPS confirmée', type: 'url', help: 'Sans barre oblique finale.', attributes: 'maxlength="512" required autofocus' });
    body = `<form action="${path}/recover" method="post" class="dialog-body">
    ${csrf}
    ${action === 'recover' ? `<p class="notice">${icon('alert')}<span>Vérifiez l’état de l’instance dans l’outil d’exploitation avant de reprendre.</span></p>` : ''}
    ${originField}
    ${secret(!originField)}
    ${dialogEnd(id, 'Reprendre sur l’instance vérifiée')}
  </form>`;
  }
  return `<dialog class="dialog" id="${id}" aria-labelledby="${id}-title">
  <h1 id="${id}-title">${title}</h1>
  ${subject}
  ${body}
</dialog>`;
}

function workspaceRow(workspace: Workspace, csrf: string) {
  const { name, origin, slug, status } = workspace;
  const { label, detail, tone } = workspaceStatuses[status];
  const [main, ...others] = workspaceActions(workspace);
  const id = escape(slug);
  const menuId = `menu-${id}`;
  // A dialog inside the menu keeps its invoker visible for native focus restoration.
  const menu = others.length
    ? `<button type="button" class="control icon-only" popovertarget="${menuId}" aria-label="Autres actions : ${escape(name)}">${icon('dots')}</button>
      <div class="menu" id="${menuId}" popover>
        ${others.map((action) => actionControl(action, workspace, csrf, true)).join('')}
        ${others.filter((action) => dialogActions.includes(action)).map((action) => actionDialog(action, workspace, csrf)).join('')}
      </div>`
    : '';
  return `<tr id="espace-${id}" tabindex="-1">
  <th scope="row">
    <span class="workspace-name" title="${escape(name)}">${escape(name)}</span>
    <span class="workspace-id">${id}</span>
    ${origin ? `<span class="workspace-origin">${escape(origin)}</span>` : ''}
  </th>
  <td>
    <span class="mobile-table-label" aria-hidden="true">Suivi</span>
    <span class="status ${tone}">${statusIcons[tone]}${label}</span>
    <p class="status-detail">${detail}</p>
    ${workspace.brandingUnconfirmed ? '<p class="status-detail">Dernière modification de l’apparence non confirmée.</p>' : ''}
  </td>
  <td class="actions-cell">${main ? `<div class="row-actions">${actionControl(main, workspace, csrf, false)}${menu}</div>${dialogActions.includes(main) ? actionDialog(main, workspace, csrf) : ''}` : ''}</td>
</tr>`;
}

/* ---------- Mise en page de l'administration ---------- */

function adminPage(title: string, csrf: string, body: string, { home = false, narrow = false } = {}) {
  return document(title, 'admin', `
<a class="skip-link" href="#main-title">Aller au contenu</a>
<aside class="sidebar">
  <a class="sidebar-brand" href="/">${logo}</a>
  <nav class="sidebar-nav" aria-label="Console fournisseur">
    <p class="sidebar-heading">Console fournisseur</p>
    <a class="sidebar-item current" href="/"${home ? ' aria-current="page"' : ''}>${icon('building')}Espaces</a>
  </nav>
  <footer class="sidebar-footer">
    <p class="sidebar-account">Exploitation</p>
    <form action="/logout" method="post" aria-label="Déconnexion">
      ${csrf}<button type="submit" class="sidebar-item quiet">${icon('logout')}Se déconnecter</button>
    </form>
  </footer>
</aside>
<main class="admin-main">
  <header class="topbar"><h1 id="main-title" tabindex="-1">${escape(title)}</h1></header>
  <div class="admin-content${narrow ? ' narrow' : ''}">${body}</div>
</main>`);
}

const backLink = (href = '/') => `<a class="control quiet back-link" href="${href}">${icon('back')}Espaces</a>`;

const timeFormat = new Intl.DateTimeFormat('fr-CH', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Zurich' });
function readingTime(date: Date) {
  const parts = Object.fromEntries(timeFormat.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.hour} h ${parts.minute}`;
}

export type InventoryView = 'tous' | 'a-traiter';

export function dashboard(workspaces: Workspace[], token: string, notice?: string, view: InventoryView = 'tous', now = new Date()) {
  const csrf = csrfInput(token);
  const pending = workspaces.filter(needsAction);
  // Les espaces qui attendent l'opérateur passent d'abord, chaque groupe gardant l'ordre de l'inventaire.
  const ordered = [...pending, ...workspaces.filter((workspace) => !needsAction(workspace))];
  const shown = view === 'a-traiter' ? pending : ordered;
  const viewLink = (target: InventoryView, label: string, count: number) =>
    `<a href="${target === 'tous' ? '/' : '/?vue=a-traiter'}"${view === target ? ' aria-current="page"' : ''}>${label} <span class="count">${count}</span></a>`;
  const summary = workspaces.length
    ? `${workspaces.length} ${workspaces.length > 1 ? 'espaces' : 'espace'}. ${pending.length ? `${pending.length} ${pending.length > 1 ? 'demandent' : 'demande'} une action de votre part.` : 'Aucun ne demande d’action de votre part.'}`
    : 'Aucun espace provisionné.';
  let content: string;
  if (!workspaces.length) {
    content = `<div class="empty-state"><b>Aucun espace pour l’instant.</b><p>Les espaces provisionnés apparaîtront ici, avec le suivi de leur déploiement et de leur première invitation.</p></div>`;
  } else if (!shown.length) {
    content = `<div class="empty-state"><b>Aucun espace à traiter.</b><p>Les espaces qui demandent votre intervention apparaîtront ici.</p><a href="/">Afficher tous les espaces</a></div>`;
  } else {
    content = `<div class="table-area">
    <table class="workspace-table" aria-labelledby="inventory-summary">
      <thead><tr><th scope="col">Espace</th><th scope="col">Suivi</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
      <tbody>${shown.map((workspace) => workspaceRow(workspace, csrf)).join('')}</tbody>
    </table>
  </div>`;
  }
  return adminPage('Espaces', csrf, `
${alert(notice)}
<header class="section-heading">
  <p id="inventory-summary">${summary}</p>
  <a class="control primary" href="/workspaces/new">${icon('plus')}Nouvel espace</a>
</header>
<div class="list-tools">
  <nav class="segmented" aria-label="Espaces affichés">${viewLink('tous', 'Tous', workspaces.length)}${viewLink('a-traiter', 'À traiter', pending.length)}</nav>
  <p class="list-meta">Suivi relevé à ${readingTime(now)}</p>
  <a class="control secondary" href="${view === 'tous' ? '/' : '/?vue=a-traiter'}">${icon('refresh')}Actualiser le suivi</a>
</div>
${content}`, { home: true });
}

/* ---------- Formulaires ---------- */

export function correctEmailPage(workspace: Workspace, token: string, email: string, notice: string) {
  const csrf = csrfInput(token);
  return adminPage(correctionTitle, csrf, `
${alert(notice)}
<p class="lead"><strong>${escape(workspace.name)}</strong> · ${escape(workspace.slug)}</p>
${correctionForm(workspace.slug, csrf, email)}`, { narrow: true });
}

function appearanceFields(prefix: string, branding?: Partial<Branding>) {
  return `${field({ id: `${prefix}-name`, name: 'name', label: 'Nom de l’entreprise', value: branding?.name, attributes: 'maxlength="100" required' })}
    ${field({ id: `${prefix}-logo`, name: 'logoUrl', label: 'Logo (facultatif)', value: branding?.logoUrl, help: 'Une URL HTTPS ou un chemin de l’espace, par exemple /gaia.svg.', attributes: 'maxlength="2048" spellcheck="false" autocapitalize="none"' })}
    <div class="field-short">${field({ id: `${prefix}-color`, name: 'color', label: 'Couleur des actions', value: branding?.color ?? '#263E6C', help: 'Format #RRGGBB.', attributes: 'pattern="#[0-9A-Fa-f]{6}" maxlength="7" spellcheck="false" required' })}</div>`;
}

export type NewWorkspaceValues = Partial<Branding & { slug: string; email: string }>;

export function newWorkspacePage(token: string, notice?: string, values: NewWorkspaceValues = {}) {
  const csrf = csrfInput(token);
  return adminPage('Nouvel espace', csrf, `
${backLink()}
${alert(notice)}
<p class="lead">La console déploie une instance et sa base pour cet espace, puis prépare l’invitation du premier administrateur. Tous les champs sont obligatoires, sauf le logo.</p>
<form action="/workspaces" method="post" class="form-page" aria-label="Nouvel espace">
  ${csrf}
  <section class="form-section" aria-labelledby="section-workspace">
    <h2 id="section-workspace">Espace</h2>
    ${field({ id: 'workspace-slug', name: 'slug', label: 'Identifiant de l’espace', value: values.slug, help: '1 à 30 caractères : lettres minuscules, chiffres et tirets. Commencez par une lettre.', attributes: `pattern="${slugPattern}" maxlength="30" autocapitalize="none" spellcheck="false" required` })}
  </section>
  <section class="form-section" aria-labelledby="section-appearance">
    <h2 id="section-appearance">Apparence</h2>
    ${appearanceFields('workspace', values)}
  </section>
  <section class="form-section" aria-labelledby="section-admin">
    <h2 id="section-admin">Premier administrateur</h2>
    ${field({ id: 'workspace-email', name: 'email', label: 'Adresse e-mail', type: 'email', value: values.email, help: 'Vous lui transmettrez vous-même le lien d’invitation, une fois l’espace déployé.', attributes: 'autocomplete="off" maxlength="254" spellcheck="false" required' })}
  </section>
  <div class="form-end">
    <button type="submit" class="control primary">${icon('plus')}Créer l’espace</button>
    <a class="control secondary" href="/">Annuler</a>
    <p class="muted">Le déploiement peut prendre plusieurs minutes.</p>
  </div>
</form>`, { narrow: true });
}

function linearChannels(color: string) {
  return [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
}

// Même choix que l'espace client (apps/web) : texte noir sur une couleur claire, blanc sinon.
function actionText(color: string) {
  const [red, green, blue] = linearChannels(color);
  const light = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const dark = light >= 0.17913;
  const ratio = dark ? (light + 0.05) / 0.05 : 1.05 / (light + 0.05);
  return { dark, ratio: ratio.toFixed(1).replace('.', ',') };
}

function appearancePreview(branding: Branding) {
  const color = /^#[0-9a-f]{6}$/i.test(branding.color) ? branding.color : '#263e6c';
  const { dark, ratio } = actionText(color);
  return `<aside class="preview" aria-labelledby="preview-title">
    <p class="preview-caption" id="preview-title">Aperçu de la connexion, avec les valeurs enregistrées</p>
    <div class="preview-stage" aria-hidden="true">
      <p class="preview-brand">${escape(branding.name)}</p>
      <div class="preview-card">
        <p class="preview-title">Connexion</p>
        <p class="preview-label">Adresse e-mail</p>
        <span class="preview-field"></span>
        <span class="preview-button${dark ? ' on-light' : ''}"><svg class="preview-fill" viewBox="0 0 1 1" preserveAspectRatio="none"><rect width="1" height="1" fill="${color}"/></svg><span>Continuer</span></span>
      </div>
    </div>
    <p class="preview-note">${branding.logoUrl ? 'Le logo n’est pas affiché dans l’aperçu.' : 'Sans logo, le nom de l’entreprise s’affiche seul.'} Texte ${dark ? 'noir' : 'blanc'} sur cette couleur : ${ratio}:1.</p>
  </aside>`;
}

export function brandingPage(slug: string, token: string, branding: Branding, confirmed: boolean) {
  const csrf = csrfInput(token);
  const pathSlug = encodeURIComponent(slug);
  return adminPage('Modifier l’apparence', csrf, `
${backLink(`/#espace-${pathSlug}`)}
${confirmed ? '' : `<p class="notice">${icon('alert')}<span>La dernière modification n’est pas confirmée. Le formulaire affiche les valeurs actuellement renvoyées par l’espace.</span></p>`}
<div class="split">
  <form action="/workspaces/${pathSlug}/branding" method="post" class="form-page" aria-labelledby="branding-title">
    ${csrf}
    <section class="form-section">
      <h2 id="branding-title">${escape(branding.name)}</h2>
      <p class="muted">Ces réglages changent l’espace du client : sa connexion et son invitation. La console garde l’identité Gaia. Tous les champs sont obligatoires, sauf le logo.</p>
      ${appearanceFields('branding', branding)}
    </section>
    <div class="form-end">
      <button type="submit" class="control primary">Enregistrer l’apparence</button>
      <a class="control secondary" href="/#espace-${pathSlug}">Annuler</a>
    </div>
  </form>
  ${appearancePreview(branding)}
</div>`);
}

export function handoffPage(slug: string, token: string, handoff: { email: string; invitationUrl: string }) {
  const csrf = csrfInput(token);
  const back = `/#espace-${encodeURIComponent(slug)}`;
  return adminPage('Transmission de l’invitation', csrf, `
${backLink(back)}
<section class="handoff" aria-labelledby="handoff-title">
  <h2 id="handoff-title">Invitation nominative</h2>
  <ol class="steps">
    <li>
      <h3>Transmettre le lien</h3>
      <p>Envoyez ce lien en privé à <strong>${escape(handoff.email)}</strong>. Il est à usage unique.</p>
      <div class="field">
        <label for="handoff-link">Lien d’invitation</label>
        <input id="handoff-link" name="invitationUrl" value="${escape(handoff.invitationUrl)}" readonly>
      </div>
    </li>
    <li>
      <h3>Confirmer la transmission</h3>
      <p>Une fois le lien envoyé, confirmez : la console cessera de le conserver, sans révoquer l’invitation.</p>
      <form action="/workspaces/${encodeURIComponent(slug)}/acknowledge" method="post" class="form-end" aria-labelledby="handoff-title">
        ${csrf}
        <button type="submit" class="control primary">Confirmer la transmission</button>
        <a class="control secondary" href="${back}">Plus tard</a>
      </form>
    </li>
  </ol>
</section>`, { narrow: true });
}
