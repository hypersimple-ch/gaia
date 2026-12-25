import { brandingInput, emailInput, type Branding, type BrandingUpdate, type ProvisionInput } from '@gaia/provisioning';
import { logoSizeLimit, type LogoMediaType } from '@gaia/provisioning/logo';
import { readLogoFile } from '@gaia/provisioning/logo-file';
import {
  googleToolsCapabilitiesResponseSchema,
  type GoogleToolCapability,
  type GoogleToolsCapabilitiesSetting,
} from '@gaia/provisioning/google-tools';
import type { GoogleLoginSetting } from './google-login-setting.ts';
import type { StoredAssignment, StoredChatSettings } from './inference-control-plane.ts';
import type { AiUsage } from './ai-usages.ts';
import type { Deployment } from './provisioner.ts';

const maxOutput = 16 * 1024;
// The avis d'utilisateur of an espace are read whole, without pages: several hundred of the longest size.
const maxFeedbackOutput = 2 * 1024 * 1024;
const defaultTimeoutMs = 20_000;

export class InputError extends Error {
  readonly field?: string;
  /** The espace may have applied the change, but the console could not confirm it (#236). */
  readonly unconfirmed: boolean;
  constructor(message: string, field?: string, { unconfirmed = false } = {}) {
    super(message);
    this.field = field;
    this.unconfirmed = unconfirmed;
  }
}

export class BoundedReadError extends Error {
  readonly code: 'empty' | 'too_large' | 'invalid';
  constructor(code: 'empty' | 'too_large' | 'invalid', message: string) {
    super(message);
    this.code = code;
  }
}

export type BoundedReadOptions = {
  allowEmpty?: boolean;
  emptyMessage?: string;
  tooLargeMessage?: string;
  invalidMessage?: string;
};

/**
 * Reads a size-bounded byte stream without buffering an unrestricted payload.
 * Cancels the stream immediately when `limit` is exceeded and always releases the reader lock.
 */
export async function readBoundedBytes(
  body: ReadableStream<Uint8Array> | null | undefined,
  limit: number,
  options: BoundedReadOptions = {},
): Promise<Buffer> {
  const reader = body?.getReader();
  if (!reader) {
    if (options.allowEmpty) return Buffer.alloc(0);
    throw new BoundedReadError('empty', options.emptyMessage ?? 'Réponse vide.');
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  let exceeded = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        exceeded = true;
        await reader.cancel().catch(() => {});
        throw new BoundedReadError('too_large', options.tooLargeMessage ?? 'Réponse trop grande.');
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof BoundedReadError) throw error;
    throw new BoundedReadError('invalid', options.invalidMessage ?? 'Réponse illisible.');
  } finally {
    if (!exceeded) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

/**
 * Reads a size-bounded stream and parses it as JSON.
 */
export async function readBoundedJson(
  body: ReadableStream<Uint8Array> | null | undefined,
  limit = maxOutput,
  options: BoundedReadOptions = {},
): Promise<unknown> {
  const bytes = await readBoundedBytes(body, limit, options);
  return JSON.parse(bytes.toString('utf8'));
}

export type InvitationRequest = { input: ProvisionInput } | { email?: string };
export type InvitationResult = { handoff: { email: string; invitationUrl: string }; expiresAt: number } | null;
export type ProviderCredits = {
  cycle: { id: string; startsOn: string; endsOn: string; envelope: number } | null;
  recurring?: number;
  supplement?: number;
  next?: { startsOn: string; endsOn: string; envelope: number };
};
export type GoogleToolsSetting = GoogleToolsCapabilitiesSetting;
export type GoogleToolsCapabilityChange = { capability: GoogleToolCapability; enabled: boolean; revision: number };
export type FeedbackSetting = { enabled: boolean };
export type TenantFeedbackEntry = { id: string; createdAt: string; email: string; page: string; message: string };
export type LogoFile = { type: LogoMediaType; content: Uint8Array; sha256: string };
export type InferenceRoutePush = {
  connectionId: string;
  model: string;
  usage: AiUsage;
  name: string;
  inputCreditsPerMillion: number;
  outputCreditsPerMillion: number;
  contextWindow?: number;
  maxOutputTokens?: number;
  approve?: true;
  approvedBy?: string;
  expectedRevision?: string;
};

export type TenantAdminClient = {
  requestInvitation(target: Deployment, request: InvitationRequest): Promise<InvitationResult>;
  readBranding(origin: string): Promise<Branding>;
  updateBranding(target: Deployment, branding: BrandingUpdate): Promise<Branding>;
  readLogoFile(origin: string, variant: 'logo' | 'light-logo'): Promise<LogoFile | undefined>;
  readCredits(target: Deployment): Promise<ProviderCredits>;
  initializeCredits(target: Deployment, body: { startsOn: string; endsOn: string; envelope: number }): Promise<void>;
  adjustCredits(
    target: Deployment,
    body: {
      cycleId: string;
      kind: string;
      amount: number;
      expectedEnvelope: number;
      expectedNextEnvelope: number;
      actor: string;
    },
  ): Promise<void>;
  readGoogleLoginSetting(target: Deployment): Promise<GoogleLoginSetting>;
  updateGoogleLoginSetting(target: Deployment, change: GoogleLoginSetting): Promise<GoogleLoginSetting>;
  readGoogleToolsCapabilities(target: Deployment): Promise<GoogleToolsSetting>;
  updateGoogleToolsCapabilities(target: Deployment, change: GoogleToolsCapabilityChange): Promise<GoogleToolsSetting>;
  readFeedbackSetting(target: Deployment): Promise<FeedbackSetting>;
  updateFeedbackSetting(target: Deployment, change: FeedbackSetting): Promise<FeedbackSetting>;
  // ADR 0002: never log avis d'utilisateur contents or email addresses; reject malformed payloads whole.
  readFeedback(target: Deployment): Promise<TenantFeedbackEntry[]>;
  readInferenceRoutes(target: Deployment): Promise<StoredAssignment[]>;
  pushInferenceConnection(
    target: Deployment,
    connection: { id: string; label: string; endpoint: string; key: string },
  ): Promise<{ id?: string; label?: string; endpoint?: string }>;
  disableInferenceConnection(
    target: Deployment,
    connectionId: string,
  ): Promise<{ id: string; disabledAt: string; aborted: number }>;
  pushInferenceRoute(target: Deployment, routeId: string, route: InferenceRoutePush): Promise<StoredAssignment>;
  readChatSettings(target: Deployment): Promise<StoredChatSettings>;
  pushChatSettings(target: Deployment, settings: StoredChatSettings): Promise<StoredChatSettings>;
};

const tenantReadOptions = {
  emptyMessage: 'Réponse de l’instance vide.',
  tooLargeMessage: 'Réponse de l’instance trop grande.',
};

async function readTenantJson(response: Response, limit = maxOutput): Promise<unknown> {
  return readBoundedJson(response.body, limit, tenantReadOptions);
}

/**
 * Deep HTTP adapter for authenticated tenant administration endpoints.
 * Enforces redirect: 'error', cache: 'no-store', a 20s timeout, bounded body reads,
 * and ADR 0002 no-logging policy for avis d'utilisateur.
 */
export function createTenantAdminClient(options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}): TenantAdminClient {
  const fetchImpl = options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;

  async function send(
    origin: string,
    path: string,
    init: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
      secret?: string;
      body?: object;
    } = {},
  ): Promise<Response> {
    const headers: Record<string, string> = {};
    if (init.secret) headers.authorization = `Bearer ${init.secret}`;
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    return fetchImpl(`${origin}${path}`, {
      method: init.method ?? 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
      headers: Object.keys(headers).length ? headers : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  }

  async function requestInference(
    target: Deployment,
    path: string,
    body?: object,
    conflictMessage = 'L’instance a refusé la configuration d’inférence\u00a0: la connexion ou la route a changé.',
  ) {
    const response = await send(target.origin, `/api/inference/${path}`, {
      method: body ? 'PUT' : 'GET',
      secret: target.provisionSecret,
      body,
    });
    if (!response.ok) {
      let errorCode: unknown;
      try {
        errorCode = (await readTenantJson(response) as { error?: unknown })?.error;
      } catch {
        await response.body?.cancel();
      }
      if (response.status === 409 && errorCode === 'revision_conflict') {
        throw new InputError('Cette affectation a été modifiée entre-temps. Prévisualisez à nouveau avant d’approuver.', 'expectedRevision');
      }
      throw new InputError(response.status === 409
        ? conflictMessage
        : 'La configuration d’inférence a été refusée par l’instance.');
    }
    return readTenantJson(response);
  }

  async function requestCredits(target: Deployment, path: string, body?: object) {
    const response = await send(target.origin, `/api/credits/${path}`, {
      method: body ? 'POST' : 'GET',
      secret: target.provisionSecret,
      body,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new InputError(response.status === 409
        ? 'Le cycle ou l’enveloppe a changé. Actualisez avant de réessayer.'
        : 'La demande de crédits a été refusée.');
    }
    return readTenantJson(response);
  }

  return {
    async requestInvitation(target, request) {
      const input = 'input' in request ? request.input : undefined;
      const email = 'input' in request ? request.input.email : request.email;
      const body = input ?? (email === undefined ? undefined : { email });
      const path = input ? '/api/provision' : '/api/invitations/first/reissue';
      const response = await send(target.origin, path, { method: 'POST', secret: target.provisionSecret, body });
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 409) return null;
        throw new Error('Invitation non confirmée.');
      }
      const data = await readTenantJson(response) as { invitationUrl?: unknown; expiresAt?: unknown; email?: unknown } | null;
      const url = typeof data?.invitationUrl === 'string' ? URL.parse(data.invitationUrl) : null;
      if (
        !url ||
        url.origin !== target.origin ||
        url.username ||
        url.password ||
        url.pathname !== '/invitation' ||
        url.search ||
        !/^#token=[A-Za-z0-9._~%+-]{1,1024}$/.test(url.hash)
      ) {
        throw new Error('Lien d’invitation inattendu.');
      }
      const expiresAt = typeof data?.expiresAt === 'string' ? Date.parse(data.expiresAt) : NaN;
      const recipient = emailInput.safeParse(input && data?.email === undefined ? email : data?.email);
      if (!Number.isFinite(expiresAt) || !recipient.success || (email !== undefined && recipient.data !== email)) {
        throw new Error('Expiration ou destinataire de l’invitation inattendu.');
      }
      return { handoff: { email: recipient.data, invitationUrl: url.href }, expiresAt };
    },

    async readBranding(origin) {
      const response = await send(origin, '/api/branding');
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Apparence non confirmée.');
      }
      return brandingInput.parse(await readTenantJson(response));
    },

    async updateBranding(target, branding) {
      const response = await send(target.origin, '/api/branding', {
        method: 'PATCH',
        secret: target.provisionSecret,
        body: branding,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Apparence non confirmée.');
      }
      return brandingInput.parse(await readTenantJson(response));
    },

    async readLogoFile(origin, variant) {
      const response = await send(origin, `/api/branding/${variant}`);
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 404) return undefined;
        throw new Error('Logo indisponible.');
      }
      const content = await readBoundedBytes(response.body, logoSizeLimit, tenantReadOptions);
      const file = await readLogoFile(content);
      return 'error' in file ? undefined : file;
    },

    async readCredits(target) {
      return await requestCredits(target, 'provider') as ProviderCredits;
    },

    async initializeCredits(target, body) {
      await requestCredits(target, 'initialize', body);
    },

    async adjustCredits(target, body) {
      await requestCredits(target, 'adjust', body);
    },

    async readGoogleLoginSetting(target) {
      const response = await send(target.origin, '/api/auth/google/setting', { secret: target.provisionSecret });
      if (!response.ok) {
        await response.body?.cancel();
        throw new InputError('Impossible de vérifier la connexion Google.');
      }
      const data = await readTenantJson(response) as Partial<GoogleLoginSetting> | null;
      if (
        typeof data?.google !== 'boolean' ||
        typeof data.revision !== 'number' ||
        !Number.isSafeInteger(data.revision) ||
        data.revision < 0
      ) {
        throw new InputError('Réglage de connexion Google inattendu.');
      }
      return { google: data.google, revision: data.revision };
    },

    async updateGoogleLoginSetting(target, change) {
      const response = await send(target.origin, '/api/auth/google/setting', {
        method: 'POST',
        secret: target.provisionSecret,
        body: change,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new InputError('Impossible de vérifier la connexion Google.');
      }
      const data = await readTenantJson(response) as Partial<GoogleLoginSetting> | null;
      if (
        typeof data?.google !== 'boolean' ||
        typeof data.revision !== 'number' ||
        !Number.isSafeInteger(data.revision) ||
        data.revision < 0
      ) {
        throw new InputError('Réglage de connexion Google inattendu.');
      }
      if (data.google !== change.google || data.revision !== change.revision + 1) {
        throw new InputError('Modification de la connexion Google non confirmée.');
      }
      return { google: data.google, revision: data.revision };
    },

    async readGoogleToolsCapabilities(target) {
      const response = await send(target.origin, '/api/google-tools/capabilities', { secret: target.provisionSecret });
      if (!response.ok) {
        await response.body?.cancel();
        throw new InputError('Impossible de vérifier les outils métier Google.');
      }
      const raw = await readTenantJson(response);
      const parsed = googleToolsCapabilitiesResponseSchema.safeParse(raw);
      if (!parsed.success) throw new InputError('Réglage des outils métier Google inattendu.');
      return parsed.data;
    },

    async updateGoogleToolsCapabilities(target, change) {
      const response = await send(target.origin, '/api/google-tools/capabilities', {
        method: 'PUT',
        secret: target.provisionSecret,
        body: change,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new InputError('Impossible de vérifier les outils métier Google.');
      }
      const raw = await readTenantJson(response);
      // Tolerate optional `aborted` count returned on capability deactivation.
      const payload = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? { capabilities: (raw as Record<string, unknown>).capabilities, revision: (raw as Record<string, unknown>).revision }
        : raw;
      const parsed = googleToolsCapabilitiesResponseSchema.safeParse(payload);
      if (!parsed.success) throw new InputError('Réglage des outils métier Google inattendu.');
      const { data } = parsed;
      if (data.capabilities[change.capability] !== change.enabled || data.revision !== change.revision + 1) {
        throw new InputError('Modification des outils métier Google non confirmée.');
      }
      return data;
    },

    async readFeedbackSetting(target) {
      const response = await send(target.origin, '/api/feedback/setting', { secret: target.provisionSecret });
      if (!response.ok) {
        await response.body?.cancel();
        throw new InputError('Impossible de vérifier le recueil des avis.');
      }
      const data = await readTenantJson(response) as Partial<FeedbackSetting> | null;
      if (typeof data?.enabled !== 'boolean') throw new InputError('Réglage du recueil des avis inattendu.');
      return { enabled: data.enabled };
    },

    async updateFeedbackSetting(target, change) {
      const response = await send(target.origin, '/api/feedback/setting', {
        method: 'PUT',
        secret: target.provisionSecret,
        body: change,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new InputError('Impossible de vérifier le recueil des avis.');
      }
      const data = await readTenantJson(response) as Partial<FeedbackSetting> | null;
      if (typeof data?.enabled !== 'boolean') throw new InputError('Réglage du recueil des avis inattendu.');
      if (data.enabled !== change.enabled) throw new InputError('Modification du recueil des avis non confirmée.');
      return { enabled: data.enabled };
    },

    // ADR 0002: no avis d'utilisateur text or email is ever logged.
    async readFeedback(target) {
      const response = await send(target.origin, '/api/feedback/provider', { secret: target.provisionSecret });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('Avis de l’espace indisponibles.');
      }
      const data = await readTenantJson(response, maxFeedbackOutput) as { feedback?: unknown } | null;
      if (!Array.isArray(data?.feedback)) throw new Error('Avis de l’espace inattendus.');
      return data.feedback.map((entry: Record<string, unknown> | null) => {
        const { id, createdAt, email, page, message } = entry ?? {};
        if (
          typeof id !== 'string' ||
          typeof createdAt !== 'string' ||
          Number.isNaN(Date.parse(createdAt)) ||
          typeof email !== 'string' ||
          typeof page !== 'string' ||
          typeof message !== 'string'
        ) {
          throw new Error('Avis de l’espace inattendus.');
        }
        return { id, createdAt, email, page, message };
      });
    },

    async readInferenceRoutes(target) {
      const data = await requestInference(target, 'routes') as { routes?: StoredAssignment[] };
      return data.routes ?? [];
    },

    async pushInferenceConnection(target, connection) {
      return await requestInference(target, `connections/${connection.id}`, {
        label: connection.label,
        endpoint: connection.endpoint,
        key: connection.key,
      }) as { id?: string; label?: string; endpoint?: string };
    },

    async disableInferenceConnection(target, connectionId) {
      const response = await send(target.origin, `/api/inference/connections/${encodeURIComponent(connectionId)}/disable`, {
        method: 'POST',
        secret: target.provisionSecret,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new InputError('Coupure d’urgence refusée par l’instance.');
      }
      const applied = await readTenantJson(response) as { id?: unknown; disabledAt?: unknown; aborted?: unknown };
      if (applied.id !== connectionId || typeof applied.disabledAt !== 'string' || typeof applied.aborted !== 'number') {
        throw new InputError('Coupure d’urgence non confirmée par l’instance.');
      }
      return { id: applied.id, disabledAt: applied.disabledAt, aborted: applied.aborted };
    },

    async pushInferenceRoute(target, routeId, route) {
      return await requestInference(
        target,
        `routes/${routeId}`,
        route,
        route.usage === 'chat'
          ? 'Ce nom de chat est déjà utilisé dans l’espace. Choisissez un nom distinct.'
          : 'Cet usage a déjà une affectation active dans cet espace. Actualisez les affectations avant de réessayer.',
      ) as StoredAssignment;
    },

    async readChatSettings(target) {
      const data = await requestInference(target, 'chat-catalogue') as Partial<StoredChatSettings> | null;
      return {
        descriptions: data?.descriptions ?? {},
        ...(data?.defaultRouteId ? { defaultRouteId: data.defaultRouteId } : {}),
        fallbackOrder: data?.fallbackOrder ?? [],
      };
    },

    async pushChatSettings(target, settings) {
      return await requestInference(target, 'chat-catalogue', settings) as StoredChatSettings;
    },
  };
}
