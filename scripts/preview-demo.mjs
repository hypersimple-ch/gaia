#!/usr/bin/env node
// Demonstration preview: a clickable application filled with made-up data, to watch its movements together,
// without preparing an espace by hand. It starts one disposable espace d'entreprise (Docker is needed),
// prepared exactly as the rendered design check prepares its own (check-design/espace.mjs): the
// administrateur, a member, a credit cycle, the two 80 % alerts, a pending invitation, Google sign-in and the
// collecting of avis. Then it opens the application in a Chromium window of its own, signed in as the
// administrateur, where the browser answers the private chat as the design check does, from its made-up
// answers (demo-chat.mjs, from check-design/chat.mjs); the administration shows the prepared espace. Nothing
// leaves the machine and no real espace is reached; Ctrl-C removes everything.
// Usage: pnpm preview:demo [--apparence=<nom>] [--largeur=390|1366]
import { parseArgs } from 'node:util';
import { answerRequests } from './check-design/answers.mjs';
import { apparences, gaiaParDefaut } from './check-design/apparences.mjs';
import { conversationId } from './check-design/chat.mjs';
import { googleLoginBrokerOrigin, isolatedContext, prepareEspace, setApparence } from './check-design/espace.mjs';
import { viewports } from './check-design/screen-meta.mjs';
import { withDisposableTenant } from './disposable-tenant.mjs';
import { launchPreviewBrowser, opensPreviewWindow } from './preview-browser.mjs';
import { demoChat } from './preview-fixtures/demo-chat.mjs';

const usage = 'pnpm preview:demo [--apparence=<nom>] [--largeur=390|1366]';

// The apparence and the width asked for, or what is wrong with them.
function options(argv) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options: { apparence: { type: 'string' }, largeur: { type: 'string' } } }));
  } catch {
    throw Error(`Option non reconnue : ${argv.join(' ')}. Usage : ${usage}`);
  }
  const apparence = values.apparence === undefined ? gaiaParDefaut
    : apparences.find(({ nom }) => nom.toLocaleLowerCase() === values.apparence.toLocaleLowerCase());
  if (!apparence) throw Error(`Apparence inconnue : ${values.apparence}. Apparences : ${apparences.map(({ nom }) => `« ${nom} »`).join(', ')}.`);
  const viewport = values.largeur === undefined ? null : viewports.find(({ width }) => String(width) === values.largeur);
  if (viewport === undefined) throw Error(`Largeur inconnue : ${values.largeur}. Largeurs : ${viewports.map(({ width }) => width).join(', ')}.`);
  return { apparence, viewport };
}

async function preview() {
  const { apparence, viewport } = options(process.argv.slice(2));
  // The browser answers the chat in its own window only: a browser of one's own would show an empty chat.
  if (!opensPreviewWindow({ terminal: process.stdout.isTTY, platform: process.platform, env: process.env })) {
    throw Error('L’aperçu de démonstration s’ouvre dans sa propre fenêtre : lancer la commande dans un terminal, sur une machine avec un affichage.');
  }
  await withDisposableTenant(async (tenant) => {
    const { origin, signal } = tenant;
    tenant.stage('navigateur');
    // The espace is prepared out of sight; only the window of the preview shows.
    const preparing = await launchPreviewBrowser({ args: tenant.browserArgs, signal });
    tenant.onCleanup('navigateur de préparation', () => preparing.close());
    const { admin, espace } = await prepareEspace(preparing, tenant);
    if (apparence !== gaiaParDefaut) await setApparence(admin, tenant, apparence);

    tenant.stage('fenêtre');
    // Without a width, the page takes the size of the window, which can be resized.
    const browser = await launchPreviewBrowser({ headless: false, args: [...tenant.browserArgs, ...(viewport ? [] : ['--window-size=1366,900'])], signal });
    tenant.onCleanup('navigateur', () => browser.close());
    const { context } = await isolatedContext(browser, tenant, {
      storageState: espace.sessions.administrateur,
      viewport, ...(viewport && { deviceScaleFactor: 2 }),
      // As the member copies Gaia's answer.
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    await answerRequests(page, demoChat(), espace);
    const url = `${origin}/?thread=${conversationId}`;
    const response = await page.goto(url, { timeout: 30_000 });
    if (!response?.ok()) throw Error(`L’application ne répond pas (HTTP ${response?.status() ?? 'inconnu'}).`);
    if (signal.aborted) return;
    console.log([
      `Aperçu de démonstration prêt : ${url}`,
      `Connecté comme administrateur (admin@example.test), apparence « ${apparence.nom} »${viewport ? `, ${viewport.width} px de large` : ''}.`,
      'Le chat répond seulement dans la fenêtre ouverte, dans son premier onglet. Ctrl-C pour arrêter.',
    ].join('\n'));
    // Signal listeners alone do not keep a Node process alive; the window closed ends the preview too.
    const keepAlive = setInterval(() => {}, 60_000);
    try {
      await new Promise((resolve) => {
        signal.addEventListener('abort', resolve, { once: true });
        browser.once('disconnected', resolve);
      });
    } finally { clearInterval(keepAlive); }
  }, { googleLoginBrokerOrigin });
}

try { await preview(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
