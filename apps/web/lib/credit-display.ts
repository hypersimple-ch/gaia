export type CreditAlertScope = 'company' | 'individual';

export function formatCreditLabel(percent: number | null): string | undefined {
  if (percent === null) return undefined;
  return `${Math.min(100, Math.max(0, percent))} % de crédits consommés`;
}

export function creditNoticeMessage(scope: CreditAlertScope): string {
  return scope === 'company'
    ? 'L’entreprise a atteint 80\u00a0% de son enveloppe de crédits IA.'
    : 'Vous avez atteint 80\u00a0% de votre limite de crédits IA.';
}
