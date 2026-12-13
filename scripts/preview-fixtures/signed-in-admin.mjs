import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchPreviewBrowser } from '../preview-browser.mjs';
import { parseInvitation } from './invitation.mjs';

// Use the public admission and email sign-in endpoints in the tenant origin.
// Chromium accepts only the preview certificate's public key; the resulting
// normal session cookies can be restored in a fresh, disposable browser context.
export async function signedInAdmin({ origin, provisionSecret, work, browserArgs, signal }) {
  const email = 'admin@example.test';
  const password = randomBytes(24).toString('base64url');
  const browser = await launchPreviewBrowser({ args: browserArgs, signal });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    if (!(await page.goto(`${origin}/connexion`))?.ok()) throw Error('Connexion indisponible.');
    async function send(path, body, expectedStatus, authorization, method = 'POST') {
      const response = await page.evaluate(async ({ path, body, authorization, method }) => {
        const response = await fetch(path, {
          method, redirect: 'error',
          signal: AbortSignal.timeout(30_000),
          headers: { 'Content-Type': 'application/json', ...(authorization && { Authorization: authorization }) },
          body: JSON.stringify(body),
        });
        return { status: response.status, text: await response.text() };
      }, { path, body, authorization, method });
      if (response.status !== expectedStatus) throw Error(`${path} : HTTP ${response.status}`);
      return response.text;
    }
    const { invitationUrl } = JSON.parse(await send('/api/provision', {
      name: 'Entreprise Démo', logoUrl: '', color: '#263E6C', email,
    }, 200, `Bearer ${provisionSecret}`));
    // The espace collects avis d’utilisateur, as the console fournisseur sets it: « Donner votre avis » shows.
    await send('/api/feedback/setting', { enabled: true }, 200, `Bearer ${provisionSecret}`, 'PUT');
    const { token } = parseInvitation(invitationUrl, origin);
    await send('/api/invitations/accept', { token, password }, 204);
    await send('/api/auth/sign-in/email', { email, password }, 200);
    const url = `${origin}/administration`;
    // This server-rendered protected route redirects guests and non-admins.
    // A successful navigation to the intended URL is independent of UI copy.
    if (!(await page.goto(url))?.ok() || page.url() !== url) throw Error('Administration inaccessible.');
    const storageState = join(work, 'session.json');
    writeFileSync(storageState, JSON.stringify(await context.storageState()), { mode: 0o600, flag: 'wx' });
    return { url, storageState };
  } finally {
    await browser.close();
  }
}
