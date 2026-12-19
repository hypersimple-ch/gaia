import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { type Kysely, type Selectable, type Generated, type Transaction, sql } from 'kysely';
import { createGoogleSession, createInvitedGoogleUser, createInvitedUser } from './auth.js';
import { adminJournalCutoff } from './journal-retention.js';
import { type ChatTables } from './chat-store.js';
import { type CreditTables } from './credits.js';
import { lockWorkspace } from './workspace-lock.js';
import { applyLogoChange, brandLogos, prepareLogoChange, type BrandLogoTables } from './logo.js';
import type { Branding, BrandingFields, BrandingUpdate, ProvisionInput, ProvisionedInvitation } from '@gaia/provisioning';

type Workspace = {
  singleton: Generated<boolean>;
  name: string;
  color: string;
  show_name: Generated<boolean>;
  admin_email: string;
  invitation_nonce: string;
  invitation_expires_at: Generated<Date>;
  invitation_consumed_at: Date | null;
  google_login_enabled: Generated<boolean>;
  google_login_revision: Generated<number>;
  google_tools_drive_read: Generated<boolean>;
  google_tools_docs: Generated<boolean>;
  google_tools_gmail: Generated<boolean>;
  google_tools_sheets: Generated<boolean>;
  google_tools_revision: Generated<number>;
  feedback_enabled: Generated<boolean>;
};

type Rights = { role: 'admin' | 'member'; designer: boolean };
type RightsPatch = Partial<Rights>;
type Invitation = Rights & { email: string };
type InvitationRow = Invitation & {
  id: Generated<string>;
  token_hash: string;
  sent_at: Date;
  expires_at: Date;
};
type AdminAction = 'invitation_created' | 'invitation_resent' | 'invitation_cancelled' |
  'invitation_rights_changed' | 'invitation_accepted' | 'member_rights_changed' | 'member_limit_changed' |
  'credit_envelope_changed';

export type TenantDatabase = CreditTables & ChatTables & BrandLogoTables & {
  gaia_workspace: Workspace;
  gaia_member: { user_id: string; role: Rights['role']; designer: Generated<boolean>; google_subject: string | null; credit_limit: Generated<number | null> };
  gaia_invitation: InvitationRow;
  'gaia_journal.gaia_admin_event': {
    id: Generated<string>;
    occurred_at: Generated<Date>;
    actor_email: string;
    action: AdminAction;
    target_email: string;
  };
  user: { id: string; email: string };
  gaia_feedback: { id: Generated<string>; created_at: Generated<Date>; user_id: string; email: string; page: string; message: string };
  gaia_google_tools_connection: {
    user_id: string;
    google_subject: string;
    google_email: string;
    granted_scopes: string[];
    tokens_ciphertext: Uint8Array;
    expires_at: Date | null;
    needs_reauth: Generated<boolean>;
    connected_at: Generated<Date>;
    updated_at: Generated<Date>;
  };
  gaia_schema_migration: { version: number };
};

const defaultBranding = { name: 'Gaia', color: '#263E6C', showName: false };
const brandingColumns = ['name', 'color', 'show_name as showName'] as const;
const invitationColumns = ['id', 'email', 'role', 'designer', 'sent_at as sentAt', 'expires_at as expiresAt'] as const;
const now = sql<Date>`statement_timestamp()`;
const invitationExpiration = sql<Date>`statement_timestamp() + interval '336 hours'`;

function changedRights(current: Rights, patch: RightsPatch): Rights | undefined {
  const role = patch.role ?? current.role;
  const designer = patch.designer ?? current.designer;
  if (role === current.role && designer === current.designer) return;
  return { role, designer };
}

// A logo to keep that is no longer the one the espace holds: the whole change is rolled back.
class LogoConflict extends Error {}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function issueToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, fields: { token_hash: tokenHash(token), sent_at: now, expires_at: invitationExpiration } };
}

function recordEvent(executor: Transaction<TenantDatabase>, action: AdminAction, actorEmail: string, targetEmail: string) {
  return executor.insertInto('gaia_journal.gaia_admin_event')
    .values({ actor_email: actorEmail, action, target_email: targetEmail }).execute();
}

function members(executor: Kysely<TenantDatabase>) {
  return executor.selectFrom('gaia_member as member').innerJoin('user', 'user.id', 'member.user_id');
}

function brandingValues(input: BrandingFields) {
  return { name: input.name, color: input.color, show_name: input.showName };
}

export function tenantStore(database: Kysely<TenantDatabase>, origin: string, authSecret: string) {
  function tokenFor(nonce: string) {
    // Reconstruct the same invitation after a lost provisioning response without storing its bearer token.
    return createHmac('sha256', authSecret).update(`gaia-invitation\0${origin}\0${nonce}`).digest('base64url');
  }

  function invitationUrl(token: string) {
    return `${origin}/invitation#token=${token}`;
  }

  function pendingFirst(executor: Kysely<TenantDatabase>) {
    return executor.selectFrom('gaia_workspace').where('invitation_consumed_at', 'is', null)
      .where('invitation_expires_at', '>', sql<Date>`clock_timestamp()`);
  }

  async function pendingFirstInvitation(executor: Kysely<TenantDatabase>, token: string) {
    const current = await pendingFirst(executor).select(['invitation_nonce', 'admin_email']).executeTakeFirst();
    if (!current || !timingSafeEqual(Buffer.from(token), Buffer.from(tokenFor(current.invitation_nonce)))) return undefined;
    return current;
  }

  function pendingCompanyInvitation(executor: Kysely<TenantDatabase>, hash: string) {
    return executor.selectFrom('gaia_invitation').select('email').where('token_hash', '=', hash)
      .where('expires_at', '>', now).executeTakeFirst();
  }

  async function withAdmin<T>(
    actorId: string, write: boolean, work: (transaction: Transaction<TenantDatabase>, actorEmail: string) => Promise<T>,
  ) {
    return database.transaction().setIsolationLevel('read committed').execute(async (transaction) => {
      // Take the tenant lock before reading effective rights or counting administrators.
      // The next statement sees the preceding lock holder's committed changes.
      await lockWorkspace(transaction, write);
      const actor = await members(transaction).select('user.email')
        .where('member.user_id', '=', actorId).where('member.role', '=', 'admin').executeTakeFirst();
      if (!actor) return 'forbidden' as const;
      return work(transaction, actor.email);
    });
  }

  async function currentBranding(): Promise<Branding> {
    const row = await database.selectFrom('gaia_workspace')
      .select(brandingColumns).executeTakeFirst();
    return { ...(row ?? defaultBranding), ...await brandLogos(database) };
  }

  async function acceptInvitation(transaction: Transaction<TenantDatabase>, token: string, credential: string | { email: string; subject: string }) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
    const hash = tokenHash(token);
    const company = await pendingCompanyInvitation(transaction, hash);
    const first = company ? undefined : await pendingFirstInvitation(transaction, token);
    if (!company && !first) return false;
    if (typeof credential !== 'string') {
      if ((company?.email ?? first?.admin_email) !== credential.email) return false;
      const existing = await transaction.selectFrom('gaia_member').select('user_id')
        .where('google_subject', '=', credential.subject).executeTakeFirst();
      if (existing) return false;
    }
    let invitation: Invitation | undefined;
    if (first) {
      const claimed = await transaction.updateTable('gaia_workspace')
        .set({ invitation_consumed_at: sql<Date>`clock_timestamp()` })
        .where('invitation_nonce', '=', first.invitation_nonce)
        .where('invitation_consumed_at', 'is', null)
        .where('invitation_expires_at', '>', sql<Date>`clock_timestamp()`)
        .returning('admin_email').executeTakeFirst();
      if (claimed) invitation = { email: claimed.admin_email, role: 'admin', designer: false };
    } else {
      invitation = await transaction.deleteFrom('gaia_invitation')
        .where('token_hash', '=', hash).where('expires_at', '>', now)
        .returning(['email', 'role', 'designer']).executeTakeFirst();
    }
    if (!invitation) return false;
    const { email, role, designer } = invitation;
    const userId = typeof credential === 'string'
      ? await createInvitedUser(transaction, origin, authSecret, email, credential)
      : await createInvitedGoogleUser(transaction, origin, authSecret, email);
    await transaction.insertInto('gaia_member').values({
      user_id: userId, role, designer, google_subject: typeof credential === 'string' ? null : credential.subject,
    }).execute();
    await recordEvent(transaction, 'invitation_accepted', email, email);
    return userId;
  }

  return {
    async googleLoginSetting(): Promise<{ google: boolean; revision: number }> {
      return await database.selectFrom('gaia_workspace')
        .select(['google_login_enabled as google', 'google_login_revision as revision']).executeTakeFirst()
        ?? { google: false, revision: 0 };
    },

    async updateGoogleLoginSetting(input: { google: boolean; revision: number }) {
      return database.transaction().setIsolationLevel('read committed').execute(async transaction => {
        await lockWorkspace(transaction, true);
        return transaction.updateTable('gaia_workspace')
          .set({
            google_login_enabled: input.google,
            google_login_revision: sql<number>`google_login_revision + 1`,
          })
          .where('google_login_revision', '=', input.revision)
          .where('google_login_enabled', '<>', input.google)
          .returning(['google_login_enabled as google', 'google_login_revision as revision']).executeTakeFirst();
      });
    },

    branding: currentBranding,

    // The apparence and its logos, changed together: a logo refused or a logo to keep that changed meanwhile
    // leaves everything as it was.
    async updateBranding(input: BrandingUpdate): Promise<Branding | 'invalid_logo' | 'branding_conflict'> {
      const logo = await prepareLogoChange(input.logo);
      const lightLogo = await prepareLogoChange(input.lightLogo);
      if (logo === 'invalid' || lightLogo === 'invalid') return 'invalid_logo';
      const changed = await database.transaction().setIsolationLevel('read committed').execute(async (transaction) => {
        await lockWorkspace(transaction, true);
        const updated = await transaction.updateTable('gaia_workspace')
          .set(brandingValues(input)).returning(brandingColumns).executeTakeFirst();
        if (!updated) return false;
        if (await applyLogoChange(transaction, 'logo', logo) || await applyLogoChange(transaction, 'light-logo', lightLogo)) {
          throw new LogoConflict();
        }
        return true;
      }).catch((error: unknown) => {
        if (error instanceof LogoConflict) return false;
        throw error;
      });
      return changed ? currentBranding() : 'branding_conflict';
    },

    async provision(input: ProvisionInput): Promise<ProvisionedInvitation | null> {
      const values = { ...brandingValues(input), admin_email: input.email };
      const inserted = await database.insertInto('gaia_workspace')
        .values({ ...values, invitation_nonce: randomBytes(32).toString('base64url') })
        .onConflict((conflict) => conflict.column('singleton').doNothing())
        .returning(['invitation_nonce', 'invitation_expires_at']).executeTakeFirst();
      let invitation = inserted;
      if (!invitation) {
        const current: Selectable<Workspace> | undefined = await pendingFirst(database).selectAll().executeTakeFirst();
        if (!current || current.admin_email !== values.admin_email || current.name !== values.name ||
          current.color !== values.color || current.show_name !== values.show_name) {
          return null;
        }
        invitation = current;
      }
      return {
        invitationUrl: invitationUrl(tokenFor(invitation.invitation_nonce)),
        expiresAt: invitation.invitation_expires_at.toISOString(),
      };
    },

    async reissueFirstInvitation(email?: string): Promise<(ProvisionedInvitation & { email: string }) | null> {
      const invitation = await database.updateTable('gaia_workspace')
        .set({
          ...(email === undefined ? {} : { admin_email: email }),
          invitation_nonce: randomBytes(32).toString('base64url'),
          invitation_expires_at: sql<Date>`default`,
        })
        .where('invitation_consumed_at', 'is', null)
        .returning(['admin_email', 'invitation_nonce', 'invitation_expires_at']).executeTakeFirst();
      if (!invitation) return null;
      return {
        email: invitation.admin_email,
        invitationUrl: invitationUrl(tokenFor(invitation.invitation_nonce)),
        expiresAt: invitation.invitation_expires_at.toISOString(),
      };
    },

    async previewInvitation(token: string): Promise<string | undefined> {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
      return (await pendingCompanyInvitation(database, tokenHash(token)))?.email ??
        (await pendingFirstInvitation(database, token))?.admin_email;
    },

    async accept(token: string, password: string) {
      return database.transaction().setIsolationLevel('read committed').execute(async transaction => {
        await lockWorkspace(transaction, true);
        return acceptInvitation(transaction, token, password);
      });
    },

    async googleSession(identity: { email: string; subject: string }, revision: number, token?: string) {
      return database.transaction().setIsolationLevel('read committed').execute(async transaction => {
        await lockWorkspace(transaction, true);
        const setting = await transaction.selectFrom('gaia_workspace').select('singleton')
          .where('google_login_enabled', '=', true).where('google_login_revision', '=', revision).executeTakeFirst();
        if (!setting) return undefined;
        const id = token ? await acceptInvitation(transaction, token, identity) :
          (await transaction.selectFrom('gaia_member').select('user_id')
            .where('google_subject', '=', identity.subject).executeTakeFirst())?.user_id;
        if (!id) return undefined;
        return createGoogleSession(transaction, origin, authSecret, id);
      });
    },

    rightsFor(userId: string) {
      return database.selectFrom('gaia_member').select(['role', 'designer'])
        .where('user_id', '=', userId).executeTakeFirst();
    },

    users(actorId: string) {
      return withAdmin(actorId, true, async (transaction) => ({
        members: await members(transaction)
          .select(['user.id', 'user.email', 'member.role', 'member.designer'])
          .orderBy('user.email').execute(),
        invitations: await transaction.selectFrom('gaia_invitation').select(invitationColumns).orderBy('email').execute(),
      }));
    },

    createInvitation(actorId: string, input: Invitation) {
      return withAdmin(actorId, true, async (transaction, actorEmail) => {
        const member = await members(transaction).select('user.id').where('user.email', '=', input.email).executeTakeFirst();
        if (member) return 'member_exists' as const;
        const { token, fields } = issueToken();
        const created = await transaction.insertInto('gaia_invitation').values({ ...input, ...fields })
          .onConflict((conflict) => conflict.column('email')
            .doUpdateSet({ id: sql`gen_random_uuid()`, role: input.role, designer: input.designer, ...fields })
            .where('gaia_invitation.expires_at', '<=', now))
          .returning('expires_at').executeTakeFirst();
        if (!created) return 'invitation_pending' as const;
        await recordEvent(transaction, 'invitation_created', actorEmail, input.email);
        return { invitationUrl: invitationUrl(token), expiresAt: created.expires_at.toISOString() };
      });
    },

    resendInvitation(actorId: string, id: string) {
      return withAdmin(actorId, true, async (transaction, actorEmail) => {
        const { token, fields } = issueToken();
        const invitation = await transaction.updateTable('gaia_invitation').set(fields).where('id', '=', id)
          .returning(['email', 'expires_at']).executeTakeFirst();
        if (!invitation) return 'not_found' as const;
        await recordEvent(transaction, 'invitation_resent', actorEmail, invitation.email);
        return { invitationUrl: invitationUrl(token), expiresAt: invitation.expires_at.toISOString() };
      });
    },

    cancelInvitation(actorId: string, id: string) {
      return withAdmin(actorId, true, async (transaction, actorEmail) => {
        const invitation = await transaction.deleteFrom('gaia_invitation').where('id', '=', id)
          .returning('email').executeTakeFirst();
        if (!invitation) return 'not_found' as const;
        await recordEvent(transaction, 'invitation_cancelled', actorEmail, invitation.email);
      });
    },

    changeInvitationRights(actorId: string, id: string, patch: RightsPatch) {
      return withAdmin(actorId, true, async (transaction, actorEmail) => {
        const target = await transaction.selectFrom('gaia_invitation').select(['email', 'role', 'designer'])
          .where('id', '=', id).executeTakeFirst();
        if (!target) return 'not_found' as const;
        const rights = changedRights(target, patch);
        if (!rights) return;
        await transaction.updateTable('gaia_invitation').set(rights).where('id', '=', id).execute();
        await recordEvent(transaction, 'invitation_rights_changed', actorEmail, target.email);
      });
    },

    changeMemberRights(actorId: string, id: string, patch: RightsPatch) {
      return withAdmin(actorId, true, async (transaction, actorEmail) => {
        const target = await members(transaction).select(['user.email', 'member.role', 'member.designer'])
          .where('member.user_id', '=', id).executeTakeFirst();
        if (!target) return 'not_found' as const;
        const rights = changedRights(target, patch);
        if (!rights) return;
        if (target.role === 'admin' && rights.role === 'member') {
          const replacement = await transaction.selectFrom('gaia_member').select('user_id')
            .where('user_id', '!=', id).where('role', '=', 'admin').limit(1).executeTakeFirst();
          if (!replacement) return 'last_admin' as const;
        }
        await transaction.updateTable('gaia_member').set(rights).where('user_id', '=', id).execute();
        await recordEvent(transaction, 'member_rights_changed', actorEmail, target.email);
      });
    },

    journal(actorId: string) {
      return withAdmin(actorId, false, async (transaction) => ({
        events: await transaction.selectFrom('gaia_journal.gaia_admin_event')
          .select(['id', 'occurred_at as occurredAt', 'actor_email as actorEmail', 'action', 'target_email as targetEmail'])
          .where('occurred_at', '>', adminJournalCutoff)
          .orderBy('occurred_at', 'desc').orderBy('id', 'desc').execute(),
      }));
    },
  };
}
