import { type Generated, type Kysely, type Transaction, sql } from 'kysely';
import type { z } from 'zod';
import type { creditAdjustmentInput, creditAllocationsInput, creditCycleInput } from './input.js';
import type { TenantDatabase } from './store.js';
import { lockWorkspace } from './workspace-lock.js';
import pg from 'pg';

// Exact integer reads: PostgreSQL bigint results reach the ledger as BigInt, never as a float (ticket #216).
// int8 carries no other value in this schema; the parser is process-global for every pg client.
pg.types.setTypeParser(20, BigInt);

type Scope = 'company' | 'individual';
type AlertInput = { cycle_id: string; scope: Scope; subject: string };
export type CreditTables = {
  gaia_credit_cycle: { id: Generated<string>; starts_on: string; ends_on: string; envelope: number };
  gaia_credit_allocation: { cycle_id: string; user_id: string; budget: number };
  gaia_credit_usage: {
    event_id: string; cycle_id: string; user_id: string; model: string;
    // Exact sub-credit units (1e-6 credit), stored as numeric(26,6); read back as bigint.
    weighted_microcredits: bigint; charged_microcredits: bigint; occurred_at: Generated<Date>;
  };
  gaia_credit_alert: AlertInput & { id: Generated<string> };
  gaia_credit_alert_ack: { alert_id: string; user_id: string };
  gaia_credit_renewal: { cycle_id: string; initial_envelope: number; recurring: number; next_envelope: number; renewal_day: number; planned: Generated<boolean> };
  gaia_credit_next_allocation: { cycle_id: string; user_id: string; budget: number };
};

type Executor = Transaction<TenantDatabase>;
type CycleInput = z.infer<typeof creditCycleInput>;
type AllocationsInput = z.infer<typeof creditAllocationsInput>;
type AdjustmentInput = z.infer<typeof creditAdjustmentInput>;
type CreditStep = Readonly<{ cycleId: string; userId: string }>;
// The caller weights a call in exact microcredits; no per-call rounding ever happens here (ticket #216).
type UsageEvent = Readonly<{ id: string; model: string; weightedMicrocredits: number }>;
type Settlement = { charged: number; exhausted: boolean };

// One credit is exactly 1e6 microcredits. Budgets and envelopes stay whole credits; every balance and
// cap comparison below runs in exact integer microcredits, so fractional debits never drift.
export const MICRO_PER_CREDIT = 1_000_000;
// Matches the legacy 2_147_483_647-credit ceiling in exact microcredits (< Number.MAX_SAFE_INTEGER, fits numeric(26,6)).
const MAX_MICROCREDITS = 2_147_483_647 * MICRO_PER_CREDIT;
const microBudget = (credits: number) => BigInt(credits) * BigInt(MICRO_PER_CREDIT);
const toCredits = (micro: bigint) => Number(micro) / MICRO_PER_CREDIT;
// Exact sum of debited microcredits, read as bigint so no float ever enters the ledger arithmetic.
const chargedSum = sql<bigint | null>`sum(charged_microcredits)::bigint`;

const today = sql<string>`(statement_timestamp() at time zone 'UTC')::date`;
const cycleColumns = ['id', sql<string>`starts_on::text`.as('startsOn'),
  sql<string>`ends_on::text`.as('endsOn'), 'envelope'] as const;

export function currentCreditCycle(database: Kysely<TenantDatabase>) {
  return database.selectFrom('gaia_credit_cycle').where('starts_on', '<=', today).where('ends_on', '>', today);
}

function member(database: Executor, userId: string) {
  return database.selectFrom('gaia_member').where('user_id', '=', userId).select('role').executeTakeFirst();
}

function spending(database: Executor, cycleId: string) {
  return database.selectFrom('gaia_credit_usage').where('cycle_id', '=', cycleId);
}

function allocations(database: Executor, cycleId: string) {
  return database.selectFrom('gaia_credit_allocation').where('cycle_id', '=', cycleId);
}

async function individualBalance(database: Executor, cycleId: string, userId: string) {
  const consumed = spending(database, cycleId).where('user_id', '=', userId)
    .select(sql<bigint>`coalesce(${chargedSum}, 0::bigint)`.as('consumed'));
  const row = await allocations(database, cycleId).where('user_id', '=', userId)
    .select(['budget', consumed.as('consumed')]).$narrowType<{ consumed: bigint }>()
    .executeTakeFirst();
  return { budget: microBudget(row?.budget ?? 0), consumed: row?.consumed ?? 0n };
}

function memberBalances(database: Executor, cycleId: string) {
  const balances = spending(database, cycleId).select(['user_id', sql<bigint>`coalesce(${chargedSum}, 0::bigint)`.as('consumed')])
    .groupBy('user_id').as('usage');
  return database.selectFrom('gaia_member as member').innerJoin('user', 'user.id', 'member.user_id')
    .leftJoin(allocations(database, cycleId).select(['user_id', 'budget']).as('allocation'),
      'allocation.user_id', 'member.user_id')
    .leftJoin(balances, 'usage.user_id', 'member.user_id')
    .select(['user.id', 'user.email', sql<number>`coalesce(allocation.budget, 0)`.as('budget'),
      sql<bigint>`coalesce(usage.consumed, 0::bigint)`.as('consumedMicro')])
    .$narrowType<{ consumedMicro: bigint }>();
}

async function totalAllocated(database: Executor, cycleId: string) {
  const result = await allocations(database, cycleId)
    .select(sql<number>`coalesce(sum(budget), 0)::int`.as('allocated')).executeTakeFirstOrThrow();
  return result.allocated;
}

function reachesThreshold(consumed: bigint, budget: bigint) {
  return budget > 0n && 5n * consumed >= 4n * budget;
}

async function issueAlerts(database: Executor, alerts: AlertInput[]) {
  if (!alerts.length) return;
  await database.insertInto('gaia_credit_alert').values(alerts)
    .onConflict((conflict) => conflict.columns(['cycle_id', 'scope', 'subject']).doNothing()).execute();
}

function percentUsed(consumed: bigint, budget: bigint) {
  return budget === 0n ? null : Number(100n * consumed / budget);
}

function unreadAlerts(database: Executor, scope: Scope, userId: string) {
  return database.selectFrom('gaia_credit_alert as alert')
    .innerJoin('gaia_credit_cycle as cycle', 'cycle.id', 'alert.cycle_id')
    .select(['alert.id', sql<string>`cycle.starts_on::text`.as('startsOn'),
      sql<string>`cycle.ends_on::text`.as('endsOn')])
    .where('alert.scope', '=', scope).where('alert.subject', '=', scope === 'company' ? '' : userId)
    .where(({ not, exists, selectFrom }) => not(exists(selectFrom('gaia_credit_alert_ack as ack')
      .select('ack.alert_id').whereRef('ack.alert_id', '=', 'alert.id').where('ack.user_id', '=', userId))))
    .orderBy('cycle.starts_on').execute();
}

type Cycle = CycleInput & { id: string };

async function renewalView(database: Executor, cycle: Cycle) {
  const renewal = await database.selectFrom('gaia_credit_renewal').selectAll()
    .select(sql<string>`(
      date_trunc('month', ${cycle.endsOn}::date + interval '1 month')::date +
      least(renewal_day, extract(day from date_trunc('month', ${cycle.endsOn}::date + interval '2 months') - interval '1 day')::int) - 1
    )::text`.as('endsOn'))
    .where('cycle_id', '=', cycle.id).executeTakeFirst();
  if (!renewal) return null;
  return {
    renewal, recurring: renewal.recurring, supplement: cycle.envelope - renewal.recurring,
    next: { startsOn: cycle.endsOn, endsOn: renewal.endsOn, envelope: renewal.next_envelope },
  };
}

async function nextPlan(database: Executor, cycle: Cycle, currentMembers?: { id: string; email: string; budget: number }[]) {
  const view = await renewalView(database, cycle);
  if (!view) return null;
  const members = currentMembers ?? await database.selectFrom('gaia_member as member').innerJoin('user', 'user.id', 'member.user_id')
    .leftJoin(allocations(database, cycle.id).select(['user_id', 'budget']).as('allocation'), 'allocation.user_id', 'member.user_id')
    .select(['user.id', 'user.email', sql<number>`coalesce(allocation.budget, 0)`.as('budget')]).orderBy('user.email').execute();
  const { recurring, next_envelope: envelope, planned } = view.renewal;
  const budgets = planned ? new Map((await database.selectFrom('gaia_credit_next_allocation').selectAll()
    .where('cycle_id', '=', cycle.id).execute()).map(({ user_id, budget }) => [user_id, budget])) : null;
  const total = members.reduce((sum, member) => sum + member.budget, 0);
  const denominator = Math.max(total, recurring, envelope);
  const scaled = members.map(({ id, email, budget }) => ({
    id, email, budget: budgets ? budgets.get(id) ?? 0 :
      denominator === 0 ? 0 : Number(BigInt(budget) * BigInt(envelope) / BigInt(denominator)),
  }));
  return { recurring, supplement: view.supplement, next: {
    ...view.next, allocated: scaled.reduce((sum, member) => sum + member.budget, 0), members: scaled,
  } };
}

export async function renewExpiredCycles(database: Executor) {
  if (await currentCreditCycle(database).select('id').executeTakeFirst()) return;
  let cycle = await database.selectFrom('gaia_credit_cycle').select(cycleColumns)
    .where('ends_on', '<=', today).orderBy('ends_on', 'desc').executeTakeFirst();
  if (!cycle) return;
  for (;;) {
    const plan = await nextPlan(database, cycle);
    if (!plan) return;
    const { next } = plan;
    const renewal = await database.selectFrom('gaia_credit_renewal').select('renewal_day')
      .where('cycle_id', '=', cycle.id).executeTakeFirstOrThrow();
    const { id } = await database.insertInto('gaia_credit_cycle').values({
      starts_on: next.startsOn, ends_on: next.endsOn, envelope: next.envelope,
    }).returning('id').executeTakeFirstOrThrow();
    await database.insertInto('gaia_credit_renewal').values({
      cycle_id: id, initial_envelope: next.envelope, recurring: next.envelope, next_envelope: next.envelope, renewal_day: renewal.renewal_day,
    }).execute();
    if (next.members.length) await database.insertInto('gaia_credit_allocation').values(next.members.map(({ id: user_id, budget }) => ({
      cycle_id: id, user_id, budget,
    }))).execute();
    if (await currentCreditCycle(database).select('id').executeTakeFirst()) return;
    cycle = { id, startsOn: next.startsOn, endsOn: next.endsOn, envelope: next.envelope };
  }
}

async function snapshot(database: Executor, actorId: string, cycle: CycleInput & { id: string }) {
  const allocated = await totalAllocated(database, cycle.id);
  const byModel = (await spending(database, cycle.id).where(sql<boolean>`charged_microcredits > 0`)
    .select(['model', sql<bigint>`coalesce(${chargedSum}, 0::bigint)`.as('consumedMicro')]).groupBy('model')
    .orderBy('consumedMicro', 'desc').orderBy('model').$narrowType<{ consumedMicro: bigint }>().execute())
    .map(({ consumedMicro, ...entry }) => ({ ...entry, consumed: toCredits(consumedMicro) }));
  const consumed = byModel.reduce((total, model) => total + model.consumed, 0);
  const members = (await memberBalances(database, cycle.id).orderBy('consumedMicro', 'desc').orderBy('user.email').execute())
    .map(({ consumedMicro, ...member }) => ({ ...member, consumed: toCredits(consumedMicro) }));
  return {
    cycle: { ...cycle, allocated, unallocated: cycle.envelope - allocated, consumed },
    ...await nextPlan(database, cycle, members),
    members,
    byModel,
    alerts: await unreadAlerts(database, 'company', actorId),
  };
}

export function creditsStore(database: Kysely<TenantDatabase>) {
  function inWorkspace<T>(work: (transaction: Executor, exists: boolean) => Promise<T>) {
    return database.transaction().setIsolationLevel('read committed').execute(async (transaction) => {
      // Serialize all mutations with admissions and permission changes. Read after obtaining the lock.
      const workspace = await lockWorkspace(transaction, true);
      if (workspace) await renewExpiredCycles(transaction);
      return work(transaction, Boolean(workspace));
    });
  }

  return {
    initialize(input: CycleInput) {
      return inWorkspace(async (transaction, exists) => {
        if (!exists) return 'not_found' as const;
        const installed = await transaction.selectFrom('gaia_credit_cycle').select(cycleColumns)
          .orderBy('starts_on').limit(1).executeTakeFirst();
        if (installed) {
          const original = await transaction.selectFrom('gaia_credit_renewal').select('initial_envelope')
            .where('cycle_id', '=', installed.id).executeTakeFirst();
          return installed.startsOn === input.startsOn && installed.endsOn === input.endsOn &&
            (original?.initial_envelope ?? installed.envelope) === input.envelope ? { cycleId: installed.id } : 'cycle_initialized' as const;
        }
        const { startsOn, endsOn, envelope } = input;
        const validity = await sql<{ valid: boolean }>`select ${startsOn}::date <= ${today}
          and ${endsOn}::date > ${today}
          and ${endsOn}::date <= (${startsOn}::date + interval '1 month')::date as valid`.execute(transaction);
        if (!validity.rows[0].valid) return 'invalid_cycle' as const;
        const { id } = await transaction.insertInto('gaia_credit_cycle')
          .values({ starts_on: startsOn, ends_on: endsOn, envelope }).returning('id').executeTakeFirstOrThrow();
        await transaction.insertInto('gaia_credit_renewal').values({
          cycle_id: id, initial_envelope: envelope, recurring: envelope, next_envelope: envelope, renewal_day: Number(endsOn.slice(-2)),
        }).execute();
        return { cycleId: id };
      });
    },

    providerView() {
      return inWorkspace(async (transaction) => {
        const cycle = await currentCreditCycle(transaction).select(cycleColumns).executeTakeFirst();
        if (!cycle) return { cycle: null };
        const view = await renewalView(transaction, cycle);
        if (!view) return { cycle };
        const { recurring, supplement, next } = view;
        return { cycle, recurring, supplement, next };
      });
    },

    adjust(input: AdjustmentInput) {
      return inWorkspace(async (transaction) => {
        const cycle = await currentCreditCycle(transaction).select(cycleColumns).executeTakeFirst();
        if (!cycle || cycle.id !== input.cycleId) return 'cycle_changed' as const;
        const renewal = await transaction.selectFrom('gaia_credit_renewal').selectAll()
          .where('cycle_id', '=', cycle.id).executeTakeFirst();
        if (!renewal) return 'cycle_changed' as const;
        if (cycle.envelope !== input.expectedEnvelope || renewal.next_envelope !== input.expectedNextEnvelope) return 'envelope_changed' as const;
        const recurring = input.kind === 'recurring' ? Math.max(renewal.recurring, input.amount) : renewal.recurring;
        const nextEnvelope = input.kind === 'recurring' ? input.amount : renewal.next_envelope;
        const envelope = cycle.envelope + recurring - renewal.recurring + (input.kind === 'supplement' ? input.amount : 0);
        if (envelope > 2_147_483_647) return 'envelope_exceeded' as const;
        if (envelope === cycle.envelope && nextEnvelope === renewal.next_envelope) return { cycleId: cycle.id };
        if (renewal.planned && nextEnvelope < renewal.next_envelope) {
          const entries = await transaction.selectFrom('gaia_credit_next_allocation').selectAll()
            .where('cycle_id', '=', cycle.id).execute();
          for (const { user_id, budget } of entries) {
            const reduced = Number(BigInt(budget) * BigInt(nextEnvelope) / BigInt(renewal.next_envelope));
            await transaction.updateTable('gaia_credit_next_allocation').set({ budget: reduced })
              .where('cycle_id', '=', cycle.id).where('user_id', '=', user_id).execute();
          }
        }
        await transaction.updateTable('gaia_credit_cycle').set({ envelope }).where('id', '=', cycle.id).execute();
        await transaction.updateTable('gaia_credit_renewal').set({
          recurring, next_envelope: nextEnvelope,
        }).where('cycle_id', '=', cycle.id).execute();
        const workspace = await transaction.selectFrom('gaia_workspace').select('admin_email').executeTakeFirstOrThrow();
        await transaction.insertInto('gaia_journal.gaia_admin_event').values({
          actor_email: input.actor, action: 'credit_envelope_changed', target_email: workspace.admin_email, reason: input.reason,
        }).execute();
        return { cycleId: cycle.id };
      });
    },

    allocateNext(actorId: string, input: AllocationsInput) {
      return inWorkspace(async (transaction) => {
        const actor = await transaction.selectFrom('gaia_member as member').innerJoin('user', 'user.id', 'member.user_id')
          .where('member.user_id', '=', actorId).where('member.role', '=', 'admin').select('user.email').executeTakeFirst();
        if (!actor) return 'forbidden' as const;
        const cycle = await currentCreditCycle(transaction).select(cycleColumns).executeTakeFirst();
        if (!cycle || cycle.id !== input.cycleId) return 'cycle_changed' as const;
        const plan = await nextPlan(transaction, cycle);
        if (!plan) return 'cycle_changed' as const;
        const members = new Map(plan.next.members.map((member) => [member.id, member]));
        const events = [];
        for (const { memberId, previousBudget, budget } of input.allocations) {
          const member = members.get(memberId);
          if (!member) return 'not_found' as const;
          if (member.budget !== previousBudget) return 'allocation_changed' as const;
          if (member.budget === budget) continue;
          member.budget = budget;
          events.push({ actor_email: actor.email, action: 'next_budget_changed' as const, target_email: member.email, reason: input.reason });
        }
        if ([...members.values()].reduce((sum, member) => sum + member.budget, 0) > plan.next.envelope) return 'envelope_exceeded' as const;
        if (events.length) {
          await transaction.deleteFrom('gaia_credit_next_allocation').where('cycle_id', '=', cycle.id).execute();
          await transaction.insertInto('gaia_credit_next_allocation').values([...members.values()].map(({ id, budget }) => ({
            cycle_id: cycle.id, user_id: id, budget,
          }))).execute();
          await transaction.updateTable('gaia_credit_renewal').set({ planned: true }).where('cycle_id', '=', cycle.id).execute();
          await transaction.insertInto('gaia_journal.gaia_admin_event').values(events).execute();
        }
        return snapshot(transaction, actorId, cycle);
      });
    },

    adminView(actorId: string) {
      return inWorkspace(async (transaction) => {
        if ((await member(transaction, actorId))?.role !== 'admin') return 'forbidden' as const;
        const cycle = await currentCreditCycle(transaction).select(cycleColumns).executeTakeFirst();
        return cycle ? snapshot(transaction, actorId, cycle)
          : { cycle: null, alerts: await unreadAlerts(transaction, 'company', actorId) };
      });
    },

    companyAlert(actorId: string) {
      return inWorkspace(async (transaction) => {
        if ((await member(transaction, actorId))?.role !== 'admin') return 'forbidden' as const;
        return { alerts: await unreadAlerts(transaction, 'company', actorId) };
      });
    },

    ownView(userId: string) {
      return inWorkspace(async (transaction) => {
        if (!await member(transaction, userId)) return undefined;
        const cycle = await currentCreditCycle(transaction).select('id').executeTakeFirst();
        const balance = cycle && await individualBalance(transaction, cycle.id, userId);
        return {
          percentUsed: balance ? percentUsed(balance.consumed, balance.budget) : null,
          alerts: await unreadAlerts(transaction, 'individual', userId),
        };
      });
    },

    acknowledge(userId: string, id: string, scope: Scope) {
      return inWorkspace(async (transaction) => {
        const actor = await member(transaction, userId);
        if (!actor) return 'unauthorized' as const;
        if (scope === 'company' && actor.role !== 'admin') return 'not_found' as const;
        const alert = await transaction.selectFrom('gaia_credit_alert').select('id')
          .where('id', '=', id).where('scope', '=', scope)
          .where('subject', '=', scope === 'company' ? '' : userId).executeTakeFirst();
        if (!alert) return 'not_found' as const;
        await transaction.insertInto('gaia_credit_alert_ack').values({ alert_id: id, user_id: userId })
          .onConflict((conflict) => conflict.columns(['alert_id', 'user_id']).doNothing()).execute();
      });
    },

    allocate(actorId: string, input: AllocationsInput) {
      return inWorkspace(async (transaction) => {
        const actor = await transaction.selectFrom('gaia_member as member').innerJoin('user', 'user.id', 'member.user_id')
          .where('member.user_id', '=', actorId).where('member.role', '=', 'admin').select('user.email').executeTakeFirst();
        if (!actor) return 'forbidden' as const;
        const cycle = await currentCreditCycle(transaction).select(cycleColumns).executeTakeFirst();
        if (!cycle || cycle.id !== input.cycleId) return 'cycle_changed' as const;
        const ids = input.allocations.map(({ memberId }) => memberId);
        const balances = await memberBalances(transaction, cycle.id).where('member.user_id', 'in', ids).execute();
        if (balances.length !== ids.length) return 'not_found' as const;
        const byId = new Map(balances.map((balance) => [balance.id, balance]));
        let allocated = await totalAllocated(transaction, cycle.id);
        const changes = [];
        const alerts: AlertInput[] = [];
        const events = [];
        for (const { memberId, budget, previousBudget } of input.allocations) {
          const current = byId.get(memberId)!;
          if (current.budget !== previousBudget) return 'allocation_changed' as const;
          if (microBudget(budget) < current.consumedMicro) return 'budget_below_usage' as const;
          if (budget === previousBudget) continue;
          allocated += budget - previousBudget;
          changes.push({ cycle_id: cycle.id, user_id: memberId, budget });
          events.push({ actor_email: actor.email, action: 'member_budget_changed' as const,
            target_email: current.email, reason: input.reason });
          if (!reachesThreshold(current.consumedMicro, microBudget(previousBudget)) && reachesThreshold(current.consumedMicro, microBudget(budget))) {
            alerts.push({ cycle_id: cycle.id, scope: 'individual', subject: memberId });
          }
        }
        if (allocated > cycle.envelope) return 'envelope_exceeded' as const;
        if (changes.length) {
          await transaction.insertInto('gaia_credit_allocation').values(changes)
            .onConflict((conflict) => conflict.columns(['cycle_id', 'user_id'])
              .doUpdateSet(({ ref }) => ({ budget: ref('excluded.budget') }))).execute();
          await issueAlerts(transaction, alerts);
          await transaction.insertInto('gaia_journal.gaia_admin_event').values(events).execute();
        }
        return snapshot(transaction, actorId, cycle);
      });
    },

    // Authorize each paid inference step using the effective member, with no advance reservation.
    startStep(userId: string): Promise<CreditStep | undefined> {
      return inWorkspace(async (transaction) => {
        if (!await member(transaction, userId)) return;
        const cycle = await currentCreditCycle(transaction).select('id').executeTakeFirst();
        if (!cycle) return;
        const balance = await individualBalance(transaction, cycle.id, userId);
        if (balance.consumed < balance.budget) return { cycleId: cycle.id, userId };
      });
    },

    // The caller supplies the stable event ID and the already-weighted billable usage in exact
    // microcredits (1e-6 credit). Fractional amounts are debited as-is: no per-call ceiling.
    recordUsage(step: CreditStep, { id, model, weightedMicrocredits }: UsageEvent): Promise<Settlement> {
      if (!Number.isSafeInteger(weightedMicrocredits) || weightedMicrocredits < 1 || weightedMicrocredits > MAX_MICROCREDITS ||
        !model.trim() || model.length > 160) throw new Error('Invalid billable credit usage');
      const weighted = BigInt(weightedMicrocredits);
      const { cycleId, userId } = step;
      return inWorkspace(async (transaction) => {
        const prior = await transaction.selectFrom('gaia_credit_usage')
          .select(['cycle_id', 'user_id', 'model',
            sql<bigint>`weighted_microcredits::bigint`.as('weighted_microcredits'),
            sql<bigint>`charged_microcredits::bigint`.as('charged_microcredits')])
          .where('event_id', '=', id).executeTakeFirst();
        if (prior && (prior.cycle_id !== cycleId || prior.user_id !== userId ||
          prior.model !== model || prior.weighted_microcredits !== weighted)) {
          throw new Error('Credit usage event ID already used for different usage');
        }
        const cycle = await transaction.selectFrom('gaia_credit_cycle').select('envelope')
          .where('id', '=', cycleId).executeTakeFirst();
        if (!cycle || !await member(transaction, userId)) {
          return { charged: prior ? toCredits(prior.charged_microcredits) : 0, exhausted: true };
        }
        const { budget, consumed } = await individualBalance(transaction, cycleId, userId);
        if (prior) return { charged: toCredits(prior.charged_microcredits), exhausted: consumed >= budget };
        // Each budget includes its spent credits, and the sum of budgets never exceeds the envelope.
        // The remaining balance caps the debit exactly, down to the microcredit.
        const remaining = budget - consumed;
        const charged = weighted < remaining ? weighted : remaining;
        await transaction.insertInto('gaia_credit_usage').values({
          event_id: id, cycle_id: cycleId, user_id: userId, model, weighted_microcredits: weighted, charged_microcredits: charged,
        }).execute();
        if (charged > 0n) {
          const alerts: AlertInput[] = [];
          if (!reachesThreshold(consumed, budget) && reachesThreshold(consumed + charged, budget)) {
            alerts.push({ cycle_id: cycleId, scope: 'individual', subject: userId });
          }
          const company = await spending(transaction, cycleId)
            .select(sql<bigint>`coalesce(${chargedSum}, 0::bigint)`.as('consumed')).executeTakeFirstOrThrow();
          const envelope = microBudget(cycle.envelope);
          if (!reachesThreshold(company.consumed - charged, envelope) &&
            reachesThreshold(company.consumed, envelope)) {
            alerts.push({ cycle_id: cycleId, scope: 'company', subject: '' });
          }
          await issueAlerts(transaction, alerts);
        }
        return { charged: toCredits(charged), exhausted: consumed + charged >= budget };
      });
    },
  };
}
