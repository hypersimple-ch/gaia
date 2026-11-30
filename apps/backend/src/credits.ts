import { type Generated, type Kysely, type Transaction, sql } from 'kysely';
import type { z } from 'zod';
import type { creditAllocationsInput, creditCycleInput } from './input.js';
import type { TenantDatabase } from './store.js';
import { lockWorkspace } from './workspace-lock.js';

type Scope = 'company' | 'individual';
type AlertInput = { cycle_id: string; scope: Scope; subject: string };
export type CreditTables = {
  gaia_credit_cycle: { id: Generated<string>; starts_on: string; ends_on: string; envelope: number };
  gaia_credit_allocation: { cycle_id: string; user_id: string; budget: number };
  gaia_credit_usage: {
    event_id: string; cycle_id: string; user_id: string; model: string;
    weighted_credits: number; charged: number; occurred_at: Generated<Date>;
  };
  gaia_credit_alert: AlertInput & { id: Generated<string> };
  gaia_credit_alert_ack: { alert_id: string; user_id: string };
};

type Executor = Transaction<TenantDatabase>;
type CycleInput = z.infer<typeof creditCycleInput>;
type AllocationsInput = z.infer<typeof creditAllocationsInput>;
type CreditStep = Readonly<{ cycleId: string; userId: string }>;
type UsageEvent = Readonly<{ id: string; model: string; weightedCredits: number }>;
type Settlement = { charged: number; exhausted: boolean };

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
    .select(sql<number>`coalesce(sum(charged), 0)::int`.as('consumed'));
  return await allocations(database, cycleId).where('user_id', '=', userId)
    .select(['budget', consumed.as('consumed')]).$narrowType<{ consumed: number }>()
    .executeTakeFirst() ?? { budget: 0, consumed: 0 };
}

function memberBalances(database: Executor, cycleId: string) {
  const balances = spending(database, cycleId).select(['user_id', sql<number>`sum(charged)::int`.as('consumed')])
    .groupBy('user_id').as('usage');
  return database.selectFrom('gaia_member as member').innerJoin('user', 'user.id', 'member.user_id')
    .leftJoin(allocations(database, cycleId).select(['user_id', 'budget']).as('allocation'),
      'allocation.user_id', 'member.user_id')
    .leftJoin(balances, 'usage.user_id', 'member.user_id')
    .select(['user.id', 'user.email', sql<number>`coalesce(allocation.budget, 0)`.as('budget'),
      sql<number>`coalesce(usage.consumed, 0)`.as('consumed')]);
}

async function totalAllocated(database: Executor, cycleId: string) {
  const result = await allocations(database, cycleId)
    .select(sql<number>`coalesce(sum(budget), 0)::int`.as('allocated')).executeTakeFirstOrThrow();
  return result.allocated;
}

function reachesThreshold(consumed: number, budget: number) {
  return budget > 0 && 5 * consumed >= 4 * budget;
}

async function issueAlerts(database: Executor, alerts: AlertInput[]) {
  if (!alerts.length) return;
  await database.insertInto('gaia_credit_alert').values(alerts)
    .onConflict((conflict) => conflict.columns(['cycle_id', 'scope', 'subject']).doNothing()).execute();
}

function percentUsed(consumed: number, budget: number) {
  return budget === 0 ? null : Math.floor(100 * consumed / budget);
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

async function snapshot(database: Executor, actorId: string, cycle: CycleInput & { id: string }) {
  const allocated = await totalAllocated(database, cycle.id);
  const byModel = await spending(database, cycle.id).where('charged', '>', 0)
    .select(['model', sql<number>`sum(charged)::int`.as('consumed')]).groupBy('model')
    .orderBy('consumed', 'desc').orderBy('model').execute();
  const consumed = byModel.reduce((total, model) => total + model.consumed, 0);
  const members = await memberBalances(database, cycle.id).orderBy('consumed', 'desc').orderBy('user.email').execute();
  return {
    cycle: { ...cycle, allocated, unallocated: cycle.envelope - allocated, consumed },
    members,
    byModel,
    alerts: await unreadAlerts(database, 'company', actorId),
  };
}

export function creditsStore(database: Kysely<TenantDatabase>) {
  function inWorkspace<T>(write: boolean, work: (transaction: Executor, exists: boolean) => Promise<T>) {
    return database.transaction().setIsolationLevel('read committed').execute(async (transaction) => {
      // Serialize all mutations with admissions and permission changes. Read after obtaining the lock.
      const workspace = await lockWorkspace(transaction, write);
      return work(transaction, Boolean(workspace));
    });
  }

  return {
    initialize(input: CycleInput) {
      return inWorkspace(true, async (transaction, exists) => {
        if (!exists) return 'not_found' as const;
        const installed = await transaction.selectFrom('gaia_credit_cycle').select(cycleColumns)
          .orderBy('starts_on').limit(1).executeTakeFirst();
        if (installed) {
          return installed.startsOn === input.startsOn && installed.endsOn === input.endsOn &&
            installed.envelope === input.envelope ? { cycleId: installed.id } : 'cycle_initialized' as const;
        }
        const { startsOn, endsOn, envelope } = input;
        const validity = await sql<{ valid: boolean }>`select ${startsOn}::date <= ${today}
          and ${endsOn}::date > ${today}
          and ${endsOn}::date <= (${startsOn}::date + interval '1 month')::date as valid`.execute(transaction);
        if (!validity.rows[0].valid) return 'invalid_cycle' as const;
        const { id } = await transaction.insertInto('gaia_credit_cycle')
          .values({ starts_on: startsOn, ends_on: endsOn, envelope }).returning('id').executeTakeFirstOrThrow();
        return { cycleId: id };
      });
    },

    adminView(actorId: string) {
      return inWorkspace(false, async (transaction) => {
        if ((await member(transaction, actorId))?.role !== 'admin') return 'forbidden' as const;
        const cycle = await currentCreditCycle(transaction).select(cycleColumns).executeTakeFirst();
        return cycle ? snapshot(transaction, actorId, cycle)
          : { cycle: null, alerts: await unreadAlerts(transaction, 'company', actorId) };
      });
    },

    companyAlert(actorId: string) {
      return inWorkspace(false, async (transaction) => {
        if ((await member(transaction, actorId))?.role !== 'admin') return 'forbidden' as const;
        return { alerts: await unreadAlerts(transaction, 'company', actorId) };
      });
    },

    ownView(userId: string) {
      return inWorkspace(false, async (transaction) => {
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
      return inWorkspace(true, async (transaction) => {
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
      return inWorkspace(true, async (transaction) => {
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
          if (budget < current.consumed) return 'budget_below_usage' as const;
          if (budget === previousBudget) continue;
          allocated += budget - previousBudget;
          changes.push({ cycle_id: cycle.id, user_id: memberId, budget });
          events.push({ actor_email: actor.email, action: 'member_budget_changed' as const,
            target_email: current.email, reason: input.reason });
          if (!reachesThreshold(current.consumed, previousBudget) && reachesThreshold(current.consumed, budget)) {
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
      return inWorkspace(false, async (transaction) => {
        if (!await member(transaction, userId)) return;
        const cycle = await currentCreditCycle(transaction).select('id').executeTakeFirst();
        if (!cycle) return;
        const balance = await individualBalance(transaction, cycle.id, userId);
        if (balance.consumed < balance.budget) return { cycleId: cycle.id, userId };
      });
    },

    // The caller supplies the stable event ID and the already-weighted billable usage.
    recordUsage(step: CreditStep, { id, model, weightedCredits }: UsageEvent): Promise<Settlement> {
      if (!Number.isInteger(weightedCredits) || weightedCredits < 1 || weightedCredits > 2_147_483_647 ||
        !model.trim() || model.length > 160) throw new Error('Invalid billable credit usage');
      const { cycleId, userId } = step;
      return inWorkspace(true, async (transaction) => {
        const prior = await transaction.selectFrom('gaia_credit_usage')
          .select(['cycle_id', 'user_id', 'model', 'weighted_credits', 'charged'])
          .where('event_id', '=', id).executeTakeFirst();
        if (prior && (prior.cycle_id !== cycleId || prior.user_id !== userId ||
          prior.model !== model || prior.weighted_credits !== weightedCredits)) {
          throw new Error('Credit usage event ID already used for different usage');
        }
        const cycle = await transaction.selectFrom('gaia_credit_cycle').select('envelope')
          .where('id', '=', cycleId).executeTakeFirst();
        if (!cycle || !await member(transaction, userId)) {
          return { charged: prior?.charged ?? 0, exhausted: true };
        }
        const { budget, consumed } = await individualBalance(transaction, cycleId, userId);
        if (prior) return { charged: prior.charged, exhausted: consumed >= budget };
        // Each budget includes its spent credits, and the sum of budgets never exceeds the envelope.
        const charged = Math.min(weightedCredits, budget - consumed);
        await transaction.insertInto('gaia_credit_usage').values({
          event_id: id, cycle_id: cycleId, user_id: userId, model, weighted_credits: weightedCredits, charged,
        }).execute();
        if (charged) {
          const alerts: AlertInput[] = [];
          if (!reachesThreshold(consumed, budget) && reachesThreshold(consumed + charged, budget)) {
            alerts.push({ cycle_id: cycleId, scope: 'individual', subject: userId });
          }
          const company = await spending(transaction, cycleId)
            .select(sql<number>`sum(charged)::int`.as('consumed')).executeTakeFirstOrThrow();
          if (!reachesThreshold(company.consumed - charged, cycle.envelope) &&
            reachesThreshold(company.consumed, cycle.envelope)) {
            alerts.push({ cycle_id: cycleId, scope: 'company', subject: '' });
          }
          await issueAlerts(transaction, alerts);
        }
        return { charged, exhausted: consumed + charged >= budget };
      });
    },
  };
}
