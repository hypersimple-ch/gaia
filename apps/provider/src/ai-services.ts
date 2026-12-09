// The common registry of AI services and their named inference connections (ticket #209).
//
// A service is declared once, by the public HTTPS endpoint of an OpenAI-compatible API; that endpoint is
// immutable. A service holds any number of named inference connections, each with its own key: a key is
// written once, encrypted at rest with the console's state key, never returned by a read, never logged, and
// only ever sent to the endpoint its service declares.
//
// Outbound destinations are restricted to that endpoint: a request to any other origin or to another path of
// the same origin is refused before it leaves the console, and redirects are never followed. The only
// exception is a test-only allowlist of origins (GAIA_AI_SERVICE_TEST_ORIGINS), for synthetic services on
// this machine: it is read outside production only, and it opens no destination a declared endpoint does not
// name.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { providerLog } from './log.ts';

export type AiService = { id: string; label: string; endpoint: string };
export type AiConnection = { id: string; serviceId: string; label: string; createdAt: string };

export type AiServiceRegistry = {
  services(): AiService[];
  connections(serviceId: string): AiConnection[];
  declareService(form: URLSearchParams): AiService;
  changeEndpoint(serviceId: string, endpoint: string): never;
  registerConnection(serviceId: string, form: URLSearchParams): AiConnection;
  send(connectionId: string, target: string, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<Response>;
};

export class AiRegistryError extends Error {
  readonly field?: 'label' | 'endpoint' | 'key';
  constructor(message: string, field?: 'label' | 'endpoint' | 'key') {
    super(message);
    this.field = field;
  }
}

const keyRE = /^[\x21-\x7e]{16,512}$/;
const labelRE = /^[^\u0000-\u001f\u007f]{1,80}$/;
// Names that are never a public service: loopback and private-use names.
const privateSuffixes = ['localhost', 'local', 'internal', 'home.arpa'];
const maxOutput = 16 * 1024;

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Variable requise : ${name}`);
  return value;
}

// The origins of synthetic services, named for tests and recipes on this machine; none in production.
function testOrigins() {
  if (process.env.NODE_ENV === 'production') return new Set<string>();
  return new Set((process.env.GAIA_AI_SERVICE_TEST_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean));
}

// The declared endpoint of a service, as it is stored: its origin and its base path, without a trailing
// slash. Null when the address is not a public HTTPS endpoint (or an origin the tests allow).
function declaredEndpoint(input: string) {
  const url = URL.parse(input);
  if (!url) throw new AiRegistryError('Saisissez l’endpoint HTTPS public du service IA.', 'endpoint');
  if (url.username || url.password) throw new AiRegistryError('Un endpoint de service IA ne porte pas d’identifiants.', 'endpoint');
  if (url.search || url.hash) throw new AiRegistryError('Un endpoint de service IA ne porte ni paramètres ni fragment.', 'endpoint');
  if (!testOrigins().has(url.origin)) {
    if (url.protocol !== 'https:') throw new AiRegistryError('L’endpoint d’un service IA doit être en HTTPS.', 'endpoint');
    if (url.port && url.port !== '443') throw new AiRegistryError('L’endpoint d’un service IA n’a pas de port : utilisez le port HTTPS standard.', 'endpoint');
    const host = url.hostname.toLowerCase();
    // An IP literal (v4 or v6), a single-label name or a private-use name is not a public service.
    const publicName = !host.startsWith('[') && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && host.includes('.') &&
      /^[a-z]{2,}$/.test(host.slice(host.lastIndexOf('.') + 1)) && !privateSuffixes.includes(host.slice(host.lastIndexOf('.') + 1));
    if (!publicName) throw new AiRegistryError('L’endpoint d’un service IA doit être une adresse publique : ni boucle locale, ni adresse privée.', 'endpoint');
  }
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path === '/' ? '' : path}`;
}

// Whether an outbound target is the declared endpoint of the service, or a path below it.
function withinEndpoint(endpoint: string, target: string) {
  const declared = new URL(endpoint);
  const url = URL.parse(target);
  if (!url || url.username || url.password) return false;
  if (url.origin !== declared.origin) return false;
  const base = declared.pathname.replace(/\/+$/, '');
  return base === '' || url.pathname === base || url.pathname.startsWith(`${base}/`);
}

export function openAiServices(): AiServiceRegistry {
  const directory = requiredEnv('GAIA_PROVIDER_STATE_DIR');
  const keyHex = requiredEnv('GAIA_PROVIDER_STATE_KEY');
  if (!isAbsolute(directory) || !/^[0-9a-f]{64}$/i.test(keyHex)) {
    throw new Error('Répertoire absolu et clé d’état de 32 octets en hexadécimal requis.');
  }
  const key = Buffer.from(keyHex, 'hex');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const metadata = statSync(directory);
  if (!metadata.isDirectory() || (metadata.mode & 0o077) || (process.getuid && metadata.uid !== process.getuid())) {
    throw new Error('Le répertoire d’état doit appartenir au compte de la console et lui être réservé (0700).');
  }
  const database = new DatabaseSync(join(directory, 'ai-services.sqlite'));
  database.exec(`
    PRAGMA locking_mode = EXCLUSIVE;
    PRAGMA foreign_keys = ON;
    BEGIN EXCLUSIVE;
    CREATE TABLE IF NOT EXISTS ai_service (
      id TEXT PRIMARY KEY, label TEXT NOT NULL, endpoint TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ai_connection (
      id TEXT PRIMARY KEY, service_id TEXT NOT NULL REFERENCES ai_service(id), label TEXT NOT NULL,
      secret BLOB NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS ai_connection_label ON ai_connection(service_id, label);
    -- The endpoint of a declared service never changes, whatever writes to the registry.
    CREATE TRIGGER IF NOT EXISTS ai_service_endpoint_immutable BEFORE UPDATE ON ai_service
      WHEN NEW.endpoint <> OLD.endpoint
      BEGIN SELECT RAISE(ABORT, 'L’endpoint d’un service IA est immuable.'); END;
    COMMIT;
  `);

  function transaction<Result>(work: () => Result): Result {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  function seal(connectionId: string, secret: string) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(`ai-connection:${connectionId}`));
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
  }

  // The key of a connection, for the one request that sends it; it is never kept, returned nor logged.
  function unseal(connectionId: string, blob: Uint8Array) {
    const payload = Buffer.from(blob);
    const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12))
      .setAAD(Buffer.from(`ai-connection:${connectionId}`)).setAuthTag(payload.subarray(12, 28));
    return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8');
  }

  function service(serviceId: string) {
    const row = database.prepare('SELECT id, label, endpoint FROM ai_service WHERE id = ?').get(serviceId) as AiService | undefined;
    if (!row) throw new AiRegistryError('Ce service IA est introuvable.');
    return row;
  }

  function label(form: URLSearchParams, what: string) {
    const value = form.get('label')?.trim() ?? '';
    if (!labelRE.test(value)) throw new AiRegistryError(`Saisissez un nom de ${what} de 1 à 80 caractères, sans caractère de contrôle.`, 'label');
    return value;
  }

  return {
    services() {
      // Plain objects, as a server component passes them to the browser.
      return (database.prepare('SELECT id, label, endpoint FROM ai_service ORDER BY rowid').all() as AiService[])
        .map(({ id, label: name, endpoint }) => ({ id, label: name, endpoint }));
    },
    connections(serviceId: string) {
      return (database.prepare('SELECT id, service_id AS serviceId, label, created_at AS createdAt FROM ai_connection WHERE service_id = ? ORDER BY rowid')
        .all(serviceId) as AiConnection[])
        .map(({ id, serviceId: own, label: name, createdAt }) => ({ id, serviceId: own, label: name, createdAt }));
    },
    declareService(form: URLSearchParams) {
      const name = label(form, 'service IA');
      const endpoint = declaredEndpoint(form.get('endpoint')?.trim() ?? '');
      const id = randomBytes(12).toString('hex');
      const created: AiService = { id, label: name, endpoint };
      transaction(() => {
        database.prepare('INSERT INTO ai_service (id, label, endpoint, created_at) VALUES (?, ?, ?, ?)')
          .run(id, name, endpoint, new Date().toISOString());
      });
      return created;
    },
    changeEndpoint() {
      throw new AiRegistryError('L’endpoint d’un service IA est immuable : déclarez un autre service pour une autre adresse.', 'endpoint');
    },
    registerConnection(serviceId: string, form: URLSearchParams) {
      const name = label(form, 'connexion d’inférence');
      const secret = form.get('key') ?? '';
      if (!keyRE.test(secret)) throw new AiRegistryError('La clé doit compter de 16 à 512 caractères imprimables, sans espace.', 'key');
      const id = randomBytes(12).toString('hex');
      const createdAt = new Date().toISOString();
      transaction(() => {
        service(serviceId);
        if (database.prepare('SELECT id FROM ai_connection WHERE service_id = ? AND label = ?').get(serviceId, name)) {
          throw new AiRegistryError('Ce nom de connexion existe déjà pour ce service : choisissez-en un autre.', 'label');
        }
        database.prepare('INSERT INTO ai_connection (id, service_id, label, secret, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(id, serviceId, name, seal(id, secret), createdAt);
      });
      return { id, serviceId, label: name, createdAt };
    },
    async send(connectionId, target, init = {}) {
      const row = database.prepare(`
        SELECT ai_service.endpoint, ai_connection.secret FROM ai_connection JOIN ai_service ON ai_service.id = ai_connection.service_id
        WHERE ai_connection.id = ?
      `).get(connectionId) as { endpoint: string; secret: Uint8Array } | undefined;
      if (!row) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
      if (!withinEndpoint(row.endpoint, target)) {
        throw new AiRegistryError('Destination refusée : la clé n’est envoyée qu’à l’endpoint déclaré du service.', 'endpoint');
      }
      let secret: string;
      try {
        secret = unseal(connectionId, row.secret);
      } catch {
        providerLog('Clé de connexion d’inférence illisible : vérifiez la clé d’état de la console.', 'error');
        throw new AiRegistryError('La clé de cette connexion est illisible. Vérifiez la clé d’état de la console.');
      }
      const headers = new Headers(init.headers);
      headers.set('authorization', `Bearer ${secret}`);
      secret = '';
      // A redirect would carry the key to an address the service never declared: it is never followed.
      return fetch(target, {
        method: init.method ?? 'GET', body: init.body, headers, redirect: 'error', cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      });
    },
  };
}

// What a caller may read of a response of a service: its body, capped, as JSON.
export async function readServiceJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new AiRegistryError('Réponse du service IA vide.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxOutput) throw new AiRegistryError('Réponse du service IA trop grande.');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}
