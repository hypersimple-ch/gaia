import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const secret = 'regression-only-provisioning-secret';
const email = 'markdown@example.test';
const password = 'Markdown-regression-passphrase';

const CODE_BLOCK_TEXT = [
  'const greeting = "bonjour";',
  'const long_spaceless_token_0123456789_abcdefghijklmnopqrstuvwxyz_ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789_abcdefghijklmnopqrstuvwxyz = true;',
].join('\n');

const STREAM_FIRST_CHUNK = '## Synthèse\n\n**En direct** avec `code` et **gras incomplet';
const STREAM_REMAINING_MARKDOWN = [
  '**.\n\n',
  '# Titre principal\n\n',
  '### Sous-titre\n\n',
  'Texte avec *italique*, ~~barré~~ et `inline_code()`.\n\n',
  '- Point un\n',
  '  - Sous-point imbriqué\n',
  '1. Étape un\n',
  '2. Étape deux\n\n',
  '- [x] Tâche terminée\n',
  '- [ ] Tâche à faire\n\n',
  '> Citation importante du rapport.\n\n',
  '---\n\n',
  'Liens : [Guide HTTPS](https://example.test/guide), ',
  '[Statut HTTP](  HTTP://example.test/status  ), ',
  '[Courriel](mailto:aide@example.test), ',
  '[Lien JS dangereux](javascript:alert(1)), ',
  '[Lien Data dangereux](data:text/html,<script>alert(1)</script>).\n\n',
  'HTML brut : <script>window.__gaiaXss=1</script> <img src="x" onerror="window.__gaiaXss=2"> <div class="raw-html-injected">Non interprété</div>\n\n',
  '| Colonne A | Colonne B | Colonne C | Colonne D | Colonne E | Colonne F | Colonne G |\n',
  '| --- | --- | --- | --- | --- | --- | --- |\n',
  '| ValeurAlphaLongue | ValeurBravoLongue | ValeurCharlieLongue | ValeurDeltaLongue | ValeurEchoLongue | ValeurFoxtrotLongue | ValeurGolfLongue |\n\n',
  '```ts\n',
  `${CODE_BLOCK_TEXT}\n`,
  '```\n',
];

async function fixture(t, { origin }) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to disposable PostgreSQL');
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const name = `gaia_markdown_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE DATABASE ${name}`);
  const connection = new URL(process.env.TEST_DATABASE_URL);
  connection.pathname = `/${name}`;

  let releaseFirstStream;
  const firstStreamOpened = new Promise(resolve => {
    releaseFirstStream = resolve;
  });
  let continueFirstStream;
  const waitFirstStreamContinue = new Promise(resolve => {
    continueFirstStream = resolve;
  });
  let releaseCodeStream;
  const codeStreamOpened = new Promise(resolve => {
    releaseCodeStream = resolve;
  });
  let continueCodeStream;
  const waitCodeStreamContinue = new Promise(resolve => {
    continueCodeStream = resolve;
  });

  const inference = createServer(async (req, res) => {
    let contents = '';
    for await (const chunk of req) contents += chunk;
    const input = JSON.parse(contents);
    const message = input.messages.filter(m => m.role === 'user').at(-1).content;
    const text = JSON.stringify(message);

    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const writeChunk = (choices, usage) => {
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify({
        id: `synthetic-${Date.now()}`,
        object: 'chat.completion.chunk',
        created: 1,
        model: input.model,
        choices,
        ...(usage ? { usage } : {}),
      })}\n\n`);
    };

    if (text.includes('interrompre')) {
      writeChunk([{ index: 0, delta: { role: 'assistant', content: '### Réponse interrompue\n\nContenu **formaté** avant arrêt.\n\n```sh\necho "interrompu"\n```' }, finish_reason: null }]);
      req.on('close', () => { if (!res.writableEnded) res.end(); });
      return;
    }

    if (text.includes('streaming-code')) {
      writeChunk([{ index: 0, delta: { role: 'assistant', content: '```js\nconst streamingLine = 1;\n' }, finish_reason: null }]);
      releaseCodeStream();
      await waitCodeStreamContinue;
      writeChunk([{ index: 0, delta: { content: 'const streamingDone = 2;\n```\n' }, finish_reason: null }]);
      writeChunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
      writeChunk([], { prompt_tokens: 5, completion_tokens: 10, total_tokens: 15 });
      res.end('data: [DONE]\n\n');
      return;
    }

    writeChunk([{ index: 0, delta: { role: 'assistant', content: STREAM_FIRST_CHUNK }, finish_reason: null }]);
    releaseFirstStream();
    await waitFirstStreamContinue;
    for (const part of STREAM_REMAINING_MARKDOWN) {
      writeChunk([{ index: 0, delta: { content: part }, finish_reason: null }]);
    }
    writeChunk([{ index: 0, delta: {}, finish_reason: 'stop' }]);
    writeChunk([], { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 });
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
    continueFirstStream();
    continueCodeStream();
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

  let cookie;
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

  const provision = await request('/api/provision', { name: 'MarkdownTest', color: '#315c49', email }, 'POST', { authorization: `Bearer ${secret}` });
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
  assert.equal((await request('/api/inference/connections/conn-markdown', { label: 'Fixture', endpoint: `${inferenceOrigin}/v1`, key: 'cle-markdown-test-0123456789' }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  assert.equal((await request('/api/inference/routes/route-markdown', {
    connectionId: 'conn-markdown', model: 'fixture/chat-20261204', usage: 'chat', name: 'Gaia Flash',
    inputCreditsPerMillion: 1_000_000, outputCreditsPerMillion: 2_000_000,
  }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);
  assert.equal((await request('/api/inference/chat-catalogue', { descriptions: { 'route-markdown': 'Chat' }, defaultRouteId: 'route-markdown', fallbackOrder: [] }, 'PUT', { authorization: `Bearer ${secret}` })).status, 200);

  return {
    port,
    origin,
    cookie,
    firstStreamOpened,
    continueFirstStream,
    codeStreamOpened,
    continueCodeStream,
  };
}

test('web: assistant responses render live GFM Markdown safely while keeping user messages verbatim', { timeout: 120_000, skip: process.env.GAIA_CHAT_WEB_RECIPE !== 'yes' }, async t => {
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = `http://localhost:${port}`;
  const f = await fixture(t, { origin });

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
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  await context.addCookies(f.cookie.split('; ').map(pair => ({
    name: pair.slice(0, pair.indexOf('=')),
    value: pair.slice(pair.indexOf('=') + 1),
    url: origin,
  })));
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.goto(origin);

  const userPrompt = 'Question avec **gras**, # titre, - liste et `code`';
  await page.getByRole('textbox', { name: 'Votre message' }).fill(userPrompt);
  await page.getByRole('button', { name: 'Envoyer' }).click();

  await f.firstStreamOpened;

  const userArticle = page.getByRole('article', { name: 'Vous' });
  await userArticle.getByText(userPrompt, { exact: true }).waitFor();
  assert.equal(await userArticle.locator('strong, h1, ul, code').count(), 0);

  const assistantArticle = page.getByRole('article', { name: 'Gaia' });
  const markdownRoot = assistantArticle.locator('.chat-message-markdown');
  await markdownRoot.locator('h2', { hasText: 'Synthèse' }).waitFor();
  await markdownRoot.locator('strong', { hasText: 'En direct' }).waitFor();
  await markdownRoot.locator('strong', { hasText: 'gras incomplet' }).waitFor();
  await markdownRoot.locator('code', { hasText: 'code' }).waitFor();
  await markdownRoot.locator('.gaia-markdown > p .chat-writing-cursor').waitFor();
  assert.equal(await markdownRoot.locator('.gaia-markdown + .chat-writing-cursor').count(), 0);

  // Streaming renders heading and unclosed bold without leaking raw ## or ** markers, with cursor inline.
  const midStreamText = await markdownRoot.innerText();
  assert.equal(midStreamText.includes('## Synthèse'), false);
  assert.equal(midStreamText.includes('**'), false);
  const cursorInline = await markdownRoot.evaluate(root => {
    const strong = Array.from(root.querySelectorAll('strong')).find(el => el.textContent === 'gras incomplet');
    const cursor = root.querySelector('.chat-writing-cursor');
    if (!strong || !cursor) return null;
    const strongRect = strong.getBoundingClientRect();
    const cursorRect = cursor.getBoundingClientRect();
    return {
      sameLine: Math.abs(cursorRect.top - strongRect.top) < strongRect.height,
      cursorAfterText: cursorRect.left >= strongRect.right - 1,
    };
  });
  assert.deepEqual(cursorInline, { sameLine: true, cursorAfterText: true });

  f.continueFirstStream();
  await assistantArticle.locator('.chat-writing-cursor').waitFor({ state: 'detached' });

  // Verify semantic GFM elements after completion.
  await markdownRoot.locator('h1', { hasText: 'Titre principal' }).waitFor();
  await markdownRoot.locator('h3', { hasText: 'Sous-titre' }).waitFor();
  await markdownRoot.locator('em', { hasText: 'italique' }).waitFor();
  await markdownRoot.locator('del', { hasText: 'barré' }).waitFor();
  await markdownRoot.locator('code', { hasText: 'inline_code()' }).waitFor();
  await markdownRoot.locator('ul > li', { hasText: 'Point un' }).waitFor();
  await markdownRoot.locator('ul ul > li', { hasText: 'Sous-point imbriqué' }).waitFor();
  await markdownRoot.locator('ol > li', { hasText: 'Étape un' }).waitFor();
  assert.equal(await markdownRoot.locator('input[type="checkbox"]:checked').count(), 1);
  assert.equal(await markdownRoot.locator('input[type="checkbox"]:not(:checked)').count(), 1);
  await markdownRoot.locator('blockquote', { hasText: 'Citation importante du rapport.' }).waitFor();
  assert.equal(await markdownRoot.locator('hr').count(), 1);

  // Verify safe links, attributes, and tenant primary color (#315c49 -> rgb(49, 92, 73)).
  const links = markdownRoot.locator('a');
  assert.equal(await links.count(), 3);
  for (const [index, expectedHref] of [
    'https://example.test/guide',
    'http://example.test/status',
    'mailto:aide@example.test',
  ].entries()) {
    const link = links.nth(index);
    assert.equal(await link.getAttribute('href'), expectedHref);
    assert.equal(await link.getAttribute('target'), '_blank');
    const rel = (await link.getAttribute('rel')) ?? '';
    assert.ok(rel.includes('noopener') && rel.includes('noreferrer'), `Expected noopener noreferrer, got ${rel}`);
    const color = await link.evaluate(el => getComputedStyle(el).color);
    assert.equal(color, 'rgb(49, 92, 73)');
  }

  // Verify unsafe URLs and raw HTML are neutralized.
  const unsafeJs = markdownRoot.locator('.gaia-markdown-unsafe-link', { hasText: 'Lien JS dangereux' });
  await unsafeJs.waitFor();
  assert.equal(await unsafeJs.evaluate(el => el.tagName), 'SPAN');
  assert.equal(await unsafeJs.getAttribute('role'), null);
  await markdownRoot.locator('.gaia-markdown-unsafe-link', { hasText: 'Lien Data dangereux' }).waitFor();
  assert.equal(await markdownRoot.locator('a[href^="javascript:"], a[href^="data:"]').count(), 0);
  assert.equal(await markdownRoot.locator('script, img, .raw-html-injected').count(), 0);
  assert.equal(await page.evaluate(() => window.__gaiaXss), undefined);
  await markdownRoot.getByText('<div class="raw-html-injected">Non interprété</div>').waitFor();

  // Verify keyboard Tab focus order and visible focus ring on Markdown links.
  const firstLink = links.first();
  await firstLink.focus();
  await page.keyboard.press('Tab');
  const secondFocused = await links.nth(1).evaluate(el => document.activeElement === el);
  assert.equal(secondFocused, true);
  const focusOutline = await links.nth(1).evaluate(el => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  assert.notEqual(focusOutline.style, 'none');
  assert.notEqual(focusOutline.width, '0px');

  // Verify table wrapper, fenced code block, copy interactions, and 390 px layout without page horizontal overflow.
  const tableScroll = markdownRoot.locator('.gaia-markdown-table-scroll');
  assert.equal(await tableScroll.locator('table.gaia-markdown-table').count(), 1);
  assert.equal(await tableScroll.locator('table.gaia-table').count(), 0);

  const codeBlock = markdownRoot.locator('.gaia-markdown-code-block');
  assert.equal(await codeBlock.count(), 1);
  const codePre = codeBlock.locator('pre.gaia-markdown-pre');
  const codeEl = codePre.locator('code');
  await codeEl.waitFor();
  assert.equal(await codeEl.locator('span').count(), 0);
  assert.equal((await codeEl.innerText()).includes('```'), false);

  const codeCopyButton = codeBlock.getByRole('button', { name: 'Copier le code', exact: true });
  // A copy made, the pictogram of the button is a tick for two seconds, and « Copié » is said, not shown (#369).
  const codeCopyStatus = codeBlock.getByRole('status');
  const codeCopyTick = codeCopyButton.locator('use[href$="#coche"]');
  const codeCopied = async () => {
    await codeCopyTick.waitFor();
    assert.equal(await codeCopyStatus.textContent(), 'Copié');
  };
  assert.equal(await codeCopyStatus.textContent(), '');
  assert.equal(await codeCopyTick.count(), 0);

  // Click copy button -> exact raw code copied + transient tick and "Copié" announcement.
  await codeCopyButton.click();
  await codeCopied();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), CODE_BLOCK_TEXT);
  await codeCopyTick.waitFor({ state: 'detached', timeout: 5_000 });
  assert.equal(await codeCopyStatus.textContent(), '');

  // Keyboard Tab focus order from last Markdown link -> Enter activates copy -> Space activates copy.
  await links.last().focus();
  let reachedCopyButton = false;
  for (let step = 0; step < 3; step++) {
    await page.keyboard.press('Tab');
    if (await codeCopyButton.evaluate(el => document.activeElement === el)) {
      reachedCopyButton = true;
      break;
    }
  }
  assert.equal(reachedCopyButton, true);
  const codeCopyFocusOutline = await codeCopyButton.evaluate(el => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  assert.notEqual(codeCopyFocusOutline.style, 'none');
  assert.notEqual(codeCopyFocusOutline.width, '0px');

  await page.evaluate(() => navigator.clipboard.writeText('stale-before-enter'));
  await page.keyboard.press('Enter');
  await codeCopied();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), CODE_BLOCK_TEXT);
  await codeCopyTick.waitFor({ state: 'detached', timeout: 5_000 });

  await page.evaluate(() => navigator.clipboard.writeText('stale-before-space'));
  await page.keyboard.press('Space');
  await codeCopied();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), CODE_BLOCK_TEXT);

  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileMetrics = await page.evaluate(() => {
    const scrollBox = document.querySelector('.gaia-markdown-table-scroll');
    const pre = document.querySelector('.gaia-markdown-pre');
    return {
      docOverflow: document.documentElement.scrollWidth > window.innerWidth,
      tableScrollsInternally: scrollBox ? scrollBox.scrollWidth > scrollBox.clientWidth : false,
      preScrollsInternally: pre ? pre.scrollWidth > pre.clientWidth : false,
    };
  });
  assert.equal(mobileMetrics.docOverflow, false);
  assert.equal(mobileMetrics.tableScrollsInternally, true);
  assert.equal(mobileMetrics.preScrollsInternally, true);
  await page.setViewportSize(desktop);

  // Verify stopped response and conversation variants render formatted Markdown and fenced code blocks.
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.getByRole('textbox', { name: 'Votre message' }).fill('Demande à interrompre');
  await page.getByRole('button', { name: 'Envoyer la modification' }).click();
  await markdownRoot.locator('h3', { hasText: 'Réponse interrompue' }).waitFor();
  await page.getByRole('button', { name: 'Arrêter', exact: true }).click();
  await page.getByText('Génération arrêtée.').waitFor();
  await markdownRoot.locator('strong', { hasText: 'formaté' }).waitFor();
  await markdownRoot.locator('.gaia-markdown-code-block pre.gaia-markdown-pre code', { hasText: 'echo "interrompu"' }).waitFor();
  await markdownRoot.locator('.gaia-markdown-code-block').getByRole('button', { name: 'Copier le code', exact: true }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'echo "interrompu"');

  // Switch back to first variant and verify rich Markdown + fenced code block are rendered.
  await page.getByRole('button', { name: 'Variante précédente', exact: true }).click();
  await markdownRoot.locator('h1', { hasText: 'Titre principal' }).waitFor();
  await markdownRoot.locator('table.gaia-markdown-table').waitFor();
  await markdownRoot.locator('.gaia-markdown-code-block pre.gaia-markdown-pre code').waitFor();

  // Verify streaming fenced code block renders cleanly mid-stream and completes accurately, plus copy error relay.
  await page.getByRole('button', { name: 'Nouvelle conversation' }).click();
  await page.getByRole('textbox', { name: 'Votre message' }).fill('streaming-code');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await f.codeStreamOpened;
  const streamingCodeBlock = markdownRoot.locator('.gaia-markdown-code-block');
  await streamingCodeBlock.locator('pre.gaia-markdown-pre code', { hasText: 'const streamingLine = 1;' }).waitFor();
  await streamingCodeBlock.locator('pre.gaia-markdown-pre code .chat-writing-cursor').waitFor();
  assert.equal(await markdownRoot.locator('.gaia-markdown + .chat-writing-cursor').count(), 0);
  assert.equal((await streamingCodeBlock.locator('pre.gaia-markdown-pre code').innerText()).includes('```'), false);

  f.continueCodeStream();
  await assistantArticle.locator('.chat-writing-cursor').waitFor({ state: 'detached' });
  await streamingCodeBlock.locator('pre.gaia-markdown-pre code', { hasText: 'const streamingDone = 2;' }).waitFor();
  await streamingCodeBlock.getByRole('button', { name: 'Copier le code', exact: true }).click();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    'const streamingLine = 1;\nconst streamingDone = 2;',
  );

  // Clipboard write failure relays to the web app error banner.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('denied')) },
    });
  });
  await streamingCodeBlock.getByRole('button', { name: 'Copier le code', exact: true }).click();
  await page.locator('.chat-composer-status[data-error]').getByText('Copie impossible.').waitFor();
});
