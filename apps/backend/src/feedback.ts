import { type Kysely, type Transaction, sql } from 'kysely';
import { z } from 'zod';
import type { TenantDatabase } from './store.js';

// Avis d’utilisateur (ticket #224, ADR 0002): whether the espace collects them is its own setting, off by
// default, read and changed over the administration channel only.
export const feedbackSettingInput = z.object({ enabled: z.boolean() }).strict();

export async function migrateFeedback(transaction: Transaction<TenantDatabase>) {
  // Named migrations are independent of the historical integer sequence and of one another.
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('user-feedback') on conflict do nothing returning name`.execute(transaction);
  if (!installed.rows.length) return;
  await sql`alter table gaia_workspace add column if not exists feedback_enabled boolean not null default false`.execute(transaction);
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
  };
}
