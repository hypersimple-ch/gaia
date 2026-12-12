#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { withDisposableTenant } from './disposable-tenant.mjs';
import { launchPreviewBrowser, opensPreviewWindow } from './preview-browser.mjs';
import { pendingInvitation } from './preview-fixtures/pending-invitation.mjs';
import { signedInAdmin } from './preview-fixtures/signed-in-admin.mjs';

// A starting state prepares an already provisioned space through its normal
// interfaces, then returns a browser entry point. It never owns the lifecycle.
const fixtures = new Map([
  ['pending-invitation', pendingInvitation],
  ['signed-in-admin', signedInAdmin],
]);

async function preview() {
  const { values } = parseArgs({ options: { fixture: { type: 'string' } } });
  const fixture = values.fixture === undefined ? undefined : fixtures.get(values.fixture);
  if (values.fixture !== undefined && !fixture) throw Error(`Fixture inconnue : ${values.fixture}`);

  await withDisposableTenant(async (tenant) => {
    const { origin, caPath, browserArgs, signal } = tenant;
    tenant.stage('fixture');
    const entry = fixture ? await fixture(tenant) : { url: `${origin}/connexion` };
    if (signal.aborted) return;
    console.log(`Aperçu prêt : ${entry.url}\nCA locale : ${caPath}\nChromium (profil vierge) : ${browserArgs.join(' ')}\nCtrl-C pour arrêter.`);
    if (entry.storageState) console.log(`Session Playwright privée : ${entry.storageState}`);
    // The advertised handoff stays valid even if the graphical browser fails.
    if (opensPreviewWindow({ terminal: process.stdout.isTTY, platform: process.platform, env: process.env })) {
      let browser;
      try {
        browser = await launchPreviewBrowser({ headless: false, args: browserArgs, signal });
        const context = await browser.newContext({ storageState: entry.storageState });
        const page = await context.newPage();
        const response = await page.goto(entry.url, { timeout: 30_000 });
        if (!response?.ok()) throw Error('La page de départ ne répond pas.');
        console.log(`Fenêtre ouverte : ${page.url()}`);
      } catch (error) {
        if (!signal.aborted) console.error(`Navigateur indisponible : ${error.message}`);
        await browser?.close();
        browser = undefined;
      }
      if (browser) tenant.onCleanup('navigateur', () => browser.close());
    }
    if (signal.aborted) return;
    // Signal listeners alone do not keep a headless Node process alive.
    const keepAlive = setInterval(() => {}, 60_000);
    try { await new Promise(resolve => { signal.addEventListener('abort', resolve, { once: true }); }); }
    finally { clearInterval(keepAlive); }
  });
}

try { await preview(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
