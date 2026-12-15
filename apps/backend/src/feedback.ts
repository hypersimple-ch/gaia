import { type Kysely, type Transaction, sql } from 'kysely';
import { z } from 'zod';
import type { TenantDatabase } from './store.js';

// Avis d’utilisateur (ticket #224, ADR 0002): whether the espace collects them is its own setting, off by
// default, read and changed over the administration channel only. A signed-in person sends one; only the
// administration channel reads them back. Neither the text of an avis nor an address is ever logged.
export const feedbackSettingInput = z.object({ enabled: z.boolean() }).strict();

// The pages of the application an avis comes from: a closed list, never an address, a conversation or a
// search. A new page that shows the sidebar adds its value here.
export const feedbackPages = ['chat', 'reglages', 'administration-utilisateurs', 'administration-credits', 'administration-journal'] as const;

// PostgreSQL stores no NUL character in a text: a message that holds one is refused as malformed.
export const feedbackInput = z.object({
  message: z.string().trim().min(1).max(4000).refine(message => !message.includes('\u0000')),
  page: z.enum(feedbackPages),
}).strict();

export async function migrateFeedback(transaction: Transaction<TenantDatabase>) {
  // Named migrations are independent of the historical integer sequence and of one another.
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('user-feedback') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`alter table gaia_workspace add column if not exists feedback_enabled boolean not null default false`.execute(transaction);
}

// The avis an espace received. No foreign key to the account: an avis does not vanish with it. The
// company is not stored: it is the espace itself.
export async function migrateFeedbackMessages(transaction: Transaction<TenantDatabase>) {
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('user-feedback-messages') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`create table gaia_feedback (
    id uuid primary key default gen_random_uuid(),
    created_at timestamptz not null default clock_timestamp(),
    user_id text not null,
    email text not null,
    page text not null,
    message text not null
  )`.execute(transaction);
}

export function feedbackStore(database: Kysely<TenantDatabase>) {
  return {
    async setting(): Promise<{ enabled: boolean }> {
      return await database.selectFrom('gaia_workspace').select('feedback_enabled as enabled').executeTakeFirst()
        ?? { enabled: false };
    },

    // Idempotent: the applied state is answered whether or not it changed. Undefined before provisioning.
    updateSetting(input: { enabled: boolean }): Promise<{ enabled: boolean } | undefined> {
      return database.updateTable('gaia_workspace').set({ feedback_enabled: input.enabled })
        .returning('feedback_enabled as enabled').executeTakeFirst();
    },

    // Records the avis of a signed-in person, with their address as it is now, if the espace collects
    // avis at that instant. No idempotency key: a request sent twice is recorded twice.
    async send(userId: string, input: z.infer<typeof feedbackInput>): Promise<'sent' | 'feedback_disabled' | 'unauthorized'> {
      // One statement: the person is a member and the espace collects avis, or nothing is recorded.
      const recorded = await sql`insert into gaia_feedback (user_id, email, page, message)
        select "user".id, "user".email, ${input.page}, ${input.message}
        from gaia_member member join "user" on "user".id = member.user_id, gaia_workspace workspace
        where member.user_id = ${userId} and workspace.feedback_enabled`.execute(database);
      if ((recorded.numAffectedRows ?? 0n) > 0n) return 'sent';
      const member = await database.selectFrom('gaia_member').select('user_id').where('user_id', '=', userId).executeTakeFirst();
      return member ? 'feedback_disabled' : 'unauthorized';
    },

    // Every avis the espace received, newest first, whether it still collects avis or not.
    list() {
      return database.selectFrom('gaia_feedback')
        .select(['id', 'created_at as createdAt', 'email', 'page', 'message'])
        .orderBy('created_at', 'desc').orderBy('id', 'desc').execute();
    },
  };
}
