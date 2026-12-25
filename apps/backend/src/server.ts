import { serve } from '@hono/node-server';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { privateChat } from './chat.js';
import { tenantApp } from './app.js';
import { creditsStore } from './credits.js';
import { googleBrokerFetch } from './google-broker-client.js';
import { googleLoginBroker } from './google-login.js';
import { googleToolsBrokerClient } from './google-tools.js';
import { inferenceStore } from './inference.js';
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
const brokerOrigin = process.env.GAIA_GOOGLE_LOGIN_BROKER_ORIGIN;
const brokerTransport = process.env.GAIA_GOOGLE_BROKER_TRANSPORT?.trim() || undefined;
if (brokerTransport && !brokerOrigin) {
  throw new Error('GAIA_GOOGLE_BROKER_TRANSPORT requires GAIA_GOOGLE_LOGIN_BROKER_ORIGIN');
}
const brokerFetch = brokerOrigin ? googleBrokerFetch(brokerOrigin, brokerTransport) : undefined;
const google = brokerOrigin
  ? googleLoginBroker(brokerOrigin, origin, provisionSecret, brokerFetch)
  : undefined;
const toolsBrokerOrigin = process.env.GAIA_GOOGLE_TOOLS_BROKER_ORIGIN ?? brokerOrigin;
const googleToolsBroker = toolsBrokerOrigin
  ? googleToolsBrokerClient(
      toolsBrokerOrigin,
      origin,
      provisionSecret,
      toolsBrokerOrigin === brokerOrigin ? brokerFetch : fetch,
    )
  : undefined;
const rawPort = process.env.PORT ?? '3001';
const port = Number(rawPort);
if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('PORT must be an integer between 0 and 65535');
}

let stopping = false;
const pool = new pg.Pool({ connectionString: required('DATABASE_URL') });
pool.on('error', (error) => {
  if (!stopping) console.error('Gaia postgres pool error', error);
});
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

const credits = creditsStore(database);
const inference = inferenceStore(database, authSecret, { credits });
const chat = privateChat(database, required('DATABASE_URL'), { credits, inference });
await chat.start();
const app = tenantApp(database, origin, authSecret, provisionSecret, google, chat, { credits, inference, googleToolsBroker });
const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (address) => {
  console.log(`Gaia backend listening on port ${address.port}`);
});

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
