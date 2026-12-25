import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  brandingFieldsInput, brandingUpdateInput, emailInput, provisionInput, type Branding, type BrandingFields,
  type ProvisionInput,
} from '@gaia/provisioning';
import { logoFormatMessage, logoSizeMessage, type LogoCorrection, type LogoMediaType } from '@gaia/provisioning/logo';
import { readLogoFile } from '@gaia/provisioning/logo-file';
import type { GoogleLoginSetting } from './google-login-setting.ts';
import { providerLog } from './log.ts';
import type { StoredAssignment, StoredChatSettings } from './ai-assignments.ts';
import { createCliProvisioner, ProvisionFailure, type Deployment, type Provisioner } from './provisioner.ts';
import {
  createTenantAdminClient,
  InputError,
  type FeedbackSetting,
  type GoogleToolsCapabilityChange,
  type GoogleToolsSetting,
  type InferenceRoutePush,
  type InvitationRequest,
  type LogoFile,
  type ProviderCredits,
  type TenantAdminClient,
} from './tenant-client.ts';

export const slugPattern = '[a-z][a-z0-9]{0,29}(-[a-z0-9]+)*';
const slugRE = new RegExp(`^${slugPattern}$`);

type Status = 'deploying' | 'deployment_uncertain' | 'subnet_exhausted' | 'provision_failed' | 'issuing' | 'invitation_pending' | 'invitation_blocked'
  | 'ready' | 'complete' | 'expired' | 'reissuing' | 'reissue_uncertain' | 'invitation_closed';
// `handoffUntil`: when the invitation link last issued expires, kept once it is handed off (the link is not).
export type Workspace = { slug: string; name: string; origin: string | null; status: Status; brandingUnconfirmed: number; handoffUntil: number | null };
// `logos`: the logos chosen with « Nouvel espace » (#237), as the form sent them; they go to the espace once it is
// provisioned, over the channel of the apparence.
type InitialLogos = { logo: string; lightLogo: string; logoCorrection?: string; logoDisplayColor?: string };
type Pending = { input: ProvisionInput; secret?: string; logos?: InitialLogos };
type Handoff = { email: string; invitationUrl: string };

export { InputError } from './tenant-client.ts';
export type { GoogleLoginSetting } from './google-login-setting.ts';
export type {
  FeedbackSetting,
  GoogleToolsCapabilityChange,
  GoogleToolsSetting,
  LogoFile,
  ProviderCredits,
} from './tenant-client.ts';
export type { Deployment, Provisioner } from './provisioner.ts';

// An avis d'utilisateur as the page « Avis » shows it (ticket #240): what the espace answers, and the espace
// it comes from. `silent`: the espaces that did not answer, whose avis are not shown. Neither the text of
// an avis nor an address is ever logged.
export type ProviderFeedback = { id: string; createdAt: string; email: string; page: string; message: string; slug: string; workspace: string };
export type FeedbackReading = { feedback: ProviderFeedback[]; silent: { slug: string; name: string }[] };

// A logo file chosen in the console (#232), kept here until it goes to the espace with the apparence.
export type StagedLogo = { id: string; name: string; type: LogoMediaType; size: number };
// What the console expects the espace to hold once the apparence is applied: a logo by its hash, with the
// name and the correction it was sent with.
type ExpectedLogo = { sha256: string; name?: string; correction?: LogoCorrection; displayColor?: string };
type ExpectedBranding = { name: string; color: string; showName?: boolean; logo: ExpectedLogo | null; lightLogo: ExpectedLogo | null };
const uploadLifetime = 24 * 60 * 60 * 1000;
// The logos chosen with « Nouvel espace » are kept under no espace until it is created.
const newSpaceUploads = '';
const logoGone = 'Le logo choisi n’est plus disponible. Choisissez le fichier de nouveau.';
// The id of a file chosen in the console, as a form sends it ('upload:<id>').
const uploadedLogoId = (value: string) => /^upload:([0-9a-f-]{36})$/.exec(value)?.[1];
const notConfirmed = 'La modification n’est pas confirmée. Consultez l’apparence de l’espace avant de réessayer.';
const uploadsPerSpace = 20;

export type OpenWorkspacesOptions = {
  provisioner?: Provisioner;
  tenantClient?: TenantAdminClient;
};

export type WorkspaceStore = {
  authenticateGoogleSpace(origin: string, authorization: string): Promise<boolean>;
  list(): Workspace[];
  create(form: URLSearchParams): string;
  resume(slug: string, form?: URLSearchParams): void;
  reissue(slug: string, form?: URLSearchParams): Promise<void>;
  initialBranding(slug: string): BrandingFields | undefined;
  readBranding(slug: string): Promise<{ branding: Branding; confirmed: boolean }>;
  updateBranding(slug: string, form: URLSearchParams): Promise<void>;
  // A logo file chosen on the page Apparence (#232), or with « Nouvel espace » before the espace exists (null,
  // #237), checked and kept until the apparence takes it to the espace.
  stageLogo(slug: string | null, name: string, content: Uint8Array): Promise<StagedLogo>;
  // A logo file to show in the console: one chosen and not yet sent (its id), or one the espace holds.
  logoFile(slug: string | null, reference: string): Promise<LogoFile | undefined>;
  readCredits(slug: string): Promise<ProviderCredits>;
  updateCredits(slug: string, form: URLSearchParams, actor: string): Promise<void>;
  readGoogleLoginSetting(slug: string): Promise<GoogleLoginSetting>;
  updateGoogleLoginSetting(slug: string, change: GoogleLoginSetting): Promise<GoogleLoginSetting>;
  readGoogleToolsCapabilities(slug: string): Promise<GoogleToolsSetting>;
  updateGoogleToolsCapabilities(slug: string, change: GoogleToolsCapabilityChange): Promise<GoogleToolsSetting>;
  // « Recueillir les avis » (ticket #238): read in the espace, and confirmed against the state it applied.
  readFeedbackSetting(slug: string): Promise<FeedbackSetting>;
  updateFeedbackSetting(slug: string, change: FeedbackSetting): Promise<FeedbackSetting>;
  // The avis of every espace whose provisioning is confirmed, whether it still collects any, newest first.
  readFeedback(): Promise<FeedbackReading>;
  // The inference configuration of an espace (tickets #211/#212), read and pushed over the administration
  // channel. A connection push carries a write-only key; it is never returned by a read nor logged.
  readInferenceRoutes(slug: string): Promise<StoredAssignment[]>;
  pushInferenceConnection(slug: string, connection: { id: string; label: string; endpoint: string; key: string }): Promise<void>;
  disableInferenceConnection(slug: string, connectionId: string): Promise<{ id: string; disabledAt: string; aborted: number }>;
  pushInferenceRoute(slug: string, routeId: string, route: InferenceRoutePush): Promise<StoredAssignment>;
  // The conversational settings of the chat assignments (ticket #213): descriptions, default and fallback
  // order, pushed by route id and confirmed against the applied state.
  readChatSettings(slug: string): Promise<StoredChatSettings>;
  pushChatSettings(slug: string, settings: StoredChatSettings): Promise<StoredChatSettings>;
  // The espaces concerned by an inference connection or a pre-registered model (ticket #215): the spaces
  // whose assignments the console pushed or read name that connection, and that model when one is given.
  // `inferenceAssignments` is the whole mirror, as the common registry shows it per connection and model.
  spacesUsing(target: { connectionId: string; model?: string }): { slug: string; name: string }[];
  inferenceAssignments(): { slug: string; name: string; connectionId: string; model: string; usage: string }[];
  handoff(slug: string): Handoff;
  acknowledge(slug: string): void;
};

const deploymentFailureStatuses = ['subnet_exhausted', 'provision_failed', 'deployment_uncertain'] as const;
export function canRecoverDeployment(status: Status) {
  return deploymentFailureStatuses.some(candidate => candidate === status);
}

export const reissueStatuses: readonly Status[] = ['ready', 'complete', 'expired', 'invitation_blocked', 'reissue_uncertain'];
export function canEditWorkspaceSettings({ origin, status }: Workspace) {
  return !!origin && (reissueStatuses.includes(status) || status === 'reissuing' || status === 'invitation_closed');
}

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Variable requise\u00a0: ${name}`);
  return value;
}

function field(form: URLSearchParams, name: string) {
  return form.get(name)?.trim() ?? '';
}

// The fields of an apparence as a form sends them: the box « Afficher aussi le nom de l’entreprise » (#235) is
// sent only when ticked.
function brandingFields(form: URLSearchParams) {
  return {
    name: form.get('name') ?? '',
    color: form.get('color') ?? '',
    showName: form.get('showName') === 'on',
  };
}

function validate(form: URLSearchParams) {
  const slug = field(form, 'slug');
  if (slug.length > 30 || !slugRE.test(slug)) throw new InputError('Identifiant invalide\u00a0: utilisez 1 à 30 lettres minuscules, chiffres ou tirets, en commençant par une lettre.', 'slug');
  const input = provisionInput.safeParse({ ...brandingFields(form), email: form.get('email') ?? '' });
  if (!input.success) {
    const issue = input.error.issues[0];
    const field = issue.path[0];
    throw new InputError(issue.message, field === 'name' || field === 'color' || field === 'email' ? field : undefined);
  }
  return { slug, input: input.data };
}

function sameLogo(actual: Branding['logo'] | Branding['lightLogo'], expected: ExpectedLogo | null) {
  if (!actual || !expected) return !actual && !expected;
  const reading = actual as Branding['lightLogo'] & { correction?: LogoCorrection; displayColor?: string };
  return actual.sha256 === expected.sha256 && (expected.name === undefined || actual.name === expected.name) &&
    (expected.correction === undefined || (reading.correction === expected.correction && reading.displayColor === expected.displayColor));
}

// An intent recorded before #235 says nothing of the name under the logo: it leaves it aside.
function sameBranding(actual: Branding, expected: ExpectedBranding) {
  return actual.name === expected.name && actual.color === expected.color &&
    (expected.showName === undefined || actual.showName === expected.showName) &&
    sameLogo(actual.logo, expected.logo) && sameLogo(actual.lightLogo, expected.lightLogo);
}

// A file name as the console keeps it: without control characters, 255 characters at most.
function logoName(name: string) {
  return name.replace(/\p{Cc}/gu, '').trim().slice(0, 255) || 'logo';
}

const workspaceSelection = `
  SELECT workspace.slug, name, origin, status, (branding_intent.slug IS NOT NULL) AS brandingUnconfirmed, handoff_until AS handoffUntil
  FROM workspace LEFT JOIN branding_intent USING (slug)`;

export function openWorkspaces(options: OpenWorkspacesOptions = {}): WorkspaceStore {
  const provisioner = options.provisioner ?? createCliProvisioner();
  const tenantClient = options.tenantClient ?? createTenantAdminClient();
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
    CREATE TABLE IF NOT EXISTS branding_intent (
      slug TEXT PRIMARY KEY REFERENCES workspace(slug), requested TEXT NOT NULL
    ) STRICT;
    -- The logo files chosen on the page Apparence (#232), until the apparence takes them to the espace. A
    -- file not sent within a day is dropped.
    CREATE TABLE IF NOT EXISTS logo_upload (
      id TEXT PRIMARY KEY, slug TEXT NOT NULL, name TEXT NOT NULL, media_type TEXT NOT NULL,
      content BLOB NOT NULL, sha256 TEXT NOT NULL, created_at INTEGER NOT NULL
    ) STRICT;
    -- The assignments the console pushed or read from each instance (ticket #215): the mirror that names
    -- the espaces concerned by a connection or a pre-registered model. No key is held here.
    CREATE TABLE IF NOT EXISTS inference_assignment (
      slug TEXT NOT NULL REFERENCES workspace(slug), route_id TEXT NOT NULL, connection_id TEXT NOT NULL,
      model TEXT NOT NULL, usage TEXT NOT NULL,
      PRIMARY KEY (slug, route_id)
    ) STRICT;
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

  // Authenticate every remaining encrypted record before any recovery or expiry
  // can change the inventory. A syntactically valid but wrong key must not
  // leave a console that appears ready until somebody tries to open a handoff.
  if (process.env.NODE_ENV === 'development') {
    try {
      const rows = database.prepare(`
        SELECT workspace.slug, status FROM operational_state JOIN workspace USING (slug)
      `).all() as { slug: string; status: Status }[];
      for (const row of rows) load(row.slug, row.status === 'ready' ? 'handoff' : 'pending');
    } catch {
      database.close();
      throw new Error(`Inventaire illisible dans ${directory}\u00a0: vérifier et restaurer sa clé d’origine (GAIA_PROVIDER_STATE_KEY).`);
    }
  }

  transaction(() => {
    database.exec(`
      UPDATE workspace SET status = 'deployment_uncertain' WHERE status = 'deploying';
      UPDATE workspace SET status = 'invitation_pending' WHERE status = 'issuing';
      UPDATE workspace SET status = 'reissue_uncertain' WHERE status = 'reissuing';
    `);
  });

  function clear(slug: string) {
    database.prepare('DELETE FROM operational_state WHERE slug = ?').run(slug);
  }

  const schemaVersion = Number(database.prepare('PRAGMA user_version').get()?.user_version);
  if (schemaVersion === 0) {
    // Convert only recoverable encrypted payloads; handoffs and statuses stay intact.
    transaction(() => {
      const rows = database.prepare("SELECT slug FROM workspace WHERE status IN ('deployment_uncertain', 'invitation_pending')").all();
      for (const { slug } of rows as { slug: string }[]) {
        const pending = load<{ branding: ProvisionInput; secret?: string }>(slug, 'pending');
        store(slug, 'pending', { input: pending.branding, secret: pending.secret });
      }
      database.exec('PRAGMA user_version = 1');
    });
  }

  if (schemaVersion < 2) {
    transaction(() => {
      const rows = database.prepare("SELECT slug FROM workspace WHERE status IN ('deployment_uncertain', 'invitation_pending')").all();
      for (const { slug } of rows as { slug: string }[]) {
        const { input: { name, color, email }, secret } = load<Pending>(slug, 'pending');
        store(slug, 'pending', { input: { name, color, showName: false, email }, secret });
      }
      database.exec(`
        UPDATE branding_intent SET requested = json_remove(requested, '$.radius');
        PRAGMA user_version = 2;
      `);
    });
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
    return database.prepare(`${workspaceSelection} WHERE workspace.slug = ?`).get(slug) as Workspace | undefined;
  }

  function validateDeployment(slug: string, origin: unknown, secret: unknown): Deployment {
    try {
      return provisioner.validate(slug, origin, secret);
    } catch (error) {
      throw new InputError(error instanceof Error ? error.message : 'Origine HTTPS ou secret de provisionnement invalide.');
    }
  }

  async function issue(slug: string, target: Deployment, request: InvitationRequest) {
    const provisioning = 'input' in request;
    try {
      const invitation = await tenantClient.requestInvitation(target, request);
      transaction(() => {
        if (!invitation) {
          clear(slug);
          change(slug, provisioning ? 'invitation_blocked' : 'invitation_closed');
          return;
        }
        store(slug, 'handoff', invitation.handoff);
        database.prepare("UPDATE workspace SET status = 'ready', handoff_until = ? WHERE slug = ?")
          .run(invitation.expiresAt, slug);
      });
    } catch {
      change(slug, provisioning ? 'invitation_pending' : 'reissue_uncertain');
    }
  }

  function claimInvitation(slug: string, target: Deployment, pending: Pending) {
    transaction(() => {
      store(slug, 'pending', { ...pending, secret: target.provisionSecret });
      database.prepare("UPDATE workspace SET origin = ?, status = 'issuing' WHERE slug = ?").run(target.origin, slug);
    });
  }

  async function runDeployment(slug: string, pending: Pending) {
    let target: Deployment;
    try {
      target = await provisioner.provision(slug);
      claimInvitation(slug, target, pending);
    } catch (error) {
      change(slug, error instanceof ProvisionFailure ? error.status : 'deployment_uncertain');
      return;
    }
    await issue(slug, target, { input: pending.input });
    await sendInitialLogos(slug, target, pending);
  }

  // The logos chosen with « Nouvel espace » (#237), sent once the espace is provisioned, with its initial apparence,
  // as the page Apparence sends them. Not confirmed, the espace is said so in the inventory; the files stay in the
  // console for a day, and the page Apparence shows what the espace holds.
  async function sendInitialLogos(slug: string, target: Deployment, { input, logos }: Pending) {
    if (!logos || (!logos.logo && !logos.lightLogo) || workspace(slug)?.status !== 'ready') return;
    const { name, color, showName } = input;
    inspecting.add(slug);
    try {
      await sendBranding(slug, target, prepareBranding(slug, { name, color, showName }, new URLSearchParams(logos)));
    } catch {
      providerLog('Logo initial non confirmé par l’espace.', 'error');
    } finally {
      inspecting.delete(slug);
    }
  }

  function run(job: Promise<void>) {
    void job.catch(() => providerLog('Impossible d’enregistrer le suivi du provisionnement.', 'error')); // Never log command/API output or credentials.
  }

  async function inspect(slug: string, origin: string) {
    return provisioner.inspect(slug, origin);
  }

  function reissuableWorkspace(slug: string) {
    const current = workspace(slug);
    if (current?.origin && reissueStatuses.includes(current.status) && !inspecting.has(slug)) return current;
  }

  function editableWorkspaceOrigin(slug: string) {
    const current = workspace(slug);
    if (!current?.origin || !canEditWorkspaceSettings(current) || inspecting.has(slug)) {
      throw new InputError('Cet espace ne peut pas être modifié dans son état actuel.');
    }
    return current.origin;
  }

  function recordBranding(slug: string, branding: Branding) {
    const intent = database.prepare('SELECT requested FROM branding_intent WHERE slug = ?').get(slug);
    const confirmed = !intent || sameBranding(branding, JSON.parse(intent.requested as string) as ExpectedBranding);
    transaction(() => {
      database.prepare('UPDATE workspace SET name = ? WHERE slug = ?').run(branding.name, slug);
      if (intent && confirmed) database.prepare('DELETE FROM branding_intent WHERE slug = ?').run(slug);
    });
    return confirmed;
  }

  // A change of logo as the page Apparence sends it: none (''), the one the espace holds ('keep:<hash>'), or a
  // file chosen in the console ('upload:<id>'), with what Gaia does with the logo when it is too clear.
  function logoChange(slug: string, form: URLSearchParams, field: 'logo' | 'lightLogo') {
    const value = form.get(field) ?? '';
    if (!value) return { change: null, expected: null };
    const kept = /^keep:([0-9a-f]{64})$/.exec(value);
    if (kept) return { change: { keep: kept[1] }, expected: { sha256: kept[1] } };
    const id = uploadedLogoId(value);
    const row = id && database.prepare('SELECT name, content, sha256 FROM logo_upload WHERE id = ? AND slug = ?')
      .get(id, slug) as { name: string; content: Uint8Array; sha256: string } | undefined;
    if (!row) throw new InputError(logoGone);
    const file = { name: row.name, content: Buffer.from(row.content).toString('base64') };
    if (field === 'lightLogo') return { change: file, expected: { sha256: row.sha256, name: row.name }, upload: id };
    const correction = form.get('logoCorrection') ?? '';
    const displayColor = form.get('logoDisplayColor')?.toUpperCase() || undefined;
    const reading = { correction, ...(displayColor && { displayColor }) } as { correction: LogoCorrection; displayColor?: string };
    return { change: { ...file, ...reading }, expected: { sha256: row.sha256, name: row.name, ...reading }, upload: id };
  }

  // An apparence and its logos as the espace receives them, and what the console expects it to hold once applied.
  function prepareBranding(slug: string, fields: BrandingFields, form: URLSearchParams) {
    const logo = logoChange(slug, form, 'logo');
    const lightLogo = logoChange(slug, form, 'lightLogo');
    const parsed = brandingUpdateInput.safeParse({ ...fields, logo: logo.change, lightLogo: lightLogo.change });
    if (!parsed.success) throw new InputError('Le logo n’a pas pu être lu. Choisissez le fichier de nouveau.');
    const expected: ExpectedBranding = { ...fields, logo: logo.expected, lightLogo: lightLogo.expected };
    return { branding: parsed.data, expected, uploads: [logo.upload, lightLogo.upload] };
  }

  // Sends an apparence to the espace and confirms it against what the espace holds. The intent is recorded before
  // sending: the espace may apply it even if its answer is lost.
  async function sendBranding(slug: string, target: Deployment, { branding, expected, uploads }: ReturnType<typeof prepareBranding>) {
    database.prepare('INSERT OR REPLACE INTO branding_intent (slug, requested) VALUES (?, ?)').run(slug, JSON.stringify(expected));
    let actual: Branding;
    try {
      actual = await tenantClient.updateBranding(target, branding);
      if (!sameBranding(actual, expected)) throw new Error('Apparence inattendue.');
    } catch {
      try {
        actual = await tenantClient.readBranding(target.origin);
      } catch {
        throw new InputError(notConfirmed, undefined, { unconfirmed: true });
      }
    }
    if (!recordBranding(slug, actual)) throw new InputError(notConfirmed, undefined, { unconfirmed: true });
    // Sent and confirmed: the files chosen in the console have done their work.
    for (const id of uploads) {
      if (id) database.prepare('DELETE FROM logo_upload WHERE id = ? AND slug = ?').run(id, slug);
    }
  }

  // The mirror of the assignments of one espace (ticket #215): a full read replaces what the console knew of
  // that space; a confirmed push adds or replaces the one route it names. No key is held here.
  function recordAssignments(slug: string, routes: { routeId: string; connectionId: string; model: string; usage: string }[], full = true) {
    transaction(() => {
      if (full) database.prepare('DELETE FROM inference_assignment WHERE slug = ?').run(slug);
      const insert = database.prepare(`INSERT INTO inference_assignment (slug, route_id, connection_id, model, usage) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (slug, route_id) DO UPDATE SET connection_id = excluded.connection_id, model = excluded.model, usage = excluded.usage`);
      for (const route of routes) insert.run(slug, route.routeId, route.connectionId, route.model, route.usage);
    });
  }

  expire();
  setInterval(() => {
    try { expire(); } catch { providerLog('Impossible de purger les liens d’invitation expirés.', 'error'); }
  }, 60_000).unref();

  return {
    async authenticateGoogleSpace(origin, authorization) {
      const registered = database.prepare(`${workspaceSelection} WHERE workspace.origin = ?`).get(origin) as Workspace | undefined;
      if (!registered || !canEditWorkspaceSettings(registered)) return false;
      const target = await inspect(registered.slug, origin);
      return timingSafeEqual(createHash('sha256').update(authorization).digest(), createHash('sha256').update(`Bearer ${target.provisionSecret}`).digest());
    },
    list() {
      expire();
      return database.prepare(`${workspaceSelection} ORDER BY workspace.slug`).all() as Workspace[];
    },
    create(form: URLSearchParams) {
      const { slug, input } = validate(form);
      if (workspace(slug)) throw new InputError('Cet identifiant existe déjà. Consultez son suivi dans l’inventaire.', 'slug');
      // The logos chosen with the form (#237): files the console keeps for « Nouvel espace », which become the
      // espace's own; a file it no longer keeps stops the creation.
      const logos: InitialLogos = {
        logo: form.get('logo') ?? '', lightLogo: form.get('lightLogo') ?? '',
        ...(form.get('logoCorrection') && { logoCorrection: form.get('logoCorrection')! }),
        ...(form.get('logoDisplayColor') && { logoDisplayColor: form.get('logoDisplayColor')! }),
      };
      const uploads = [logos.logo, logos.lightLogo].filter(Boolean).map(uploadedLogoId);
      const kept = database.prepare('SELECT id FROM logo_upload WHERE id = ? AND slug = ?');
      if (uploads.some((id) => !id || !kept.get(id, newSpaceUploads))) throw new InputError(logoGone);
      const pending: Pending = { input, ...(uploads.length && { logos }) };
      transaction(() => {
        database.prepare("INSERT INTO workspace (slug, name, status) VALUES (?, ?, 'deploying')").run(slug, input.name);
        for (const id of uploads) database.prepare('UPDATE logo_upload SET slug = ? WHERE id = ? AND slug = ?').run(slug, id!, newSpaceUploads);
        store(slug, 'pending', pending);
      });
      run(runDeployment(slug, pending));
      return slug;
    },
    resume(slug: string, form?: URLSearchParams) {
      const current = workspace(slug);
      if (!current || (current.status !== 'invitation_pending' && !canRecoverDeployment(current.status))) {
        throw new InputError('Ce provisionnement ne peut pas être repris dans son état actuel.');
      }
      const pending = load<Pending>(slug, 'pending');
      const target = form
        ? validateDeployment(slug, current.origin ?? field(form, 'origin'), field(form, 'provisionSecret'))
        : validateDeployment(slug, current.origin, pending.secret);
      claimInvitation(slug, target, pending);
      run(issue(slug, target, { input: pending.input }).then(() => sendInitialLogos(slug, target, pending)));
    },
    async reissue(slug: string, form?: URLSearchParams) {
      let email: string | undefined;
      if (form) {
        const parsed = emailInput.safeParse(form.get('email') ?? '');
        if (!parsed.success) throw new InputError(parsed.error.issues[0].message);
        email = parsed.data;
      }
      const current = reissuableWorkspace(slug);
      if (!current?.origin) {
        throw new InputError('Cette invitation ne peut pas être renouvelée dans son état actuel.');
      }
      inspecting.add(slug);
      try {
        let target: Deployment;
        try {
          target = await inspect(slug, current.origin);
        } catch {
          throw new InputError('Impossible de vérifier le déploiement enregistré. Aucun lien n’a été renouvelé.');
        }
        transaction(() => {
          // After an uncertain response the previous URL may no longer work. Never show it again.
          clear(slug);
          database.prepare("UPDATE workspace SET status = 'reissuing', handoff_until = NULL WHERE slug = ?").run(slug);
        });
        run(issue(slug, target, { email }));
      } finally {
        inspecting.delete(slug);
      }
    },
    initialBranding(slug: string) {
      const current = workspace(slug);
      if (!current || canEditWorkspaceSettings(current)) return undefined;
      if (!canRecoverDeployment(current.status) && !['deploying', 'issuing', 'invitation_pending'].includes(current.status)) return undefined;
      const { name, color, showName = false } = load<Pending>(slug, 'pending').input;
      return { name, color, showName };
    },
    async readBranding(slug: string) {
      const origin = editableWorkspaceOrigin(slug);
      inspecting.add(slug);
      try {
        const branding = await tenantClient.readBranding(origin);
        return { branding, confirmed: recordBranding(slug, branding) };
      } catch {
        throw new InputError('Impossible de charger l’apparence de l’espace. Réessayez dans quelques instants.');
      } finally {
        inspecting.delete(slug);
      }
    },
    async updateBranding(slug: string, form: URLSearchParams) {
      const fields = brandingFieldsInput.safeParse(brandingFields(form));
      if (!fields.success) throw new InputError(fields.error.issues[0].message);
      const origin = editableWorkspaceOrigin(slug);
      const prepared = prepareBranding(slug, fields.data, form);
      inspecting.add(slug);
      try {
        let target: Deployment;
        try {
          target = await inspect(slug, origin);
        } catch {
          throw new InputError('Impossible de vérifier le déploiement enregistré. L’apparence n’a pas été modifiée.');
        }
        await sendBranding(slug, target, prepared);
      } finally {
        inspecting.delete(slug);
      }
    },
    async stageLogo(slug: string | null, name: string, content: Uint8Array) {
      const file = await readLogoFile(content);
      if ('error' in file) throw new InputError(file.error === 'size' ? logoSizeMessage : logoFormatMessage, 'logo');
      if (slug !== null) editableWorkspaceOrigin(slug);
      const scope = slug ?? newSpaceUploads;
      const staged = { id: randomUUID(), name: logoName(name), type: file.type, size: file.content.length };
      const now = Date.now();
      transaction(() => {
        database.prepare('DELETE FROM logo_upload WHERE created_at <= ?').run(now - uploadLifetime);
        database.prepare(`DELETE FROM logo_upload WHERE slug = ? AND id NOT IN (
          SELECT id FROM logo_upload WHERE slug = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
        )`).run(scope, scope, uploadsPerSpace - 1);
        database.prepare(`INSERT INTO logo_upload (id, slug, name, media_type, content, sha256, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(staged.id, scope, staged.name, file.type, file.content, file.sha256, now);
      });
      return staged;
    },
    async logoFile(slug: string | null, reference: string) {
      if (reference === 'logo' || reference === 'light-logo') {
        const origin = slug === null ? null : workspace(slug)?.origin;
        return origin ? tenantClient.readLogoFile(origin, reference).catch(() => undefined) : undefined;
      }
      const row = database.prepare('SELECT media_type, content, sha256 FROM logo_upload WHERE id = ? AND slug = ?')
        .get(reference, slug ?? newSpaceUploads) as { media_type: LogoMediaType; content: Uint8Array; sha256: string } | undefined;
      return row && { type: row.media_type, content: row.content, sha256: row.sha256 };
    },
    async readCredits(slug: string) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      return tenantClient.readCredits(target);
    },
    async updateCredits(slug: string, form: URLSearchParams, actor: string) {
      const origin = editableWorkspaceOrigin(slug);
      const kind = field(form, 'kind');
      const raw = field(form, 'amount');
      const amount = Number(raw);
      if (!/^\d+$/.test(raw) || !Number.isSafeInteger(amount) || amount > 2_147_483_647) throw new InputError('Nombre de crédits invalide.');
      const target = await inspect(slug, origin);
      try {
        if (kind === 'initialize') {
          await tenantClient.initializeCredits(target, { startsOn: field(form, 'startsOn'), endsOn: field(form, 'endsOn'), envelope: amount });
        } else {
          await tenantClient.adjustCredits(target, {
            cycleId: field(form, 'cycleId'),
            kind,
            amount,
            expectedEnvelope: Number(field(form, 'expectedEnvelope')),
            expectedNextEnvelope: Number(field(form, 'expectedNextEnvelope')),
            actor,
          });
        }
      } catch (error) {
        if (error instanceof InputError) throw error;
        throw new InputError('Modification non confirmée. Actualisez l’enveloppe avant toute nouvelle demande.');
      }
    },
    async readGoogleLoginSetting(slug: string) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      return tenantClient.readGoogleLoginSetting(target);
    },
    async updateGoogleLoginSetting(slug: string, change: GoogleLoginSetting) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      try {
        return await tenantClient.updateGoogleLoginSetting(target, change);
      } catch {
        throw new InputError('Modification de la connexion Google non confirmée. Actualisez avant de réessayer.');
      }
    },
    async readGoogleToolsCapabilities(slug: string) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      return tenantClient.readGoogleToolsCapabilities(target);
    },
    async updateGoogleToolsCapabilities(slug: string, change: GoogleToolsCapabilityChange) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      try {
        return await tenantClient.updateGoogleToolsCapabilities(target, change);
      } catch {
        throw new InputError('Modification des outils métier Google non confirmée. Actualisez avant de réessayer.');
      }
    },
    async readFeedbackSetting(slug: string) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      return tenantClient.readFeedbackSetting(target);
    },
    async updateFeedbackSetting(slug: string, change: FeedbackSetting) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      try {
        return await tenantClient.updateFeedbackSetting(target, change);
      } catch {
        throw new InputError('Modification du recueil des avis non confirmée. Actualisez avant de réessayer.');
      }
    },
    async readFeedback() {
      expire();
      const confirmed = (database.prepare(workspaceSelection).all() as Workspace[]).filter(canEditWorkspaceSettings);
      const feedback: ProviderFeedback[] = [];
      const silent: FeedbackReading['silent'] = [];
      await Promise.all(confirmed.map(async ({ slug, name }) => {
        try {
          const target = await inspect(slug, editableWorkspaceOrigin(slug));
          for (const entry of await tenantClient.readFeedback(target)) feedback.push({ ...entry, slug, workspace: name });
        } catch {
          // Whatever the reason, nothing of the answer is kept nor logged: the espace is named instead.
          silent.push({ slug, name });
        }
      }));
      return {
        feedback: feedback.sort((a, b) =>
          Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.workspace.localeCompare(b.workspace, 'fr') || a.id.localeCompare(b.id)),
        silent: silent.sort((a, b) => a.name.localeCompare(b.name, 'fr')),
      };
    },
    async readInferenceRoutes(slug: string) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      const routes = await tenantClient.readInferenceRoutes(target);
      // The mirror follows the instance: what it no longer holds no longer concerns this espace.
      recordAssignments(slug, routes.map((route) => ({ routeId: route.id, connectionId: route.connectionId, model: route.model, usage: route.usage })));
      return routes;
    },
    async pushInferenceConnection(slug: string, connection: { id: string; label: string; endpoint: string; key: string }) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      // The applied state is confirmed without the key: the instance never returns it.
      const applied = await tenantClient.pushInferenceConnection(target, connection);
      if (applied.id !== connection.id || applied.label !== connection.label || applied.endpoint !== connection.endpoint) {
        throw new InputError('Connexion d’inférence non confirmée par l’instance. Actualisez avant de réessayer.');
      }
    },
    async disableInferenceConnection(slug: string, connectionId: string) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      return tenantClient.disableInferenceConnection(target, connectionId);
    },
    async pushInferenceRoute(slug: string, routeId: string, route: InferenceRoutePush) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      // A singleton usage (condensation, mémoire) keeps one active assignment; a chat name must be distinct.
      const applied = await tenantClient.pushInferenceRoute(target, routeId, route);
      if (applied.id !== routeId || applied.connectionId !== route.connectionId || applied.model !== route.model ||
        applied.usage !== route.usage || applied.name !== route.name ||
        applied.inputCreditsPerMillion !== route.inputCreditsPerMillion || applied.outputCreditsPerMillion !== route.outputCreditsPerMillion ||
        applied.contextWindow !== route.contextWindow || applied.maxOutputTokens !== route.maxOutputTokens) {
        throw new InputError('Affectation non confirmée par l’instance. Actualisez avant de réessayer.');
      }
      recordAssignments(slug, [{ routeId: applied.id, connectionId: applied.connectionId, model: applied.model, usage: applied.usage }], false);
      return applied;
    },
    async readChatSettings(slug: string) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      return tenantClient.readChatSettings(target);
    },
    async pushChatSettings(slug: string, settings: StoredChatSettings) {
      const target = await inspect(slug, editableWorkspaceOrigin(slug));
      const applied = await tenantClient.pushChatSettings(target, settings);
      // The applied state must be exactly what was pushed: descriptions, default and fallback order.
      if (JSON.stringify(applied.descriptions ?? {}) !== JSON.stringify(settings.descriptions) ||
        (applied.defaultRouteId ?? '') !== (settings.defaultRouteId ?? '') ||
        JSON.stringify(applied.fallbackOrder ?? []) !== JSON.stringify(settings.fallbackOrder)) {
        throw new InputError('Réglages du chat non confirmés par l’instance. Actualisez avant de réessayer.');
      }
      return applied;
    },
    spacesUsing({ connectionId, model }) {
      const rows = (model === undefined
        ? database.prepare('SELECT DISTINCT workspace.slug, workspace.name FROM inference_assignment JOIN workspace USING (slug) WHERE connection_id = ? ORDER BY workspace.slug')
          .all(connectionId)
        : database.prepare('SELECT DISTINCT workspace.slug, workspace.name FROM inference_assignment JOIN workspace USING (slug) WHERE connection_id = ? AND model = ? ORDER BY workspace.slug')
          .all(connectionId, model)) as { slug: string; name: string }[];
      return rows.map(({ slug, name }) => ({ slug, name }));
    },
    inferenceAssignments() {
      const rows = database.prepare(`SELECT workspace.slug, workspace.name, connection_id AS connectionId, model, usage
        FROM inference_assignment JOIN workspace USING (slug) ORDER BY workspace.slug, route_id`).all() as
        { slug: string; name: string; connectionId: string; model: string; usage: string }[];
      return rows.map(({ slug, name, connectionId, model, usage }) => ({ slug, name, connectionId, model, usage }));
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
        // The link is forgotten; its expiry stays, for the fiche to say « Invitation transmise » until then.
        database.prepare("UPDATE workspace SET status = 'complete' WHERE slug = ?").run(slug);
      });
    },
  };
}
