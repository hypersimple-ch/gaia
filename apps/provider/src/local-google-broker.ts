import { once } from 'node:events';
import { chmodSync, lstatSync, mkdirSync, unlinkSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { join } from 'node:path';
import {
  isLocalGoogleBrokerOrigin,
  localGoogleBrokerSocketDir,
  localGoogleBrokerSocketName,
} from '@gaia/provisioning/broker-origin';
import type { GoogleBroker } from './google-broker.ts';
import type { GoogleToolsBroker } from './google-tools-broker.ts';

const maxBodyBytes = 4096;
const commonHeaders = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

const loginPaths = new Set(['/api/google/start', '/api/google/redeem']);
const toolsPaths = new Set([
  '/api/google-tools/start',
  '/api/google-tools/redeem',
  '/api/google-tools/refresh',
]);

export type LocalGoogleBrokers = {
  googleBroker?: GoogleBroker;
  googleToolsBroker?: GoogleToolsBroker;
};

class PayloadTooLargeError extends Error {}

function ensureSafeDirectory(path: string, uid: number, mode: number, forbidden: number) {
  if (!lstatSync(path, { throwIfNoEntry: false })) {
    try { mkdirSync(path, { mode }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    chmodSync(path, mode);
  }
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== uid || (stat.mode & forbidden) !== 0) {
    throw new Error(`Chemin de socket Google local non sûr\u00a0: ${path}.`);
  }
}

export function ensureLocalGoogleBrokerSocketDir(origin: string, uid: number): string {
  ensureSafeDirectory(`/tmp/gaia-local-${uid}`, uid, 0o700, 0o077);
  const socketDir = localGoogleBrokerSocketDir(origin, uid);
  ensureSafeDirectory(socketDir, uid, 0o750, 0o027);
  return socketDir;
}

async function readBoundedBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > limit) throw new PayloadTooLargeError();
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size);
}

export async function startLocalGoogleBroker(
  origin: string,
  getBrokers: () => LocalGoogleBrokers,
  options?: { uid?: number; platform?: NodeJS.Platform; socketPath?: string; onError?: (error: unknown) => void },
): Promise<{ socketPath: string; close(): Promise<void> } | null> {
  const platform = options?.platform ?? process.platform;
  if (platform !== 'linux' || !isLocalGoogleBrokerOrigin(origin)) return null;
  const uid = options?.uid ?? process.getuid?.();
  if (typeof uid !== 'number') return null;

  const socketPath = options?.socketPath ?? join(ensureLocalGoogleBrokerSocketDir(origin, uid), localGoogleBrokerSocketName);
  const existing = lstatSync(socketPath, { throwIfNoEntry: false });
  if (existing) {
    if (!existing.isSocket() || existing.uid !== uid || existing.nlink !== 1) {
      throw new Error(`Socket Google local non sûr\u00a0: ${socketPath}.`);
    }
    unlinkSync(socketPath);
  }

  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
    try {
      const path = req.url ?? '';
      const isLogin = loginPaths.has(path);
      const isTools = toolsPaths.has(path);
      if (!isLogin && !isTools) {
        res.writeHead(404, commonHeaders).end();
        return;
      }
      if (req.method !== 'POST') {
        res.writeHead(405, commonHeaders).end();
        return;
      }
      const brokers = getBrokers();
      const broker = isLogin ? brokers.googleBroker : brokers.googleToolsBroker;
      if (!broker) {
        res.writeHead(503, commonHeaders).end();
        return;
      }
      let body: Buffer;
      try {
        body = await readBoundedBody(req, maxBodyBytes);
      } catch (error) {
        if (error instanceof PayloadTooLargeError) {
          if (!res.headersSent) {
            res.writeHead(413, { ...commonHeaders, Connection: 'close' }).end();
            res.once('finish', () => req.destroy());
          }
          return;
        }
        throw error;
      }
      const headers = new Headers();
      if (typeof req.headers.authorization === 'string') headers.set('authorization', req.headers.authorization);
      if (typeof req.headers['content-type'] === 'string') headers.set('content-type', req.headers['content-type']);
      const response = await broker(new Request(`${origin}${path}`, {
        method: 'POST',
        headers,
        body: new Uint8Array(body),
      }));
      const replyHeaders: Record<string, string> = { ...commonHeaders };
      for (const name of ['content-type', 'cache-control', 'referrer-policy']) {
        const value = response.headers.get(name);
        if (value) replyHeaders[name] = value;
      }
      const payload = Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status, replyHeaders).end(payload);
    } catch (error) {
      options?.onError?.(error);
      if (res.headersSent) res.destroy();
      else res.writeHead(500, commonHeaders).end();
    }
  });

  server.listen(socketPath);
  await once(server, 'listening');
  chmodSync(socketPath, 0o660);

  let closed = false;
  return {
    socketPath,
    async close() {
      if (closed) return;
      closed = true;
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      const current = lstatSync(socketPath, { throwIfNoEntry: false });
      if (current?.isSocket() && current.uid === uid && current.nlink === 1) {
        try { unlinkSync(socketPath); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
    },
  };
}
