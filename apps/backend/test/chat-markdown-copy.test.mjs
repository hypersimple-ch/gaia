import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const secret = 'regression-only-provisioning-secret';
const email = 'markdown-copy@example.test';
const password = 'Markdown-copy-regression-passphrase';

const richMarkdown = [
  '# Synthèse projet',
  '',
  'Voici **l’action *prioritaire*** et ~~l’ancienne option~~ avec [la documentation](https://example.test/docs) et [lien bloqué](javascript:alert(1)).',
  '',
  '- Point principal',
  '  - Sous-point vérifié',
  '- [x] Étape validée',
  '- [ ] Étape suivante',
  '',
  '> Citation importante à conserver.',
  '',
  '| Modèle | Latence |',
  '| --- | --- |',
  '| Rapide | `120 ms` |',
  '',
  'Commande `pnpm typecheck` :',
  '',
  '```ts',
  'const etat = "ok";',
  '```',
  '',
  '<script>alert(1)</script>',
  '',
  '<b>Texte HTML</b> propre.',
].join('\n');

const expectedPlainText = [
  'Synthèse projet',
  'Voici l’action prioritaire et l’ancienne option avec la documentation et lien bloqué.',
  '• Point principal\n  • Sous-point vérifié\n[x] Étape validée\n[ ] Étape suivante',
  'Citation importante à conserver.',
  'Modèle | Latence\nRapide | 120 ms',
  'Commande pnpm typecheck :',
  'const etat = "ok";',
  'Texte HTML propre.',
].join('\n\n');

async function fixture(t, origin) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to disposable PostgreSQL');
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `gaia_md_copy_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE DATABASE ${name}`);
  const connection = new URL(process.env.TEST_DATABASE_URL);
  connection.pathname = `/${name}`;

  const inference = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const input = JSON.parse(body);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const chunk = (choices, usage) =>
      res.write(`data: ${JSON.stringify({
        id: 'synthetic-md-copy',
        object: 'chat.completion.chunk',
        created: 1,
        model: input.model,
        choices,
        ...(usage ? { usage } : {}),
      })}\n\n`);
    chunk([{ index: 0, delta: { role: 'assistant', content: richMarkdown }, finish_reason: null }]);
    chunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    chunk([], { prompt_tokens: 5, completion_tokens: 10, total_tokens: 15 });
    res.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => inference.listen(0, '127.0.0.1', resolve));

  const inferenceOrigin = `http://127.0.0.1:${inference.address().port}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      PORT: '0',
      NODE_ENV: 'test',
      PUBLIC_ORIGIN: origin,
      DATABASE_URL: connection.href,
      BETTER_AUTH_SECRET: 'regression-only-auth-secret-shared-deliberately',
      PROVISION_SECRET: secret,
      GAIA_INFERENCE_TEST_ORIGINS: inferenceOrigin,
    },
  });
  const closed = new Promise(resolve => child.once('close', resolve));
  const port = await new Promise((resolve, reject) => {
    let logs = '';
    child.stderr.on('data', chunk => { logs += chunk; });
    child.stdout.on('data', chunk => {
      logs += chunk;
      const match = /Gaia backend listening on port (\d+)/.exec(logs);
      if (match) resolve(Number(match[1]));
    });
    child.once('error', reject);
    child.once('close', code => reject(new Error(`Backend exited (${code}): ${logs}`)));
  });

  t.after(async () => {
    try {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await closed;
    } finally {
      inference.closeAllConnections();
      inference.close();
      await pool.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await pool.end();
    }
  });

  let cookie = '';
  async function request(path, body, method = body === undefined ? 'GET' : 'POST', extraHeaders = {}) {
    return fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      signal: AbortSignal.timeout(10_000),
      headers: {
        origin,
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  const provision = await request('/api/provision', { name: 'Markdown Copy', logoUrl: '', color: '#315c49', email }, 'POST', { authorization: `Bearer ${secret}` });
  assert.ok(provision.ok, await provision.clone().text());
  const token = new URLSearchParams(new URL((await provision.json()).invitationUrl).hash.slice(1)).get('token');
  assert.equal((await request('/api/invitations/accept', { token, password })).status, 204);
  const session = await request('/api/auth/sign-in/email', { email, password });
  assert.equal(session.status, 200);
  cookie = session.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const startsOn = new Date().toISOString().slice(0, 10);
  const endsOn = new Date(Date.parse(startsOn) + 28 * 86_400_000).toISOString().slice(0, 10);
  const initialized = await request('/api/credits/initialize', { startsOn, endsOn, envelope: 100 }, 'POST', { authorization: `Bearer ${secret}` });
  assert.equal(initialized.status, 200);
  assert.equal((await request('/api/inference/connections/conn-md-copy', { label: 'Fixture', endpoint: `${inferenceOrigin}/v1`, key: 'cle-md-copy-test-0123456789' }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  assert.equal((await request('/api/inference/routes/route-md-copy', {
    connectionId: 'conn-md-copy', model: 'fixture/chat-20261204', usage: 'chat', name: 'Gaia Flash',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000,
  }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  assert.equal((await request('/api/inference/chat-catalogue', { descriptions: { 'route-md-copy': 'Chat' }, defaultRouteId: 'route-md-copy', fallbackOrder: [] }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);

  return { port, cookie };
}

test('web: assistant copy button copies clean plain text without markdown syntax on click and keyboard activation', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = `http://localhost:${port}`;
  const f = await fixture(t, origin);

  const web = spawn('pnpm', ['--filter', '@gaia/web', 'dev', '--port', String(port)], {
    cwd: fileURLToPath(new URL('../../../', import.meta.url)),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'development', BACKEND_URL: `http://127.0.0.1:${f.port}` },
  });
  let logs = '';
  web.stdout.on('data', chunk => { logs += chunk; });
  web.stderr.on('data', chunk => { logs += chunk; });
  t.after(() => { try { process.kill(-web.pid, 'SIGTERM'); } catch {} });

  for (let i = 0; i < 300; i++) {
    if ((await fetch(origin).catch(() => undefined))?.ok) break;
    if (web.exitCode !== null) assert.fail(logs);
    await delay(100);
  }

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  await context.addCookies(f.cookie.split('; ').map(pair => ({
    name: pair.slice(0, pair.indexOf('=')),
    value: pair.slice(pair.indexOf('=') + 1),
    url: origin,
  })));

  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(origin);

  const userPrompt = 'Question **brute** #1';
  const composer = page.getByRole('textbox', { name: 'Votre message' });
  await composer.fill(userPrompt);
  await page.getByRole('button', { name: 'Envoyer' }).click();

  const assistantArticle = page.getByRole('article', { name: 'Gaia' });
  await assistantArticle.waitFor();
  const copyButton = assistantArticle.getByRole('button', { name: 'Copier', exact: true });
  await copyButton.waitFor();
  await page.getByRole('button', { name: 'Envoyer' }).waitFor();

  const assertCopiedPlainText = async () => {
    await assistantArticle.getByText('Copié', { exact: true }).waitFor();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(clipboard, expectedPlainText);
    assert.doesNotMatch(clipboard, /\*\*|~~|^#|```|<script>|<b>|Copier le code|Copié/m);
  };

  // Click activation.
  await copyButton.click();
  await assertCopiedPlainText();

  // Wait for transient confirmation to reset, then activate via Enter.
  await assistantArticle.getByText('Copié', { exact: true }).waitFor({ state: 'detached' });
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await copyButton.focus();
  assert.equal(await copyButton.evaluate(element => document.activeElement === element), true);
  await copyButton.press('Enter');
  await assertCopiedPlainText();

  // Wait for transient confirmation to reset, then activate via Space.
  await assistantArticle.getByText('Copié', { exact: true }).waitFor({ state: 'detached' });
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await copyButton.press('Space');
  await assertCopiedPlainText();

  // User message edit remains verbatim raw text.
  const userArticle = page.getByRole('article', { name: 'Vous' });
  await userArticle.getByRole('button', { name: 'Modifier', exact: true }).click();
  assert.equal(await composer.inputValue(), userPrompt);
});
