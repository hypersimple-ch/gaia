import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

const execute = promisify(execFile);

export async function launchPreviewBrowser({ headless = true, args, signal } = {}) {
  signal?.throwIfAborted();
  if (!existsSync(chromium.executablePath())) {
    await execute('pnpm', ['exec', 'playwright', 'install', 'chromium'], { signal, timeout: 300_000 });
  }
  signal?.throwIfAborted();
  const browser = await chromium.launch({ headless, channel: 'chromium', args, timeout: 30_000,
    handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
  const close = () => { void browser.close().catch(() => {}); };
  if (signal?.aborted) {
    await browser.close();
    signal.throwIfAborted();
  }
  signal?.addEventListener('abort', close, { once: true });
  browser.once('disconnected', () => signal?.removeEventListener('abort', close));
  return browser;
}
