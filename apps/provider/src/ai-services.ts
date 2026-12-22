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
export type AiConnection = { id: string; serviceId: string; label: string; disabledAt?: string; createdAt: string };

// A price as a service publishes it: an amount, in a currency, for a unit of what is billed. A model whose
// service publishes no usable price has none: its price is « non communiqué ».
export type PublishedPrice = { direction: 'input' | 'output'; amount: string; currency: string; unit: string };

// What a service declares of a model for a key: its identifier, and the metadata it publishes with it. A
// limit or a capability the service does not publish is null or absent; nothing is guessed. `priceLabel`
// tells the published prices in words; it is « non communiqué » when the service publishes none.
export type DiscoveredModel = {
  id: string;
  ownedBy: string | null;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
  prices: PublishedPrice[];
  priceLabel: string;
};

// A model the operator pre-registered in the common registry, for one connection: what its service
// published of it at the time, and whether the last successful discovery still listed it. A model that
// disappeared is kept, unavailable, and said to be missing since the discovery that no longer saw it.
export type AiRegisteredModel = {
  id: string;
  connectionId: string;
  serviceId: string;
  modelId: string;
  ownedBy: string | null;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
  prices: PublishedPrice[];
  priceLabel: string;
  available: boolean;
  missingSince: string | null;
  createdAt: string;
};

// What the registry knows of the models a connection's key gives access to: the last list the service
// answered, when it answered it, and the last failure, which never erases the list.
export type AiModelDiscovery = {
  connectionId: string;
  refreshedAt: string | null;
  failedAt: string | null;
  failure: string | null;
  models: DiscoveredModel[];
};

// An espace d'entreprise concerned by a connection or a pre-registered model: one whose assignments use it.
export type RegistrySpace = { slug: string; name: string };

// The refusal of a deletion still assigned in at least one espace (ticket #215): the spaces are named.
function refusal(what: string, spaces: RegistrySpace[]) {
  return `${what} dans au moins un espace\u00a0: ${spaces.map((space) => `«\u00a0${space.name}\u00a0» (${space.slug})`).join(', ')}. Retirez d’abord ces affectations.`;
}

export type AiServiceRegistry = {
  services(): AiService[];
  connections(serviceId: string): AiConnection[];
  declareService(form: URLSearchParams): AiService;
  changeEndpoint(serviceId: string, endpoint: string): never;
  connection(connectionId: string): AiConnection;
  registerConnection(serviceId: string, form: URLSearchParams): AiConnection;
  prepareRotationPush(connectionId: string, form: URLSearchParams): { id: string; label: string; endpoint: string; key: string };
  rotateConnectionKey(connectionId: string, form: URLSearchParams): AiConnection;
  markConnectionDisabled(connectionId: string): AiConnection;
  send(connectionId: string, target: string, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<Response>;
  discovery(connectionId: string): AiModelDiscovery;
  discoverModels(connectionId: string): Promise<AiModelDiscovery>;
  models(connectionId?: string): AiRegisteredModel[];
  registerModel(connectionId: string, form: URLSearchParams): AiRegisteredModel;
  // What the console pushes to a tenant instance for one connection (ADR 0001): its id, its label, the
  // immutable endpoint its service declares, and its key decrypted on the fly for the one request that
  // carries it. The payload is write-only: it is never returned by a read nor logged.
  connectionPush(connectionId: string): { id: string; label: string; endpoint: string; key: string };
  // Deleting a pre-registered model or an inference connection (ticket #215). `assignedIn` names the espaces
  // whose assignments still use the target: a non-empty answer refuses the deletion, which the caller turns
  // into a conflict naming those spaces. A disappeared model stays refused while it is still assigned.
  deleteModel(modelId: string, assignedIn: (target: { connectionId: string; model: string }) => RegistrySpace[]): void;
  deleteConnection(connectionId: string, assignedIn: (target: { connectionId: string }) => RegistrySpace[]): void;
};

export class AiRegistryError extends Error {
  readonly field?: 'label' | 'endpoint' | 'key' | 'model';
  constructor(message: string, field?: 'label' | 'endpoint' | 'key' | 'model') {
    super(message);
    this.field = field;
  }
}

const keyRE = /^[\x21-\x7e]{16,512}$/;
const labelRE = /^[^\u0000-\u001f\u007f]{1,80}$/;
// Names that are never a public service: loopback and private-use names.
const privateSuffixes = ['localhost', 'local', 'internal', 'home.arpa'];
const maxOutput = 16 * 1024;
// A list of models is larger than any other answer a service gives: it is read whole, up to this many bytes.
const maxModelList = 2 * 1024 * 1024;
const modelIdRE = /^[\x21-\x7e]{1,200}$/;

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Variable requise\u00a0: ${name}`);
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
    if (url.port && url.port !== '443') throw new AiRegistryError('L’endpoint d’un service IA n’a pas de port\u00a0: utilisez le port HTTPS standard.', 'endpoint');
    const host = url.hostname.toLowerCase();
    // An IP literal (v4 or v6), a single-label name or a private-use name is not a public service.
    const publicName = !host.startsWith('[') && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) && host.includes('.') &&
      /^[a-z]{2,}$/.test(host.slice(host.lastIndexOf('.') + 1)) && !privateSuffixes.includes(host.slice(host.lastIndexOf('.') + 1));
    if (!publicName) throw new AiRegistryError('L’endpoint d’un service IA doit être une adresse publique\u00a0: ni boucle locale, ni adresse privée.', 'endpoint');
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
      secret BLOB NOT NULL, disabled_at TEXT, created_at TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS ai_connection_label ON ai_connection(service_id, label);
    CREATE TABLE IF NOT EXISTS ai_model_discovery (
      connection_id TEXT PRIMARY KEY REFERENCES ai_connection(id), refreshed_at TEXT, failed_at TEXT, failure TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ai_model (
      id TEXT PRIMARY KEY, connection_id TEXT NOT NULL REFERENCES ai_connection(id), service_id TEXT NOT NULL REFERENCES ai_service(id),
      model_id TEXT NOT NULL, owned_by TEXT, capabilities TEXT NOT NULL, context_window INTEGER, max_output_tokens INTEGER,
      prices TEXT NOT NULL, available INTEGER NOT NULL DEFAULT 1, missing_since TEXT, created_at TEXT NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS ai_model_connection_model ON ai_model(connection_id, model_id);
    CREATE TABLE IF NOT EXISTS ai_discovered_model (
      connection_id TEXT NOT NULL REFERENCES ai_connection(id), model_id TEXT NOT NULL, position INTEGER NOT NULL,
      metadata TEXT NOT NULL,
      PRIMARY KEY (connection_id, model_id)
    ) STRICT;
    -- The endpoint of a declared service never changes, whatever writes to the registry.
    CREATE TRIGGER IF NOT EXISTS ai_service_endpoint_immutable BEFORE UPDATE ON ai_service
      WHEN NEW.endpoint <> OLD.endpoint
      BEGIN SELECT RAISE(ABORT, 'L’endpoint d’un service IA est immuable.'); END;
    COMMIT;
  `);
  if (!(database.prepare("PRAGMA table_info(ai_connection)").all() as { name: string }[]).some((c) => c.name === 'disabled_at')) {
    database.exec('ALTER TABLE ai_connection ADD COLUMN disabled_at TEXT');
  }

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

  // What the registry knows of the models a connection's key gives access to.
  function discovery(connectionId: string): AiModelDiscovery {
    const state = database.prepare('SELECT refreshed_at AS refreshedAt, failed_at AS failedAt, failure FROM ai_model_discovery WHERE connection_id = ?')
      .get(connectionId) as { refreshedAt: string | null; failedAt: string | null; failure: string | null } | undefined;
    const models = (database.prepare('SELECT metadata FROM ai_discovered_model WHERE connection_id = ? ORDER BY position')
      .all(connectionId) as { metadata: string }[]).map(({ metadata }) => JSON.parse(metadata) as DiscoveredModel);
    return {
      connectionId,
      refreshedAt: state?.refreshedAt ?? null,
      failedAt: state?.failedAt ?? null,
      failure: state?.failure ?? null,
      models,
    };
  }

  // The models the operator pre-registered, all of them or those of one connection, in the order they were registered.
  function models(connectionId?: string): AiRegisteredModel[] {
    const rows = (connectionId === undefined
      ? database.prepare('SELECT * FROM ai_model ORDER BY rowid').all()
      : database.prepare('SELECT * FROM ai_model WHERE connection_id = ? ORDER BY rowid').all(connectionId)) as Record<string, unknown>[];
    return rows.map((row) => {
      const prices = JSON.parse(String(row.prices)) as PublishedPrice[];
      return {
        id: String(row.id),
        connectionId: String(row.connection_id),
        serviceId: String(row.service_id),
        modelId: String(row.model_id),
        ownedBy: row.owned_by === null ? null : String(row.owned_by),
        capabilities: JSON.parse(String(row.capabilities)) as string[],
        contextWindow: row.context_window === null ? null : Number(row.context_window),
        maxOutputTokens: row.max_output_tokens === null ? null : Number(row.max_output_tokens),
        prices,
        priceLabel: publishedPriceLabel(prices),
        available: row.available === 1,
        missingSince: row.missing_since === null ? null : String(row.missing_since),
        createdAt: String(row.created_at),
      };
    });
  }

  // A failure of the discovery, kept as such: what was discovered before stays as it was.
  function recordFailure(connectionId: string, failure: string) {
    transaction(() => {
      database.prepare(`INSERT INTO ai_model_discovery (connection_id, refreshed_at, failed_at, failure) VALUES (?, NULL, ?, ?)
        ON CONFLICT (connection_id) DO UPDATE SET failed_at = excluded.failed_at, failure = excluded.failure`)
        .run(connectionId, new Date().toISOString(), failure);
    });
    return discovery(connectionId);
  }

  return {
    services() {
      // Plain objects, as a server component passes them to the browser.
      return (database.prepare('SELECT id, label, endpoint FROM ai_service ORDER BY rowid').all() as AiService[])
        .map(({ id, label: name, endpoint }) => ({ id, label: name, endpoint }));
    },
    connections(serviceId: string) {
      return (database.prepare('SELECT id, service_id AS serviceId, label, disabled_at AS disabledAt, created_at AS createdAt FROM ai_connection WHERE service_id = ? ORDER BY rowid')
        .all(serviceId) as { id: string; serviceId: string; label: string; disabledAt: string | null; createdAt: string }[])
        .map(({ id, serviceId: own, label: name, disabledAt, createdAt }) => ({ id, serviceId: own, label: name, ...(disabledAt ? { disabledAt } : {}), createdAt }));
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
      throw new AiRegistryError('L’endpoint d’un service IA est immuable\u00a0: déclarez un autre service pour une autre adresse.', 'endpoint');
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
          throw new AiRegistryError('Ce nom de connexion existe déjà pour ce service\u00a0: choisissez-en un autre.', 'label');
        }
        database.prepare('INSERT INTO ai_connection (id, service_id, label, secret, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(id, serviceId, name, seal(id, secret), createdAt);
      });
      return { id, serviceId, label: name, createdAt };
    },
    connection(connectionId: string) {
      const existing = database.prepare('SELECT id, service_id AS serviceId, label, disabled_at AS disabledAt, created_at AS createdAt FROM ai_connection WHERE id = ?')
        .get(connectionId) as { id: string; serviceId: string; label: string; disabledAt: string | null; createdAt: string } | undefined;
      if (!existing) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
      return { id: existing.id, serviceId: existing.serviceId, label: existing.label, ...(existing.disabledAt ? { disabledAt: existing.disabledAt } : {}), createdAt: existing.createdAt };
    },
    prepareRotationPush(connectionId: string, form: URLSearchParams) {
      const secret = form.get('key') ?? '';
      if (!keyRE.test(secret)) throw new AiRegistryError('La clé doit compter de 16 à 512 caractères imprimables, sans espace.', 'key');
      const row = database.prepare(`
        SELECT ai_connection.label AS label, ai_service.label AS serviceLabel, ai_service.endpoint AS endpoint
        FROM ai_connection JOIN ai_service ON ai_service.id = ai_connection.service_id WHERE ai_connection.id = ?
      `).get(connectionId) as { label: string; serviceLabel: string; endpoint: string } | undefined;
      if (!row) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
      return { id: connectionId, label: `${row.serviceLabel}/${row.label}`, endpoint: row.endpoint, key: secret };
    },
    rotateConnectionKey(connectionId: string, form: URLSearchParams) {
      const secret = form.get('key') ?? '';
      if (!keyRE.test(secret)) throw new AiRegistryError('La clé doit compter de 16 à 512 caractères imprimables, sans espace.', 'key');
      return transaction(() => {
        const current = this.connection(connectionId);
        database.prepare('UPDATE ai_connection SET secret = ? WHERE id = ?').run(seal(connectionId, secret), connectionId);
        return current;
      });
    },
    markConnectionDisabled(connectionId: string) {
      return transaction(() => {
        const current = this.connection(connectionId);
        const disabledAt = current.disabledAt ?? new Date().toISOString();
        if (!current.disabledAt) database.prepare('UPDATE ai_connection SET disabled_at = ? WHERE id = ?').run(disabledAt, connectionId);
        return { ...current, disabledAt };
      });
    },
    async send(connectionId, target, init = {}) {
      const row = database.prepare(`
        SELECT ai_service.endpoint, ai_connection.secret, ai_connection.disabled_at FROM ai_connection JOIN ai_service ON ai_service.id = ai_connection.service_id
        WHERE ai_connection.id = ?
      `).get(connectionId) as { endpoint: string; secret: Uint8Array; disabled_at: string | null } | undefined;
      if (!row) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
      if (row.disabled_at) throw new AiRegistryError('Cette connexion d’inférence est désactivée.');
      if (!withinEndpoint(row.endpoint, target)) {
        throw new AiRegistryError('Destination refusée\u00a0: la clé n’est envoyée qu’à l’endpoint déclaré du service.', 'endpoint');
      }
      let secret: string;
      try {
        secret = unseal(connectionId, row.secret);
      } catch {
        providerLog('Clé de connexion d’inférence illisible\u00a0: vérifiez la clé d’état de la console.', 'error');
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
    discovery,
    models,
    registerModel(connectionId, form) {
      // Exactly as the service declared it: a model id is never cleaned up nor guessed.
      const modelId = form.get('model') ?? '';
      const id = randomBytes(12).toString('hex');
      const createdAt = new Date().toISOString();
      transaction(() => {
        const connection = database.prepare('SELECT service_id FROM ai_connection WHERE id = ?').get(connectionId) as { service_id: string } | undefined;
        if (!connection) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
        // Only a model this connection's key discovered can be pre-registered: no free identifier.
        const found = database.prepare('SELECT metadata FROM ai_discovered_model WHERE connection_id = ? AND model_id = ?')
          .get(connectionId, modelId) as { metadata: string } | undefined;
        if (!found) {
          throw new AiRegistryError('Ce modèle n’a pas été découvert pour cette connexion\u00a0: choisissez un modèle que sa clé donne accès.', 'model');
        }
        if (database.prepare('SELECT id FROM ai_model WHERE connection_id = ? AND model_id = ?').get(connectionId, modelId)) {
          throw new AiRegistryError('Ce modèle est déjà préenregistré pour cette connexion.', 'model');
        }
        const model = JSON.parse(found.metadata) as DiscoveredModel;
        database.prepare(`INSERT INTO ai_model (id, connection_id, service_id, model_id, owned_by, capabilities, context_window, max_output_tokens,
          prices, available, missing_since, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`)
          .run(id, connectionId, connection.service_id, model.id, model.ownedBy, JSON.stringify(model.capabilities), model.contextWindow,
            model.maxOutputTokens, JSON.stringify(model.prices), createdAt);
      });
      return models(connectionId).find((model) => model.id === id)!;
    },
    async discoverModels(connectionId) {
      const row = database.prepare('SELECT ai_service.endpoint AS endpoint FROM ai_connection JOIN ai_service ON ai_service.id = ai_connection.service_id WHERE ai_connection.id = ?')
        .get(connectionId) as { endpoint: string } | undefined;
      if (!row) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
      // The list of models, and nothing else: asking it triggers no generation. A destination the service
      // never declared is refused outright; any other failure of the service is a failed discovery, which
      // leaves what was discovered before as it was.
      let response: Response;
      try {
        response = await this.send(connectionId, `${row.endpoint}/models`);
      } catch (error) {
        if (error instanceof AiRegistryError) throw error;
        return recordFailure(connectionId, 'Le service n’a pas répondu à la demande des modèles.');
      }
      if (!response.ok) {
        return recordFailure(connectionId, `Le service a refusé la liste des modèles (HTTP ${response.status}).`);
      }
      let found: DiscoveredModel[];
      try {
        found = parseModelList(await readServiceJson(response, maxModelList));
      } catch (error) {
        // A refusal of the destination, or a key that cannot be read, is not a failure of the service.
        if (error instanceof AiRegistryError && error.field !== undefined) throw error;
        return recordFailure(connectionId, error instanceof AiRegistryError
          ? error.message
          : 'Le service n’a pas donné de liste de modèles lisible.');
      }
      const refreshedAt = new Date().toISOString();
      transaction(() => {
        database.prepare('DELETE FROM ai_discovered_model WHERE connection_id = ?').run(connectionId);
        const insert = database.prepare('INSERT INTO ai_discovered_model (connection_id, model_id, position, metadata) VALUES (?, ?, ?, ?)');
        found.forEach((model, position) => insert.run(connectionId, model.id, position, JSON.stringify(model)));
        database.prepare(`INSERT INTO ai_model_discovery (connection_id, refreshed_at, failed_at, failure) VALUES (?, ?, NULL, NULL)
          ON CONFLICT (connection_id) DO UPDATE SET refreshed_at = excluded.refreshed_at, failed_at = NULL, failure = NULL`)
          .run(connectionId, refreshedAt);
        // A pre-registered model the service no longer declares is flagged, never deleted; one that is
        // declared again is available again.
        database.prepare(`UPDATE ai_model SET available = 1, missing_since = NULL WHERE connection_id = ? AND model_id IN (
          SELECT model_id FROM ai_discovered_model WHERE connection_id = ?)`).run(connectionId, connectionId);
        database.prepare(`UPDATE ai_model SET available = 0, missing_since = ? WHERE connection_id = ? AND available = 1
          AND model_id NOT IN (SELECT model_id FROM ai_discovered_model WHERE connection_id = ?)`)
          .run(refreshedAt, connectionId, connectionId);
      });
      return discovery(connectionId);
    },
    connectionPush(connectionId) {
      const row = database.prepare(`
        SELECT ai_connection.label AS label, ai_service.label AS serviceLabel, ai_service.endpoint AS endpoint, ai_connection.secret AS secret
        FROM ai_connection JOIN ai_service ON ai_service.id = ai_connection.service_id WHERE ai_connection.id = ?
      `).get(connectionId) as { label: string; serviceLabel: string; endpoint: string; secret: Uint8Array } | undefined;
      if (!row) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
      let key: string;
      try {
        key = unseal(connectionId, row.secret);
      } catch {
        providerLog('Clé de connexion d’inférence illisible\u00a0: vérifiez la clé d’état de la console.', 'error');
        throw new AiRegistryError('La clé de cette connexion est illisible. Vérifiez la clé d’état de la console.');
      }
      // The key is decrypted for this one push and never kept, returned by a read, nor logged. The label the
      // instance traces names the service and the connection: « A/clé 1 ».
      return { id: connectionId, label: `${row.serviceLabel}/${row.label}`, endpoint: row.endpoint, key };
    },
    deleteModel(modelId, assignedIn) {
      transaction(() => {
        const model = database.prepare('SELECT connection_id, model_id FROM ai_model WHERE id = ?')
          .get(modelId) as { connection_id: string; model_id: string } | undefined;
        if (!model) throw new AiRegistryError('Ce modèle préenregistré est introuvable.', 'model');
        const spaces = assignedIn({ connectionId: model.connection_id, model: model.model_id });
        if (spaces.length) throw new AiRegistryError(refusal('Ce modèle préenregistré est encore affecté', spaces), 'model');
        database.prepare('DELETE FROM ai_model WHERE id = ?').run(modelId);
      });
    },
    deleteConnection(connectionId, assignedIn) {
      transaction(() => {
        const connection = database.prepare('SELECT id FROM ai_connection WHERE id = ?').get(connectionId);
        if (!connection) throw new AiRegistryError('Cette connexion d’inférence est introuvable.');
        const spaces = assignedIn({ connectionId });
        if (spaces.length) throw new AiRegistryError(refusal('Cette connexion d’inférence est encore affectée', spaces));
        // The models pre-registered through this connection go with it: none is assigned, none is kept
        // without the key that gave access to it. What the service declared is discovery state, and goes too.
        database.prepare('DELETE FROM ai_model WHERE connection_id = ?').run(connectionId);
        database.prepare('DELETE FROM ai_discovered_model WHERE connection_id = ?').run(connectionId);
        database.prepare('DELETE FROM ai_model_discovery WHERE connection_id = ?').run(connectionId);
        database.prepare('DELETE FROM ai_connection WHERE id = ?').run(connectionId);
      });
    },
  };
}

// A published limit: a whole number of tokens, or nothing.
function publishedLimit(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

// What a service publishes of the capabilities of a model: the names it gives them, as a list or as the keys
// it sets to true. Nothing else is read: a capability that is not published is not one.
function publishedCapabilities(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((capability): capability is string => typeof capability === 'string' && capability.trim() !== '');
  if (value && typeof value === 'object') {
    return Object.entries(value).filter(([, enabled]) => enabled === true).map(([capability]) => capability);
  }
  return [];
}

// An amount as the service writes it: a number or a decimal string, never negative.
function publishedAmount(value: unknown): string | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  return /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? text : null;
}

// The prices a service publishes for a model: each with its amount, its currency and its unit, as published.
// A price without a currency or without a unit is not a published price, and nothing is deduced from it.
function publishedPrices(value: unknown): PublishedPrice[] {
  if (!value || typeof value !== 'object') return [];
  const { currency, unit, input, output } = value as Record<string, unknown>;
  if (typeof currency !== 'string' || !/^[a-z]{3}$/i.test(currency) || typeof unit !== 'string' || !/^[\x21-\x7e]{1,64}$/.test(unit)) return [];
  const prices: PublishedPrice[] = [];
  for (const [direction, amount] of [['input', input], ['output', output]] as const) {
    const published = publishedAmount(amount);
    if (published !== null) prices.push({ direction, amount: published, currency: currency.toUpperCase(), unit });
  }
  return prices;
}

// The models of a list a service answers, as it declares them; a model without a usable identifier is left out.
function parseModelList(payload: unknown): DiscoveredModel[] {
  const data = (payload as { data?: unknown })?.data;
  if (!Array.isArray(data)) throw new AiRegistryError('Le service n’a pas donné de liste de modèles.');
  const models = new Map<string, DiscoveredModel>();
  for (const entry of data) {
    const declared = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const id = declared.id;
    if (typeof id !== 'string' || !modelIdRE.test(id) || models.has(id)) continue;
    const prices = publishedPrices(declared.pricing);
    models.set(id, {
      id,
      ownedBy: typeof declared.owned_by === 'string' ? declared.owned_by : null,
      capabilities: publishedCapabilities(declared.capabilities),
      contextWindow: publishedLimit(declared.context_window) ?? publishedLimit(declared.context_length),
      maxOutputTokens: publishedLimit(declared.max_output_tokens) ?? publishedLimit(declared.max_completion_tokens),
      prices,
      priceLabel: publishedPriceLabel(prices),
    });
  }
  return [...models.values()];
}

// How the published prices of a model are told, in words; « non communiqué » when the service publishes none.
export function publishedPriceLabel(prices: PublishedPrice[]): string {
  if (!prices.length) return 'non communiqué';
  const units: Record<string, string> = { per_token: 'token', per_million_tokens: 'million de tokens', per_thousand_tokens: 'millier de tokens' };
  const directions: Record<string, string> = { input: 'entrée', output: 'sortie' };
  return prices.map(({ direction, amount, currency, unit }) => `${amount} ${currency} par ${units[unit] ?? unit} (${directions[direction] ?? direction})`).join(' · ');
}

// What a caller may read of a response of a service: its body, capped at `limit` bytes, as JSON.
export async function readServiceJson(response: Response, limit = maxOutput): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new AiRegistryError('Réponse du service IA vide.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new AiRegistryError('Réponse du service IA trop grande.');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
}

/** Lists all declared AI services paired with their connections, optionally extending each connection entry. */
export function listServicesWithConnections(
  registry: Pick<AiServiceRegistry, 'services' | 'connections'>,
): (AiService & { connections: AiConnection[] })[];
export function listServicesWithConnections<Connection>(
  registry: Pick<AiServiceRegistry, 'services' | 'connections'>,
  extendConnection: (connection: AiConnection) => Connection,
): (AiService & { connections: Connection[] })[];
export function listServicesWithConnections<Connection>(
  registry: Pick<AiServiceRegistry, 'services' | 'connections'>,
  extendConnection?: (connection: AiConnection) => Connection,
) {
  return registry.services().map((service) => ({
    ...service,
    connections: extendConnection
      ? registry.connections(service.id).map(extendConnection)
      : registry.connections(service.id),
  }));
}
