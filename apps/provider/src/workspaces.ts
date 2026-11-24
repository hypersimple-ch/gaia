import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { accessSync, constants, mkdirSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { provisionInput, type ProvisionInput } from '@gaia/provisioning';

export const slugPattern = '[a-z][a-z0-9]{0,29}(-[a-z0-9]+)*';
const slugRE = new RegExp(`^${slugPattern}$`);
const secretRE = /^[\x21-\x7e]{16,512}$/;
const maxOutput = 16 * 1024;

type Status = 'deploying' | 'deployment_uncertain' | 'issuing' | 'invitation_pending' | 'invitation_blocked'
  | 'ready' | 'complete' | 'expired' | 'reissuing' | 'reissue_uncertain' | 'invitation_closed';
export type Workspace = { slug: string; name: string; origin: string | null; status: Status };
type Pending = { branding: ProvisionInput; secret?: string };
type Handoff = { email: string; invitationUrl: string };
type Deployment = { origin: string; provisionSecret: string };
type CommandOutput = { origin?: unknown; provisionSecret?: unknown } | null;

export const reissueStatuses: readonly Status[] = ['ready', 'complete', 'expired', 'invitation_blocked', 'reissue_uncertain'];

export class InputError extends Error {}

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Variable requise : ${name}`);
  return value;
}

function field(form: URLSearchParams, name: string) {
  return form.get(name)?.trim() ?? '';
}

function validate(form: URLSearchParams) {
  const slug = field(form, 'slug');
  if (slug.length > 30 || !slugRE.test(slug)) throw new InputError('Identifiant invalide : utilisez 1 à 30 lettres minuscules, chiffres ou tirets, en commençant par une lettre.');
  const input = provisionInput.safeParse({
    name: form.get('name') ?? '',
    logoUrl: form.get('logoUrl') ?? '',
    color: form.get('color') ?? '',
    radius: Number(form.get('radius')?.trim() || undefined),
    email: form.get('email') ?? '',
  });
  if (!input.success) throw new InputError(input.error.issues[0].message);
  return { slug, branding: input.data };
}

function deploymentCommand() {
  const command = requiredEnv('GAIA_PROVISION_COMMAND');
  if (!isAbsolute(command) || !statSync(command).isFile()) throw new Error('GAIA_PROVISION_COMMAND doit désigner un fichier exécutable absolu.');
  accessSync(command, constants.X_OK);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GAIA_PROVIDER_')));
  return (slug: string, operation: 'provision' | 'inspect') => {
    const { promise, resolve, reject } = Promise.withResolvers<CommandOutput>();
    const inspect = operation === 'inspect';
    const signal = AbortSignal.timeout(inspect ? 40_000 : 25 * 60 * 1000);
    const child = spawn(command, inspect ? ['inspect', slug] : [], {
      env, shell: false, stdio: ['pipe', 'pipe', 'ignore'],
      signal,
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    let escalation: NodeJS.Timeout | undefined;
    const timedOut = () => {
      child.stdout.destroy();
      // Give deployment wrappers a chance to terminate their subprocesses before escalation.
      escalation = setTimeout(() => child.kill('SIGKILL'), 5_000).unref();
      reject(new Error('Déploiement non confirmé avant le délai maximal.'));
    };
    signal.addEventListener('abort', timedOut, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxOutput) {
        failed = true;
        child.kill('SIGKILL');
      } else {
        chunks.push(chunk);
      }
    });
    child.on('error', () => { failed = true; });
    child.stdin.on('error', () => { failed = true; });
    child.once('close', (code) => {
      signal.removeEventListener('abort', timedOut);
      clearTimeout(escalation);
      if (failed || code !== 0) {
        reject(new Error('Déploiement non confirmé.'));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks, size).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(inspect ? undefined : JSON.stringify({ slug }));
    return promise;
  };
}

function tenantOriginPolicy() {
  const suffix = requiredEnv('GAIA_TENANT_ORIGIN_SUFFIX');
  const sample = URL.parse(`https://gaia-example.${suffix}`);
  if (!sample || sample.origin !== `https://gaia-example.${suffix}` || !/^[a-z0-9.-]+(?::[1-9]\d{0,4})?$/.test(suffix)) {
    throw new Error('GAIA_TENANT_ORIGIN_SUFFIX doit être un suffixe DNS canonique, avec un port non standard si nécessaire.');
  }
  return (slug: string, input: unknown, secret: unknown): Deployment => {
    if (typeof input !== 'string' || !URL.canParse(input) || typeof secret !== 'string' || !secretRE.test(secret)) {
      throw new InputError('Origine HTTPS ou secret de provisionnement invalide.');
    }
    const origin = new URL(input);
    const expected = new URL(`https://${slug}.${suffix}`);
    if (input !== origin.origin || origin.protocol !== 'https:' || origin.hostname !== expected.hostname ||
        (suffix !== 'localhost' && origin.port !== expected.port)) {
      throw new InputError('L’origine HTTPS doit correspondre exactement à l’identifiant et au domaine attendus.');
    }
    return { origin: origin.origin, provisionSecret: secret };
  };
}

async function requestInvitation(target: Deployment, branding?: ProvisionInput) {
  const { origin, provisionSecret } = target;
  const path = branding ? '/api/provision' : '/api/invitations/first/reissue';
  const response = await fetch(`${origin}${path}`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${provisionSecret}`, ...(branding && { 'content-type': 'application/json' }) },
    body: branding ? JSON.stringify(branding) : undefined,
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 409) return null;
    throw new Error('Invitation non confirmée.');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Réponse de provisionnement vide.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxOutput) throw new Error('Réponse de provisionnement trop grande.');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const data = JSON.parse(Buffer.concat(chunks, size).toString('utf8')) as { invitationUrl?: unknown; expiresAt?: unknown; email?: unknown } | null;
  const url = typeof data?.invitationUrl === 'string' ? URL.parse(data.invitationUrl) : null;
  if (!url || url.origin !== origin || url.username || url.password || url.pathname !== '/invitation' || url.search ||
      !/^#token=[A-Za-z0-9._~%+-]{1,1024}$/.test(url.hash)) {
    throw new Error('Lien d’invitation inattendu.');
  }
  const expiresAt = typeof data?.expiresAt === 'string' ? Date.parse(data.expiresAt) : NaN;
  const email = branding?.email ?? data?.email;
  if (!Number.isFinite(expiresAt) || typeof email !== 'string' || !email || email.length > 254) {
    throw new Error('Expiration ou destinataire de l’invitation inattendu.');
  }
  return { handoff: { email, invitationUrl: url.href }, expiresAt };
}

export function openWorkspaces() {
  const provisionCommand = deploymentCommand();
  const deployment = tenantOriginPolicy();
  const inspecting = new Set<string>();
  const directory = requiredEnv('GAIA_PROVIDER_STATE_DIR');
  const keyHex = requiredEnv('GAIA_PROVIDER_STATE_KEY');
  if (!isAbsolute(directory) || !/^[0-9a-f]{64}$/i.test(keyHex)) throw new Error('Répertoire absolu et clé d’état de 32 octets en hexadécimal requis.');
  const key = Buffer.from(keyHex, 'hex');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const metadata = statSync(directory);
  if (!metadata.isDirectory() || (metadata.mode & 0o077) ||
      (process.getuid && metadata.uid !== process.getuid())) {
    throw new Error('Le répertoire d’état doit appartenir au compte de la console et lui être réservé (0700).');
  }
  const database = new DatabaseSync(join(directory, 'provider.sqlite'));
  // Keep a single provider process on this persistent state. The OS releases the lock after a crash.
  database.exec(`
    PRAGMA locking_mode = EXCLUSIVE;
    PRAGMA foreign_keys = ON;
    BEGIN EXCLUSIVE;
    CREATE TABLE IF NOT EXISTS workspace (
      slug TEXT PRIMARY KEY, name TEXT NOT NULL, origin TEXT, status TEXT NOT NULL, handoff_until INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS workspace_origin ON workspace(origin);
    CREATE TABLE IF NOT EXISTS operational_state (
      slug TEXT PRIMARY KEY REFERENCES workspace(slug), payload BLOB NOT NULL
    ) STRICT;
    UPDATE workspace SET status = 'deployment_uncertain' WHERE status = 'deploying';
    UPDATE workspace SET status = 'invitation_pending' WHERE status = 'issuing';
    UPDATE workspace SET status = 'reissue_uncertain' WHERE status = 'reissuing';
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

  function change(slug: string, status: Status) {
    database.prepare('UPDATE workspace SET status = ? WHERE slug = ?').run(status, slug);
  }

  function store(slug: string, kind: 'pending' | 'handoff', data: Pending | Handoff) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(`${slug}:${kind}`));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
    database.prepare('INSERT OR REPLACE INTO operational_state (slug, payload) VALUES (?, ?)')
      .run(slug, Buffer.concat([nonce, cipher.getAuthTag(), encrypted]));
  }

  function load<T>(slug: string, kind: 'pending' | 'handoff'): T {
    const row = database.prepare('SELECT payload FROM operational_state WHERE slug = ?').get(slug);
    const blob = Buffer.from(row?.payload as Uint8Array);
    const decipher = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12))
      .setAAD(Buffer.from(`${slug}:${kind}`)).setAuthTag(blob.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]).toString('utf8')) as T;
  }

  function clear(slug: string) {
    database.prepare('DELETE FROM operational_state WHERE slug = ?').run(slug);
  }

  function expire() {
    const now = Date.now();
    transaction(() => {
      database.prepare(`DELETE FROM operational_state WHERE slug IN (
        SELECT slug FROM workspace WHERE status = 'ready' AND handoff_until <= ?
      )`).run(now);
      database.prepare("UPDATE workspace SET status = 'expired', handoff_until = NULL WHERE status = 'ready' AND handoff_until <= ?").run(now);
    });
  }

  function workspace(slug: string) {
    return database.prepare('SELECT slug, name, origin, status FROM workspace WHERE slug = ?').get(slug) as Workspace | undefined;
  }

  async function issue(slug: string, target: Deployment, branding?: ProvisionInput) {
    try {
      const invitation = await requestInvitation(target, branding);
      transaction(() => {
        if (!invitation) {
          clear(slug);
          change(slug, branding ? 'invitation_blocked' : 'invitation_closed');
          return;
        }
        store(slug, 'handoff', invitation.handoff);
        database.prepare("UPDATE workspace SET status = 'ready', handoff_until = ? WHERE slug = ?")
          .run(invitation.expiresAt, slug);
      });
    } catch {
      change(slug, branding ? 'invitation_pending' : 'reissue_uncertain');
    }
  }

  function claimInvitation(slug: string, target: Deployment, branding: ProvisionInput) {
    transaction(() => {
      store(slug, 'pending', { branding, secret: target.provisionSecret });
      database.prepare("UPDATE workspace SET origin = ?, status = 'issuing' WHERE slug = ?").run(target.origin, slug);
    });
  }

  async function runDeployment(slug: string, branding: ProvisionInput) {
    let target: Deployment;
    try {
      const result = await provisionCommand(slug, 'provision');
      target = deployment(slug, result?.origin, result?.provisionSecret);
      claimInvitation(slug, target, branding);
    } catch {
      change(slug, 'deployment_uncertain');
      return;
    }
    await issue(slug, target, branding);
  }

  function run(job: Promise<void>) {
    void job.catch(() => console.error('Impossible d’enregistrer le suivi du provisionnement.')); // Never log command/API output or credentials.
  }

  expire();
  setInterval(() => {
    try { expire(); } catch { console.error('Impossible de purger les liens d’invitation expirés.'); }
  }, 60_000).unref();

  return {
    list() {
      expire();
      return database.prepare('SELECT slug, name, origin, status FROM workspace ORDER BY slug').all() as Workspace[];
    },
    create(form: URLSearchParams) {
      const { slug, branding } = validate(form);
      if (workspace(slug)) throw new InputError('Cet identifiant existe déjà. Consultez son suivi dans l’inventaire.');
      transaction(() => {
        database.prepare("INSERT INTO workspace (slug, name, status) VALUES (?, ?, 'deploying')").run(slug, branding.name);
        store(slug, 'pending', { branding });
      });
      run(runDeployment(slug, branding));
      return slug;
    },
    resume(slug: string, form?: URLSearchParams) {
      const current = workspace(slug);
      if (!current || (current.status !== 'invitation_pending' && current.status !== 'deployment_uncertain')) {
        throw new InputError('Ce provisionnement ne peut pas être repris dans son état actuel.');
      }
      const pending = load<Pending>(slug, 'pending');
      const target = form
        ? deployment(slug, current.origin ?? field(form, 'origin'), field(form, 'provisionSecret'))
        : deployment(slug, current.origin, pending.secret);
      claimInvitation(slug, target, pending.branding);
      run(issue(slug, target, pending.branding));
    },
    async reissue(slug: string) {
      const current = workspace(slug);
      if (!current?.origin || !reissueStatuses.includes(current.status) || inspecting.has(slug)) {
        throw new InputError('Cette invitation ne peut pas être renouvelée dans son état actuel.');
      }
      inspecting.add(slug);
      try {
        let target: Deployment;
        try {
          const result = await provisionCommand(slug, 'inspect');
          target = deployment(slug, result?.origin, result?.provisionSecret);
          if (target.origin !== current.origin) throw new Error('L’origine a changé.');
        } catch {
          throw new InputError('Impossible de vérifier le déploiement enregistré. Aucun lien n’a été renouvelé.');
        }
        transaction(() => {
          // After an uncertain response the previous URL may no longer work. Never show it again.
          clear(slug);
          database.prepare("UPDATE workspace SET status = 'reissuing', handoff_until = NULL WHERE slug = ?").run(slug);
        });
        run(issue(slug, target));
      } finally {
        inspecting.delete(slug);
      }
    },
    handoff(slug: string) {
      expire();
      if (workspace(slug)?.status !== 'ready') throw new InputError('Aucun lien d’invitation à transmettre.');
      return load<Handoff>(slug, 'handoff');
    },
    acknowledge(slug: string) {
      expire();
      if (workspace(slug)?.status !== 'ready') throw new InputError('Aucun lien d’invitation à clôturer.');
      transaction(() => {
        clear(slug);
        database.prepare("UPDATE workspace SET status = 'complete', handoff_until = NULL WHERE slug = ?").run(slug);
      });
    },
  };
}
