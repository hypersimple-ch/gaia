import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isGoogleLoginBrokerOrigin } from '@gaia/provisioning/broker-origin';
import {
  enabledCapabilities,
  GOOGLE_TOOL_CAPABILITIES,
  hasRequiredGoogleToolsScopes,
  normalizeGoogleScope,
  requiredGoogleToolsScopes,
  type GoogleToolCapability,
  type GoogleToolsCapabilitiesSetting,
  type GoogleToolsCapabilitiesState,
} from '@gaia/provisioning/google-tools';
import { sql, type Kysely, type Transaction } from 'kysely';
import { z } from 'zod';
import type { TenantDatabase } from './store.js';
import { lockWorkspace } from './workspace-lock.js';

export type GoogleToolsBrokerPayload = {
  email: string;
  subject: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes: string[];
};

export type GoogleToolsRefreshResponse = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes?: string[];
};

export type GoogleToolsBrokerClient = {
  start(proof: string, scopes: string[], loginHint?: string): Promise<{ url: string; state: string }>;
  authorize(proof: string, state: string, browser: string): string;
  redeem(proof: string, state: string, handoff: string): Promise<GoogleToolsBrokerPayload>;
  refresh(refreshToken: string): Promise<
    { ok: true; data: GoogleToolsRefreshResponse }
    | { ok: false; reason: 'revoked' | 'unavailable' }
  >;
};

export type GoogleToolsSettingsStatus = 'disabled' | 'disconnected' | 'connected' | 'reauthorize_required';
export type GoogleToolsSettingsView = {
  capabilities: GoogleToolCapability[];
  status: GoogleToolsSettingsStatus;
  accountEmail: string | null;
  loginEmail: string;
  usesGoogleLogin: boolean;
};

export type AcquireTokenResult =
  | { ok: true; accessToken: string; signal: AbortSignal; release: () => void }
  | { ok: false; reason: 'capability_disabled' | 'not_connected' | 'reauthorize_required' | 'unavailable' };

const opaque = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const startSchema = z.object({ url: z.string().url(), state: opaque });
const payloadSchema = z.object({
  email: z.string().email(),
  subject: z.string().min(1),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).optional(),
  expiresAt: z.string().optional(),
  scopes: z.array(z.string().min(1)),
});
const refreshSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).optional(),
  expiresAt: z.string().optional(),
  scopes: z.array(z.string().min(1)).optional(),
});

export function googleToolsBrokerClient(
  brokerOrigin: string,
  origin: string,
  provisionSecret: string,
  request = fetch,
): GoogleToolsBrokerClient {
  if (!isGoogleLoginBrokerOrigin(brokerOrigin)) {
    throw new Error('GAIA_GOOGLE_TOOLS_BROKER_ORIGIN must be an exact HTTPS origin (HTTP only for local development)');
  }
  async function exchange(operation: 'start' | 'redeem' | 'refresh', body: object) {
    return request(`${brokerOrigin}/api/google-tools/${operation}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${provisionSecret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ origin, ...body }),
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
    });
  }

  return {
    async start(proof, scopes, loginHint) {
      const response = await exchange('start', { proof, scopes, ...(loginHint ? { loginHint } : {}) });
      if (!response.ok) throw new Error('Google tools broker refused');
      const start = startSchema.parse(await response.json());
      if (start.url !== `${brokerOrigin}/api/google-tools/authorize?state=${start.state}`) {
        throw new Error('Invalid Google tools broker URL');
      }
      return start;
    },
    authorize(proof, state, browser) {
      const signature = createHmac('sha256', createHash('sha256').update(proof).digest())
        .update(state).update('\0').update(browser).digest('base64url');
      return `${brokerOrigin}/api/google-tools/authorize?state=${state}&signature=${signature}`;
    },
    async redeem(proof, state, handoff) {
      const response = await exchange('redeem', { proof, state, handoff });
      if (!response.ok) throw new Error('Google tools broker redeem refused');
      return payloadSchema.parse(await response.json());
    },
    async refresh(refreshToken) {
      let response: Response;
      try {
        response = await exchange('refresh', { refreshToken });
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
      if (response.status === 401) {
        try {
          const data = await response.json() as { error?: unknown };
          if (data.error === 'revoked') return { ok: false, reason: 'revoked' };
        } catch { /* fall through */ }
        return { ok: false, reason: 'unavailable' };
      }
      if (!response.ok) return { ok: false, reason: 'unavailable' };
      try {
        return { ok: true, data: refreshSchema.parse(await response.json()) };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },
  };
}

export async function migrateGoogleTools(transaction: Transaction<TenantDatabase>) {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('google-tools') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`alter table gaia_workspace
    add column if not exists google_tools_drive_read boolean not null default false,
    add column if not exists google_tools_docs boolean not null default false,
    add column if not exists google_tools_gmail boolean not null default false,
    add column if not exists google_tools_sheets boolean not null default false,
    add column if not exists google_tools_revision integer not null default 0 check (google_tools_revision >= 0)`.execute(transaction);
  await sql`create table if not exists gaia_google_tools_connection (
    user_id text primary key references gaia_member (user_id) on delete cascade,
    google_subject text not null,
    google_email text not null,
    granted_scopes text[] not null,
    tokens_ciphertext bytea not null,
    expires_at timestamptz,
    needs_reauth boolean not null default false,
    connected_at timestamptz not null default clock_timestamp(),
    updated_at timestamptz not null default clock_timestamp()
  )`.execute(transaction);
}

type EncryptedTokens = { accessToken: string; refreshToken?: string };

function capabilitiesFromRow(row?: {
  google_tools_drive_read: boolean;
  google_tools_docs: boolean;
  google_tools_gmail: boolean;
  google_tools_sheets: boolean;
  google_tools_revision: number;
}): GoogleToolsCapabilitiesSetting {
  return {
    capabilities: {
      drive_read: row?.google_tools_drive_read ?? false,
      docs: row?.google_tools_docs ?? false,
      gmail: row?.google_tools_gmail ?? false,
      sheets: row?.google_tools_sheets ?? false,
    },
    revision: row?.google_tools_revision ?? 0,
  };
}

const capabilityColumns = {
  drive_read: 'google_tools_drive_read',
  docs: 'google_tools_docs',
  gmail: 'google_tools_gmail',
  sheets: 'google_tools_sheets',
} as const;

export function googleToolsStore(
  database: Kysely<TenantDatabase>,
  origin: string,
  authSecret: string,
  broker?: GoogleToolsBrokerClient,
) {
  const tokenKey = createHmac('sha256', authSecret).update(`gaia-google-tools-tokens\0${origin}`).digest();
  const activeByCapability = new Map<GoogleToolCapability, Set<AbortController>>(
    GOOGLE_TOOL_CAPABILITIES.map((cap) => [cap, new Set<AbortController>()]),
  );
  const activeByUser = new Map<string, Set<AbortController>>();

  function encryptTokens(userId: string, subject: string, tokens: EncryptedTokens): Buffer {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', tokenKey, nonce).setAAD(Buffer.from(`${origin}\0${userId}\0${subject}`));
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]);
  }

  function decryptTokens(userId: string, subject: string, blob: Uint8Array): EncryptedTokens | undefined {
    try {
      const buffer = Buffer.from(blob);
      if (buffer.length < 29) return undefined;
      const decipher = createDecipheriv('aes-256-gcm', tokenKey, buffer.subarray(0, 12))
        .setAAD(Buffer.from(`${origin}\0${userId}\0${subject}`))
        .setAuthTag(buffer.subarray(12, 28));
      const parsed = JSON.parse(Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]).toString('utf8'));
      if (!parsed || typeof parsed.accessToken !== 'string') return undefined;
      return {
        accessToken: parsed.accessToken,
        ...(typeof parsed.refreshToken === 'string' && parsed.refreshToken ? { refreshToken: parsed.refreshToken } : {}),
      };
    } catch {
      return undefined;
    }
  }

  function registerOperation(userId: string, capability: GoogleToolCapability, externalSignal?: AbortSignal) {
    const controller = new AbortController();
    const capSet = activeByCapability.get(capability)!;
    let userSet = activeByUser.get(userId);
    if (!userSet) {
      userSet = new Set<AbortController>();
      activeByUser.set(userId, userSet);
    }
    capSet.add(controller);
    userSet.add(controller);

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      capSet.delete(controller);
      const set = activeByUser.get(userId);
      if (set) {
        set.delete(controller);
        if (set.size === 0) activeByUser.delete(userId);
      }
      externalSignal?.removeEventListener('abort', onExternalAbort);
    };
    controller.signal.addEventListener('abort', release, { once: true });
    return { signal: controller.signal, release };
  }

  function abortCapability(capability: GoogleToolCapability): number {
    const set = activeByCapability.get(capability);
    if (!set) return 0;
    const controllers = Array.from(set);
    set.clear();
    for (const controller of controllers) controller.abort();
    return controllers.length;
  }

  function abortUser(userId: string): number {
    const set = activeByUser.get(userId);
    if (!set) return 0;
    const controllers = Array.from(set);
    activeByUser.delete(userId);
    for (const controller of controllers) controller.abort();
    return controllers.length;
  }

  async function readCapabilities(executor: Kysely<TenantDatabase> = database): Promise<GoogleToolsCapabilitiesSetting> {
    const row = await executor.selectFrom('gaia_workspace')
      .select([
        'google_tools_drive_read',
        'google_tools_docs',
        'google_tools_gmail',
        'google_tools_sheets',
        'google_tools_revision',
      ]).executeTakeFirst();
    return capabilitiesFromRow(row);
  }

  function computeStatus(
    caps: GoogleToolsCapabilitiesState,
    connection?: { granted_scopes: string[]; needs_reauth: boolean; expires_at: Date | null; tokens_ciphertext: Uint8Array; google_subject: string },
    userId?: string,
  ): GoogleToolsSettingsStatus {
    const active = enabledCapabilities(caps);
    if (active.length === 0) return 'disabled';
    if (!connection) return 'disconnected';
    if (connection.needs_reauth) return 'reauthorize_required';
    if (!hasRequiredGoogleToolsScopes(connection.granted_scopes, caps)) return 'reauthorize_required';
    if (userId) {
      const tokens = decryptTokens(userId, connection.google_subject, connection.tokens_ciphertext);
      if (!tokens) return 'reauthorize_required';
      const expired = connection.expires_at !== null && connection.expires_at.getTime() <= Date.now() + 30_000;
      if (expired && !tokens.refreshToken) return 'reauthorize_required';
    }
    return 'connected';
  }

  async function settingsView(userId: string): Promise<GoogleToolsSettingsView | undefined> {
    const member = await database.selectFrom('gaia_member as member')
      .innerJoin('user', 'user.id', 'member.user_id')
      .select(['user.email', 'member.google_subject'])
      .where('member.user_id', '=', userId)
      .executeTakeFirst();
    if (!member) return undefined;

    const { capabilities } = await readCapabilities();
    const connection = await database.selectFrom('gaia_google_tools_connection')
      .select(['google_subject', 'google_email', 'granted_scopes', 'tokens_ciphertext', 'expires_at', 'needs_reauth'])
      .where('user_id', '=', userId)
      .executeTakeFirst();

    return {
      capabilities: enabledCapabilities(capabilities),
      status: computeStatus(capabilities, connection, userId),
      accountEmail: connection?.google_email ?? null,
      loginEmail: member.email,
      usesGoogleLogin: member.google_subject !== null,
    };
  }

  return {
    capabilities: () => readCapabilities(),

    async updateCapability(input: { capability: GoogleToolCapability; enabled: boolean; revision: number }): Promise<
      (GoogleToolsCapabilitiesSetting & { aborted: number }) | 'conflict'
    > {
      const column = capabilityColumns[input.capability];
      const updated = await database.transaction().setIsolationLevel('read committed').execute(async (transaction) => {
        await lockWorkspace(transaction, true);
        const row = await transaction.updateTable('gaia_workspace')
          .set({
            [column]: input.enabled,
            google_tools_revision: sql<number>`google_tools_revision + 1`,
          })
          .where('google_tools_revision', '=', input.revision)
          .returning([
            'google_tools_drive_read',
            'google_tools_docs',
            'google_tools_gmail',
            'google_tools_sheets',
            'google_tools_revision',
          ])
          .executeTakeFirst();
        return row ? capabilitiesFromRow(row) : undefined;
      });
      if (!updated) return 'conflict';
      const aborted = input.enabled ? 0 : abortCapability(input.capability);
      return { ...updated, aborted };
    },

    settingsView,

    async startAuthCheck(userId: string): Promise<
      { ok: true; scopes: string[]; revision: number; loginHint?: string; isReauth: boolean }
      | { ok: false; reason: 'unauthorized' | 'disabled' }
    > {
      const member = await database.selectFrom('gaia_member as member')
        .innerJoin('user', 'user.id', 'member.user_id')
        .select(['user.email', 'member.google_subject'])
        .where('member.user_id', '=', userId)
        .executeTakeFirst();
      if (!member) return { ok: false, reason: 'unauthorized' };
      const { capabilities, revision } = await readCapabilities();
      if (enabledCapabilities(capabilities).length === 0) return { ok: false, reason: 'disabled' };
      const existing = await database.selectFrom('gaia_google_tools_connection')
        .select('google_email')
        .where('user_id', '=', userId)
        .executeTakeFirst();
      const loginHint = member.google_subject !== null ? member.email : existing?.google_email;
      return {
        ok: true,
        scopes: requiredGoogleToolsScopes(capabilities),
        revision,
        ...(loginHint ? { loginHint } : {}),
        isReauth: Boolean(existing),
      };
    },

    async saveConnection(
      userId: string,
      expectedRevision: number,
      redeemed: GoogleToolsBrokerPayload,
    ): Promise<'connected' | 'reauthorized' | 'wrong_account' | 'failed'> {
      return database.transaction().setIsolationLevel('read committed').execute(async (transaction) => {
        await lockWorkspace(transaction, true);
        const member = await transaction.selectFrom('gaia_member')
          .select(['user_id', 'google_subject'])
          .where('user_id', '=', userId)
          .executeTakeFirst();
        if (!member) return 'failed';

        const { capabilities, revision } = await readCapabilities(transaction);
        if (revision !== expectedRevision || enabledCapabilities(capabilities).length === 0) return 'failed';

        if (member.google_subject !== null && member.google_subject !== redeemed.subject) {
          return 'wrong_account';
        }

        const normalizedScopes = Array.from(new Set(redeemed.scopes.map(normalizeGoogleScope)));
        if (!hasRequiredGoogleToolsScopes(normalizedScopes, capabilities)) {
          return 'failed';
        }

        const existing = await transaction.selectFrom('gaia_google_tools_connection')
          .select(['google_subject', 'tokens_ciphertext'])
          .where('user_id', '=', userId)
          .executeTakeFirst();

        let refreshToken = redeemed.refreshToken;
        if (!refreshToken && existing && existing.google_subject === redeemed.subject) {
          refreshToken = decryptTokens(userId, existing.google_subject, existing.tokens_ciphertext)?.refreshToken;
        }
        if (!refreshToken) return 'failed';

        const ciphertext = encryptTokens(userId, redeemed.subject, {
          accessToken: redeemed.accessToken,
          refreshToken,
        });
        const expiresAt = redeemed.expiresAt && !Number.isNaN(Date.parse(redeemed.expiresAt))
          ? new Date(redeemed.expiresAt)
          : null;

        await transaction.insertInto('gaia_google_tools_connection')
          .values({
            user_id: userId,
            google_subject: redeemed.subject,
            google_email: redeemed.email.trim().toLowerCase(),
            granted_scopes: normalizedScopes,
            tokens_ciphertext: ciphertext,
            expires_at: expiresAt,
            needs_reauth: false,
          })
          .onConflict((conflict) => conflict.column('user_id').doUpdateSet({
            google_subject: redeemed.subject,
            google_email: redeemed.email.trim().toLowerCase(),
            granted_scopes: normalizedScopes,
            tokens_ciphertext: ciphertext,
            expires_at: expiresAt,
            needs_reauth: false,
            updated_at: sql`clock_timestamp()`,
          }))
          .execute();

        return existing ? 'reauthorized' : 'connected';
      });
    },

    async disconnect(userId: string): Promise<GoogleToolsSettingsView | undefined> {
      await database.deleteFrom('gaia_google_tools_connection').where('user_id', '=', userId).execute();
      abortUser(userId);
      return settingsView(userId);
    },

    async acquireAccessToken(
      userId: string,
      capability: GoogleToolCapability,
      externalSignal?: AbortSignal,
    ): Promise<AcquireTokenResult> {
      const { capabilities } = await readCapabilities();
      if (!capabilities[capability]) return { ok: false, reason: 'capability_disabled' };

      const connection = await database.selectFrom('gaia_google_tools_connection')
        .select(['google_subject', 'granted_scopes', 'tokens_ciphertext', 'expires_at', 'needs_reauth'])
        .where('user_id', '=', userId)
        .executeTakeFirst();
      if (!connection) return { ok: false, reason: 'not_connected' };

      const singleCap = { drive_read: false, docs: false, gmail: false, sheets: false, [capability]: true };
      if (connection.needs_reauth || !hasRequiredGoogleToolsScopes(connection.granted_scopes, singleCap)) {
        return { ok: false, reason: 'reauthorize_required' };
      }

      const tokens = decryptTokens(userId, connection.google_subject, connection.tokens_ciphertext);
      if (!tokens) {
        await database.updateTable('gaia_google_tools_connection').set({ needs_reauth: true })
          .where('user_id', '=', userId).execute();
        return { ok: false, reason: 'reauthorize_required' };
      }

      let accessToken = tokens.accessToken;
      const expired = connection.expires_at !== null && connection.expires_at.getTime() <= Date.now() + 30_000;
      if (expired) {
        if (!tokens.refreshToken) {
          await database.updateTable('gaia_google_tools_connection').set({ needs_reauth: true })
            .where('user_id', '=', userId).execute();
          return { ok: false, reason: 'reauthorize_required' };
        }
        if (!broker) return { ok: false, reason: 'unavailable' };
        const refreshed = await broker.refresh(tokens.refreshToken);
        if (!refreshed.ok) {
          if (refreshed.reason === 'revoked') {
            await database.updateTable('gaia_google_tools_connection').set({ needs_reauth: true })
              .where('user_id', '=', userId).execute();
            return { ok: false, reason: 'reauthorize_required' };
          }
          return { ok: false, reason: 'unavailable' };
        }
        accessToken = refreshed.data.accessToken;
        const nextRefresh = refreshed.data.refreshToken ?? tokens.refreshToken;
        const nextScopes = refreshed.data.scopes
          ? Array.from(new Set(refreshed.data.scopes.map(normalizeGoogleScope)))
          : connection.granted_scopes;
        const nextExpires = refreshed.data.expiresAt && !Number.isNaN(Date.parse(refreshed.data.expiresAt))
          ? new Date(refreshed.data.expiresAt)
          : connection.expires_at;
        const nextCipher = encryptTokens(userId, connection.google_subject, {
          accessToken,
          refreshToken: nextRefresh,
        });
        await database.updateTable('gaia_google_tools_connection')
          .set({
            tokens_ciphertext: nextCipher,
            granted_scopes: nextScopes,
            expires_at: nextExpires,
            updated_at: sql`clock_timestamp()`,
          })
          .where('user_id', '=', userId)
          .where('google_subject', '=', connection.google_subject)
          .execute();
      }

      const handle = registerOperation(userId, capability, externalSignal);
      // Re-check after registering so a concurrent disable/disconnect cannot slip past.
      const recheckCap = await readCapabilities();
      if (!recheckCap.capabilities[capability]) {
        handle.release();
        return { ok: false, reason: 'capability_disabled' };
      }
      const recheckConn = await database.selectFrom('gaia_google_tools_connection')
        .select('needs_reauth').where('user_id', '=', userId).executeTakeFirst();
      if (!recheckConn) {
        handle.release();
        return { ok: false, reason: 'not_connected' };
      }
      if (recheckConn.needs_reauth) {
        handle.release();
        return { ok: false, reason: 'reauthorize_required' };
      }
      return { ok: true, accessToken, signal: handle.signal, release: handle.release };
    },
  };
}
