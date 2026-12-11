import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

async function installBrowser(signal) {
  const timeout = AbortSignal.timeout(300_000);
  const stopped = signal ? AbortSignal.any([signal, timeout]) : timeout;
  stopped.throwIfAborted();
  const child = spawn('pnpm', ['exec', 'playwright', 'install', 'chromium'], { detached: true, stdio: 'inherit' });
  const cancel = () => {
    if (!child.pid) return;
    try { process.kill(-child.pid, 'SIGTERM'); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  };
  stopped.addEventListener('abort', cancel, { once: true });
  try {
    const [code, termination] = await once(child, 'close');
    stopped.throwIfAborted();
    if (code !== 0) throw Error(`Installation de Chromium : arrêt ${code ?? termination}`);
  } finally {
    stopped.removeEventListener('abort', cancel);
  }
}

// Whether a preview shows its own browser window: `terminal` says that the output is one, `platform` is
// `process.platform`. macOS always has a display; elsewhere one is only known through X11 or Wayland.
export function opensPreviewWindow({ terminal, platform, env }) {
  return Boolean(terminal && (platform === 'darwin' || env.DISPLAY || env.WAYLAND_DISPLAY));
}

export async function launchPreviewBrowser({ headless = true, args, signal } = {}) {
  signal?.throwIfAborted();
  if (!existsSync(chromium.executablePath())) {
    await installBrowser(signal);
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
