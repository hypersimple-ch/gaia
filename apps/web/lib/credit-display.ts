import { writtenPercent } from '@gaia/provisioning/format';

export type CreditAlertScope = 'company' | 'individual';

export function formatCreditLabel(percent: number | null): string | undefined {
  if (percent === null) return undefined;
  return `${writtenPercent(Math.min(100, Math.max(0, percent)))} de crédits consommés`;
}

// Administration › Crédits. The share of an envelope or of a limit that is consumed: rounded down, so that
// « 100 % » is written only once nothing is left, and never above it.
export function consumedShare(consumed: number, total: number): string {
  return writtenPercent(Math.min(100, Math.floor(100 * consumed / total)));
}

// The share of a model in what the cycle has consumed, rounded to the nearest; « 0 % » while nothing is consumed.
export function modelShare(consumed: number, cycleConsumed: number): string {
  return writtenPercent(cycleConsumed ? Math.round(100 * consumed / cycleConsumed) : 0);
}

export function creditNoticeMessage(scope: CreditAlertScope): string {
  return scope === 'company'
    ? 'L’entreprise a atteint 80\u00a0% de son enveloppe de crédits IA.'
    : 'Vous avez atteint 80\u00a0% de votre limite de crédits IA.';
}
