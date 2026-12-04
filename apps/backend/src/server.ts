import { serve } from '@hono/node-server';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { privateChat } from './chat.js';
import { tenantApp } from './app.js';
import { googleLogin } from './google-login.js';
import { purgeExpiredAdminEvents } from './journal-retention.js';
import { migrate } from './migrate.js';
import type { TenantDatabase } from './store.js';

function required(key: string) {
  const value = process.env[key];
  if (!value?.trim()) throw new Error(`${key} is required`);
  return value;
}

const publicUrl = new URL(required('PUBLIC_ORIGIN'));
if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.username || publicUrl.password ||
  publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash) {
  throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin without credentials, path, query or fragment');
}
const origin = publicUrl.origin;
const authSecret = required('BETTER_AUTH_SECRET');
if (authSecret.length < 32) throw new Error('BETTER_AUTH_SECRET must contain at least 32 characters');
const provisionSecret = required('PROVISION_SECRET');
const googleEnabled = process.env.GOOGLE_LOGIN_ENABLED ?? 'false';
if (googleEnabled !== 'true' && googleEnabled !== 'false') {
  throw new Error('GOOGLE_LOGIN_ENABLED must be true or false');
}
const google = googleEnabled === 'true'
  ? googleLogin(origin, required('GOOGLE_LOGIN_CLIENT_ID'), required('GOOGLE_LOGIN_CLIENT_SECRET'))
  : undefined;
const rawPort = process.env.PORT ?? '3001';
const port = Number(rawPort);
if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('PORT must be an integer between 0 and 65535');
}

const pool = new pg.Pool({ connectionString: required('DATABASE_URL') });
const database = new Kysely<TenantDatabase>({ dialect: new PostgresDialect({ pool }) });
try {
  // The local dev provisioner boots the pinned production release first. Reloads
  // must not apply source migrations that release cannot run after dev stops.
  if (process.env.NODE_ENV !== 'development' || process.env.GAIA_DEV_SCHEMA_PREPARED !== 'yes') {
    await migrate(database, origin, authSecret);
  }
  await purgeExpiredAdminEvents(database);
} catch (error) {
  await database.destroy();
  throw error;
}

const chat = privateChat(database, required('DATABASE_URL'));
await chat.start();
const app = tenantApp(database, origin, authSecret, provisionSecret, google, chat);
const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (address) => {
  console.log(`Gaia backend listening on port ${address.port}`);
});

let stopping = false;
let journalTimer: NodeJS.Timeout;
function scheduleJournalPurge() {
  journalTimer = setTimeout(async () => {
    try {
      await purgeExpiredAdminEvents(database);
    } catch (error) {
      console.error('Gaia journal purge failed', error);
    } finally {
      if (!stopping) scheduleJournalPurge();
    }
  }, 15 * 60_000);
}
scheduleJournalPurge();

function stop() {
  if (stopping) return;
  stopping = true;
  clearTimeout(journalTimer);
  server.close(async () => {
    try { await chat.close(); }
    finally { await database.destroy(); }
  });
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
