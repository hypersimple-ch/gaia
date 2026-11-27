import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { type Kysely, type Selectable, type Generated, sql } from 'kysely';
import { createInvitedUser } from './auth.js';
import type { Branding, ProvisionInput, ProvisionedInvitation } from '@gaia/provisioning';

type Workspace = {
  singleton: Generated<boolean>;
  name: string;
  logo_url: string;
  color: string;
  admin_email: string;
  invitation_nonce: string;
  invitation_expires_at: Generated<Date>;
  invitation_consumed_at: Date | null;
};

export type TenantDatabase = {
  gaia_workspace: Workspace;
  gaia_member: { user_id: string; role: 'admin' };
  gaia_schema_migration: { version: number };
};

const defaultBranding = { name: 'Gaia', logoUrl: '', color: '#315C49' };
const brandingColumns = ['name', 'logo_url as logoUrl', 'color'] as const;

function brandingValues(input: Branding) {
  return { name: input.name, logo_url: input.logoUrl, color: input.color };
}

export function tenantStore(database: Kysely<TenantDatabase>, origin: string, authSecret: string) {
  function tokenFor(nonce: string) {
    // Reconstruct the same invitation after a lost provisioning response without storing its bearer token.
    return createHmac('sha256', authSecret).update(`gaia-invitation\0${origin}\0${nonce}`).digest('base64url');
  }

  function invitationUrl(nonce: string) {
    return `${origin}/invitation#token=${tokenFor(nonce)}`;
  }

  function pending(executor: Kysely<TenantDatabase>) {
    return executor.selectFrom('gaia_workspace').where('invitation_consumed_at', 'is', null)
      .where('invitation_expires_at', '>', sql<Date>`clock_timestamp()`);
  }

  async function pendingInvitation(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
    const current = await pending(database).select(['invitation_nonce', 'admin_email']).executeTakeFirst();
    if (!current || !timingSafeEqual(Buffer.from(token), Buffer.from(tokenFor(current.invitation_nonce)))) return undefined;
    return current;
  }

  return {
    async branding(): Promise<Branding> {
      const row = await database.selectFrom('gaia_workspace')
        .select(brandingColumns).executeTakeFirst();
      return row ?? defaultBranding;
    },

    async updateBranding(input: Branding): Promise<Branding | undefined> {
      return database.updateTable('gaia_workspace')
        .set(brandingValues(input)).returning(brandingColumns).executeTakeFirst();
    },

    async provision(input: ProvisionInput): Promise<ProvisionedInvitation | null> {
      const values = { ...brandingValues(input), admin_email: input.email };
      const inserted = await database.insertInto('gaia_workspace')
        .values({ ...values, invitation_nonce: randomBytes(32).toString('base64url') })
        .onConflict((conflict) => conflict.column('singleton').doNothing())
        .returning(['invitation_nonce', 'invitation_expires_at']).executeTakeFirst();
      let invitation = inserted;
      if (!invitation) {
        const current: Selectable<Workspace> | undefined = await pending(database).selectAll().executeTakeFirst();
        if (!current || current.admin_email !== values.admin_email || current.name !== values.name ||
          current.logo_url !== values.logo_url || current.color !== values.color) {
          return null;
        }
        invitation = current;
      }
      return {
        invitationUrl: invitationUrl(invitation.invitation_nonce),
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
        invitationUrl: invitationUrl(invitation.invitation_nonce),
        expiresAt: invitation.invitation_expires_at.toISOString(),
      };
    },

    async previewInvitation(token: string): Promise<string | undefined> {
      return (await pendingInvitation(token))?.admin_email;
    },

    async accept(token: string, password: string): Promise<boolean> {
      const current = await pendingInvitation(token);
      if (!current) return false;

      return database.transaction().execute(async (transaction) => {
        // Claim before creating the credential. A losing concurrent request sees no row;
        // a failure during registration rolls the claim back with all identity writes.
        const invitation = await transaction.updateTable('gaia_workspace')
          .set({ invitation_consumed_at: sql<Date>`clock_timestamp()` })
          .where('invitation_nonce', '=', current.invitation_nonce)
          .where('invitation_consumed_at', 'is', null)
          .where('invitation_expires_at', '>', sql<Date>`clock_timestamp()`)
          .returning('admin_email').executeTakeFirst();
        if (!invitation) return false;

        const userId = await createInvitedUser(transaction, origin, authSecret, invitation.admin_email, password);
        await transaction.insertInto('gaia_member').values({ user_id: userId, role: 'admin' }).execute();
        return true;
      });
    },

    async roleFor(userId: string) {
      const member = await database.selectFrom('gaia_member').select('role')
        .where('user_id', '=', userId).executeTakeFirst();
      return member?.role;
    },
  };
}
