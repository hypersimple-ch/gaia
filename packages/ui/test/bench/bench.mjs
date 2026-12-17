// The bench of @gaia/ui: a Next.js page per subject that mounts the components in their states, with the same
// React and the same CSS as the applications (same Next.js, PostCSS and Tailwind, @gaia/ui/styles.css and its
// fonts). It is built as a static export, which `openBench` serves to a browser page itself: no server.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';

const root = import.meta.dirname;
const exported = join(root, 'out');
const origin = 'http://banc.test';
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.txt': 'text/plain',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

// Exports the bench with the Next.js of @gaia/ui; its output is given in the error when it fails.
export async function buildBench() {
  const next = join(createRequire(join(root, '../../package.json')).resolve('next/package.json'), '../dist/bin/next');
  const child = spawn(process.execPath, [next, 'build', root], {
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  const [code] = await once(child, 'close');
  if (code !== 0) throw Error(`Construction du banc d’essai : arrêt ${code}\n${output}`);
}

// A new page of the browser, on the page of the bench at `path` (« /champs »), once its scripts have run;
// `hasTouch` gives it a touch screen, whose pointer is coarse and does not hover.
export async function openBench(browser, path, { width = 1366, height = 768, hasTouch = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch });
  await page.route(`${origin}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    const file = pathname === '/' ? 'index.html' : extname(pathname) ? pathname : `${pathname}.html`;
    try {
      await route.fulfill({ body: await readFile(join(exported, file)), contentType: types[extname(file)] ?? 'application/octet-stream' });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto(`${origin}${path}`);
  await page.waitForFunction(() => document.body.dataset.benchReady === '');
  return page;
}
