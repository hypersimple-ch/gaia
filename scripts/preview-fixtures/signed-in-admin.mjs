import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

// Use the public admission and email sign-in endpoints in the tenant origin.
// Chromium accepts only the preview certificate's public key; the resulting
// normal session cookies can be restored in a fresh, disposable browser context.
export async function signedInAdmin({ origin, provisionSecret, work, browserArgs }) {
  const email = 'admin@example.test';
  const password = randomBytes(24).toString('base64url');
  const browser = await chromium.launch({ channel: 'chrome', args: browserArgs,
    handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    if (!(await page.goto(`${origin}/connexion`))?.ok()) throw Error('Connexion indisponible.');
    async function post(path, body, expectedStatus, authorization) {
      const response = await page.evaluate(async ({ path, body, authorization }) => {
        const response = await fetch(path, {
          method: 'POST', redirect: 'error',
          headers: { 'Content-Type': 'application/json', ...(authorization && { Authorization: authorization }) },
          body: JSON.stringify(body),
        });
        return { status: response.status, text: await response.text() };
      }, { path, body, authorization });
      if (response.status !== expectedStatus) throw Error(`${path} : HTTP ${response.status}`);
      return response.text;
    }
    const { invitationUrl } = JSON.parse(await post('/api/provision', {
      name: 'Entreprise Démo', logoUrl: '', color: '#315c49', email,
    }, 200, `Bearer ${provisionSecret}`));
    const invitation = new URL(invitationUrl);
    const token = new URLSearchParams(invitation.hash.slice(1)).get('token');
    if (invitation.origin !== origin || invitation.pathname !== '/invitation' || !token) throw Error('Invitation invalide.');
    await post('/api/invitations/accept', { token, password }, 204);
    await post('/api/auth/sign-in/email', { email, password }, 200);
    const url = `${origin}/administration`;
    if (!(await page.goto(url))?.ok() || page.url() !== url) throw Error('Administration inaccessible.');
    await page.getByRole('heading', { name: 'Administration', exact: true }).waitFor();
    const storageState = join(work, 'session.json');
    writeFileSync(storageState, JSON.stringify(await context.storageState()), { mode: 0o600, flag: 'wx' });
    return { url, storageState };
  } finally {
    await browser.close();
  }
}
