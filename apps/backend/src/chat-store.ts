import { type Generated, type Kysely, type Transaction, sql } from 'kysely';
import type { CondensationCheckpoint } from './conversation-context.js';
import type { ModelTrace } from './inference.js';
import type { TenantDatabase } from './store.js';

export type ChatRunStatus =
  | 'running'
  | 'complete'
  | 'stopped'
  | 'error'
  | 'limited'
  | 'unavailable'
  | 'context_incompatible';

export type AnswerTrace = ModelTrace;
export type ContextStage = { id: string; summary: string; model: AnswerTrace };

export type ChatTables = {
  'gaia_chat.gaia_pending_deletion': {
    id: string;
    user_id: string;
    discarded_status: ChatRunStatus | null;
    discarded_draft: string | null;
    discarded_at: Date | null;
  };
  'gaia_chat.gaia_thread_request': {
    user_id: string;
    request_id: string;
    thread_id: string;
  };
  'gaia_chat.gaia_conversation': {
    id: string;
    user_id: string;
    active_variant_id: string;
    variant_ids: string[];
    preferred_model: string | null;
    accepted_request_ids: Generated<string[]>;
    user_memory_enabled: Generated<boolean>;
    created_at: Generated<Date>;
    updated_at: Generated<Date>;
  };
  'gaia_chat.gaia_variant': {
    id: string;
    conversation_id: string;
    run_status: Generated<ChatRunStatus>;
    rejected_draft: string | null;
    fallback_model: AnswerTrace | null;
    unattached_contexts: Generated<ContextStage[]>;
    last_generation_id: string | null;
    condensation_summary: string | null;
    condensation_cursor_message_id: string | null;
    created_at: Generated<Date>;
    updated_at: Generated<Date>;
  };
};

export type ConversationRecord = {
  id: string;
  userId: string;
  activeVariantId: string;
  variantIds: string[];
  preferredModel?: string;
  acceptedRequestIds: string[];
  userMemoryEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type VariantRecord = {
  id: string;
  conversationId: string;
  runStatus: ChatRunStatus;
  rejectedDraft?: string;
  fallbackModel?: AnswerTrace;
  unattachedContexts: ContextStage[];
  lastGenerationId?: string;
  checkpoint?: CondensationCheckpoint;
  createdAt: Date;
  updatedAt: Date;
};

export type ChatStore = ReturnType<typeof chatStore>;

function toConversationRecord(row: {
  id: string;
  user_id: string;
  active_variant_id: string;
  variant_ids: string[];
  preferred_model: string | null;
  accepted_request_ids: string[];
  user_memory_enabled: boolean;
  created_at: Date;
  updated_at: Date;
}): ConversationRecord {
  return {
    id: row.id,
    userId: row.user_id,
    activeVariantId: row.active_variant_id,
    variantIds: row.variant_ids,
    ...(row.preferred_model !== null ? { preferredModel: row.preferred_model } : {}),
    acceptedRequestIds: row.accepted_request_ids,
    userMemoryEnabled: row.user_memory_enabled,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toVariantRecord(row: {
  id: string;
  conversation_id: string;
  run_status: ChatRunStatus;
  rejected_draft: string | null;
  fallback_model: AnswerTrace | null;
  unattached_contexts: ContextStage[];
  last_generation_id: string | null;
  condensation_summary: string | null;
  condensation_cursor_message_id: string | null;
  created_at: Date;
  updated_at: Date;
}): VariantRecord {
  const checkpoint =
    row.condensation_summary !== null && row.condensation_cursor_message_id !== null
      ? { summary: row.condensation_summary, condensedThroughMessageId: row.condensation_cursor_message_id }
      : undefined;
  return {
    id: row.id,
    conversationId: row.conversation_id,
    runStatus: row.run_status,
    ...(row.rejected_draft !== null ? { rejectedDraft: row.rejected_draft } : {}),
    ...(row.fallback_model !== null ? { fallbackModel: row.fallback_model } : {}),
    unattachedContexts: row.unattached_contexts ?? [],
    ...(row.last_generation_id !== null ? { lastGenerationId: row.last_generation_id } : {}),
    ...(checkpoint ? { checkpoint } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Deterministic migration creating all Gaia-owned chat tables in `gaia_chat`
 * (`gaia_pending_deletion`, `gaia_thread_request`, `gaia_conversation`, `gaia_variant`).
 * Idempotent on fresh installs and pre-existing databases.
 */
export async function migrateChatState(transaction: Transaction<TenantDatabase>): Promise<void> {
  await sql`create table if not exists gaia_schema_feature_migration (name text primary key)`.execute(transaction);
  const installed = await sql`insert into gaia_schema_feature_migration (name)
    values ('chat-state-tables') on conflict do nothing returning name`.execute(transaction);
  // A public-only export can carry gaia_schema_feature_migration without gaia_chat.
  const stateTables = await sql<{ pendingMissing: boolean; conversationMissing: boolean }>`
    select to_regclass('gaia_chat.gaia_pending_deletion') is null as "pendingMissing",
      to_regclass('gaia_chat.gaia_conversation') is null as "conversationMissing"`.execute(transaction);
  const pendingRecreated = stateTables.rows[0].pendingMissing;
  if (installed.rows.length || pendingRecreated || stateTables.rows[0].conversationMissing) {
    await sql`create schema if not exists gaia_chat`.execute(transaction);
    await sql`create table if not exists gaia_chat.gaia_pending_deletion (
      id text primary key,
      user_id text not null
    )`.execute(transaction);
    await sql`create table if not exists gaia_chat.gaia_thread_request (
      user_id text not null,
      request_id text not null,
      thread_id text not null,
      primary key (user_id, request_id)
    )`.execute(transaction);
    await sql`create table if not exists gaia_chat.gaia_conversation (
      id text primary key,
      user_id text not null,
      active_variant_id text not null,
      variant_ids text[] not null,
      preferred_model text,
      accepted_request_ids text[] not null default '{}',
      user_memory_enabled boolean not null default true,
      created_at timestamptz not null default clock_timestamp(),
      updated_at timestamptz not null default clock_timestamp()
    )`.execute(transaction);
    await sql`create index if not exists gaia_conversation_user_id_idx
      on gaia_chat.gaia_conversation (user_id)`.execute(transaction);
    await sql`create table if not exists gaia_chat.gaia_variant (
      id text primary key,
      conversation_id text not null references gaia_chat.gaia_conversation (id) on delete cascade,
      run_status text not null default 'complete'
        check (run_status in ('running', 'complete', 'stopped', 'error', 'limited', 'unavailable', 'context_incompatible')),
      rejected_draft text,
      fallback_model jsonb,
      unattached_contexts jsonb not null default '[]'::jsonb,
      last_generation_id text,
      condensation_summary text,
      condensation_cursor_message_id text,
      created_at timestamptz not null default clock_timestamp(),
      updated_at timestamptz not null default clock_timestamp()
    )`.execute(transaction);
    await sql`create index if not exists gaia_variant_conversation_id_idx
      on gaia_chat.gaia_variant (conversation_id)`.execute(transaction);
  }

  const tombstonesInstalled = await sql`insert into gaia_schema_feature_migration (name)
    values ('chat-discarded-tombstones') on conflict do nothing returning name`.execute(transaction);
  if (tombstonesInstalled.rows.length || pendingRecreated) {
    await sql`alter table gaia_chat.gaia_pending_deletion
      add column if not exists discarded_status text
        check (discarded_status in ('running', 'complete', 'stopped', 'error', 'limited', 'unavailable', 'context_incompatible')),
      add column if not exists discarded_draft text,
      add column if not exists discarded_at timestamptz`.execute(transaction);
  }
}

/**
 * Typed PostgreSQL persistence for Gaia's conversation and variant state,
 * request idempotency, and deferred deletion tombstones.
 */
export function chatStore(database: Kysely<TenantDatabase>) {
  return {
    async listPendingDeletions(): Promise<{ id: string; userId: string; discardedStatus: ChatRunStatus | null; discardedAt: Date | null }[]> {
      const rows = await database
        .selectFrom('gaia_chat.gaia_pending_deletion')
        .select([
          'id',
          'user_id as userId',
          'discarded_status as discardedStatus',
          'discarded_at as discardedAt',
        ])
        .execute();
      return rows;
    },

    async markPendingDeletion(
      userId: string,
      ids: string[],
      options?: { discarded?: { status: ChatRunStatus; draft: string } },
    ): Promise<void> {
      if (!ids.length) return;
      await database.transaction().execute(async (trx) => {
        for (const id of ids) {
          await trx
            .insertInto('gaia_chat.gaia_pending_deletion')
            .values({
              id,
              user_id: userId,
              discarded_status: options?.discarded?.status ?? null,
              discarded_draft: options?.discarded?.draft ?? null,
              discarded_at: options?.discarded ? sql`clock_timestamp()` : null,
            })
            .onConflict((oc) =>
              oc.column('id').doUpdateSet({
                discarded_status: options?.discarded?.status ?? null,
                discarded_draft: options?.discarded?.draft ?? null,
                discarded_at: options?.discarded ? sql`clock_timestamp()` : null,
              }),
            )
            .execute();
          await trx
            .deleteFrom('gaia_chat.gaia_thread_request')
            .where('user_id', '=', userId)
            .where('thread_id', '=', id)
            .execute();
        }
      });
    },

    async getDiscarded(userId: string, id: string): Promise<{ status: ChatRunStatus; draft: string } | undefined> {
      const row = await database
        .selectFrom('gaia_chat.gaia_pending_deletion')
        .select(['discarded_status', 'discarded_draft'])
        .where('id', '=', id)
        .where('user_id', '=', userId)
        .where('discarded_status', 'is not', null)
        .executeTakeFirst();
      if (!row?.discarded_status) return undefined;
      return { status: row.discarded_status, draft: row.discarded_draft ?? '' };
    },

    async consumeDiscarded(userId: string, id: string): Promise<void> {
      await database
        .updateTable('gaia_chat.gaia_pending_deletion')
        .set({ discarded_status: null, discarded_draft: null, discarded_at: null })
        .where('id', '=', id)
        .where('user_id', '=', userId)
        .where('discarded_status', 'is not', null)
        .execute();
    },

    async purgeConversation(conversationId: string): Promise<void> {
      await database
        .deleteFrom('gaia_chat.gaia_conversation')
        .where('id', '=', conversationId)
        .execute();
    },

    async completePurge(conversationId: string): Promise<void> {
      await database.transaction().execute(async (trx) => {
        await trx
          .deleteFrom('gaia_chat.gaia_conversation')
          .where('id', '=', conversationId)
          .execute();
        await trx
          .deleteFrom('gaia_chat.gaia_pending_deletion')
          .where('id', '=', conversationId)
          .execute();
      });
    },

    async findThreadByRequest(userId: string, requestId: string): Promise<string | undefined> {
      const row = await database
        .selectFrom('gaia_chat.gaia_thread_request')
        .select('thread_id')
        .where('user_id', '=', userId)
        .where('request_id', '=', requestId)
        .executeTakeFirst();
      return row?.thread_id;
    },

    async claimThreadRequest(userId: string, requestId: string, threadId: string): Promise<string | undefined> {
      const inserted = await database
        .insertInto('gaia_chat.gaia_thread_request')
        .values({ user_id: userId, request_id: requestId, thread_id: threadId })
        .onConflict((oc) => oc.columns(['user_id', 'request_id']).doNothing())
        .returning('thread_id')
        .executeTakeFirst();
      return inserted?.thread_id;
    },

    async reclaimThreadRequest(userId: string, requestId: string, threadId: string): Promise<void> {
      await database
        .updateTable('gaia_chat.gaia_thread_request')
        .set({ thread_id: threadId })
        .where('user_id', '=', userId)
        .where('request_id', '=', requestId)
        .execute();
    },

    async releaseThreadRequest(userId: string, requestId: string, threadId: string): Promise<void> {
      await database
        .deleteFrom('gaia_chat.gaia_thread_request')
        .where('user_id', '=', userId)
        .where('request_id', '=', requestId)
        .where('thread_id', '=', threadId)
        .execute();
    },

    async listConversations(userId: string): Promise<ConversationRecord[]> {
      const rows = await database
        .selectFrom('gaia_chat.gaia_conversation')
        .selectAll()
        .where('user_id', '=', userId)
        .execute();
      return rows.map(toConversationRecord);
    },

    async getConversation(userId: string, conversationId: string): Promise<ConversationRecord | undefined> {
      const row = await database
        .selectFrom('gaia_chat.gaia_conversation')
        .selectAll()
        .where('id', '=', conversationId)
        .where('user_id', '=', userId)
        .executeTakeFirst();
      return row ? toConversationRecord(row) : undefined;
    },

    async createConversation(input: {
      id: string;
      userId: string;
      activeVariantId: string;
      variantIds: string[];
      preferredModel?: string | null;
      acceptedRequestIds?: string[];
      userMemoryEnabled?: boolean;
      initialStatus?: ChatRunStatus;
      rejectedDraft?: string | null;
      fallbackModel?: AnswerTrace | null;
    }): Promise<void> {
      await database.transaction().execute(async (trx) => {
        await trx
          .insertInto('gaia_chat.gaia_conversation')
          .values({
            id: input.id,
            user_id: input.userId,
            active_variant_id: input.activeVariantId,
            variant_ids: input.variantIds,
            preferred_model: input.preferredModel ?? null,
            accepted_request_ids: input.acceptedRequestIds ?? [],
            user_memory_enabled: input.userMemoryEnabled ?? true,
          })
          .execute();
        await trx
          .insertInto('gaia_chat.gaia_variant')
          .values({
            id: input.activeVariantId,
            conversation_id: input.id,
            run_status: input.initialStatus ?? 'complete',
            rejected_draft: input.rejectedDraft ?? null,
            fallback_model: input.fallbackModel ? sql`${JSON.stringify(input.fallbackModel)}::jsonb` : null,
            unattached_contexts: sql`'[]'::jsonb`,
            last_generation_id: null,
            condensation_summary: null,
            condensation_cursor_message_id: null,
          })
          .execute();
      });
    },

    async updateConversation(
      conversationId: string,
      patch: {
        activeVariantId?: string;
        variantIds?: string[];
        preferredModel?: string | null;
        acceptedRequestIds?: string[];
        userMemoryEnabled?: boolean;
      },
    ): Promise<void> {
      await database
        .updateTable('gaia_chat.gaia_conversation')
        .set({
          ...(patch.activeVariantId !== undefined ? { active_variant_id: patch.activeVariantId } : {}),
          ...(patch.variantIds !== undefined ? { variant_ids: patch.variantIds } : {}),
          ...(patch.preferredModel !== undefined ? { preferred_model: patch.preferredModel } : {}),
          ...(patch.acceptedRequestIds !== undefined ? { accepted_request_ids: patch.acceptedRequestIds } : {}),
          ...(patch.userMemoryEnabled !== undefined ? { user_memory_enabled: patch.userMemoryEnabled } : {}),
          updated_at: sql`clock_timestamp()`,
        })
        .where('id', '=', conversationId)
        .execute();
    },

    async getVariant(variantId: string): Promise<VariantRecord | undefined> {
      const row = await database
        .selectFrom('gaia_chat.gaia_variant')
        .selectAll()
        .where('id', '=', variantId)
        .executeTakeFirst();
      return row ? toVariantRecord(row) : undefined;
    },

    async listVariantIds(conversationId: string): Promise<string[]> {
      const rows = await database
        .selectFrom('gaia_chat.gaia_variant')
        .select('id')
        .where('conversation_id', '=', conversationId)
        .execute();
      return rows.map((r) => r.id);
    },

    async createVariant(input: {
      id: string;
      conversationId: string;
      runStatus: ChatRunStatus;
      rejectedDraft?: string | null;
      fallbackModel?: AnswerTrace | null;
      checkpoint?: CondensationCheckpoint;
    }): Promise<void> {
      await database
        .insertInto('gaia_chat.gaia_variant')
        .values({
          id: input.id,
          conversation_id: input.conversationId,
          run_status: input.runStatus,
          rejected_draft: input.rejectedDraft ?? null,
          fallback_model: input.fallbackModel ? sql`${JSON.stringify(input.fallbackModel)}::jsonb` : null,
          unattached_contexts: sql`'[]'::jsonb`,
          last_generation_id: null,
          condensation_summary: input.checkpoint?.summary ?? null,
          condensation_cursor_message_id: input.checkpoint?.condensedThroughMessageId ?? null,
        })
        .execute();
    },

    async updateVariant(
      variantId: string,
      patch: {
        runStatus?: ChatRunStatus;
        rejectedDraft?: string | null;
        fallbackModel?: AnswerTrace | null;
        unattachedContexts?: ContextStage[];
        lastGenerationId?: string | null;
        checkpoint?: CondensationCheckpoint | null;
      },
    ): Promise<void> {
      await database
        .updateTable('gaia_chat.gaia_variant')
        .set({
          ...(patch.runStatus !== undefined ? { run_status: patch.runStatus } : {}),
          ...(patch.rejectedDraft !== undefined ? { rejected_draft: patch.rejectedDraft } : {}),
          ...(patch.fallbackModel !== undefined
            ? { fallback_model: patch.fallbackModel ? sql`${JSON.stringify(patch.fallbackModel)}::jsonb` : null }
            : {}),
          ...(patch.unattachedContexts !== undefined
            ? { unattached_contexts: sql`${JSON.stringify(patch.unattachedContexts)}::jsonb` }
            : {}),
          ...(patch.lastGenerationId !== undefined ? { last_generation_id: patch.lastGenerationId } : {}),
          ...(patch.checkpoint !== undefined
            ? {
                condensation_summary: patch.checkpoint ? patch.checkpoint.summary : null,
                condensation_cursor_message_id: patch.checkpoint ? patch.checkpoint.condensedThroughMessageId : null,
              }
            : {}),
          updated_at: sql`clock_timestamp()`,
        })
        .where('id', '=', variantId)
        .execute();
    },
  };
}
