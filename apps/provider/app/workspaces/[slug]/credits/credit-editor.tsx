'use client';

import { ActionButton, ActionToast, FieldFeedback, GaiaDateField, GaiaInfoButton, Input, Label, Notice, Radio, RadioGroup, RefreshButton, TextField } from '@gaia/ui';
import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { ProviderCredits } from '../../../../src/workspaces';
const units = new Intl.NumberFormat('fr-CH');

function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addOneMonth(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const next = new Date(y, m, d);
  // Clamp end-of-month overflow cleanly to the last day of the target month.
  if (next.getMonth() !== (m % 12)) next.setDate(0);
  return isoDate(next);
}

function nextMonthRange(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  return { start: isoDate(start), end: isoDate(end) };
}

export function CreditEditor({ slug, csrf, credits }: { slug: string; csrf: string; credits?: ProviderCredits }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string>();
  const [refreshing, startTransition] = useTransition();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [lastRead, setLastRead] = useState({ slug, credits });
  if (credits && (lastRead.slug !== slug || lastRead.credits !== credits)) setLastRead({ slug, credits });
  const available = credits ?? (lastRead.slug === slug ? lastRead.credits : undefined);
  function refresh() {
    if (refreshing) return;
    startTransition(() => { router.refresh(); setRefreshVersion(version => version + 1); });
  }
  return <>
    {available ? <>
      {!credits && <div className="provider-read-failure"><Notice error>Impossible d’actualiser les crédits. Les dernières données disponibles sont affichées.</Notice></div>}
      <CreditForm key={`${JSON.stringify(available)}:${refreshVersion}`} slug={slug} csrf={csrf} credits={available}
        readFailed={!credits} refreshing={refreshing} refresh={refresh} onSuccess={() => { setNotice('Modification enregistrée.'); refresh(); }} />
    </> : <div className="provider-read-failure"><Notice error>Impossible de charger les crédits de cet espace.</Notice><ActionButton size="sm" isPending={refreshing} onPress={refresh}>Réessayer</ActionButton></div>}
    <ActionToast title={notice} onDismiss={() => setNotice(undefined)} />
  </>;
}

function CreditForm({ slug, csrf, credits, readFailed, refreshing, refresh, onSuccess }: {
  slug: string; csrf: string; credits: ProviderCredits; readFailed: boolean; refreshing: boolean; refresh: () => void; onSuccess: () => void;
}) {
  const { cycle, next, recurring = 0, supplement = 0 } = credits;
  const [kind, setKind] = useState('recurring');
  const [amount, setAmount] = useState(String(credits.next?.envelope ?? 0));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [reason, setReason] = useState('');
  const [startsOn, setStartsOn] = useState(() => cycle ? '' : isoDate(new Date()));
  const [endsOn, setEndsOn] = useState(() => cycle ? '' : addOneMonth(isoDate(new Date())));
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const touch = (name: string) => setTouched(current => new Set(current).add(name));
  function invalid(event: FormEvent<HTMLInputElement>, name: string) {
    event.preventDefault();
    touch(name);
    const control = event.currentTarget;
    if (control.form?.querySelector('input:invalid') === control) control.focus();
  }
  const disabled = pending || uncertain || refreshing || readFailed;
  const action = `/api/workspaces/${encodeURIComponent(slug)}/credits`;
  const value = Number(amount);
  const immediate = cycle && (kind === 'supplement' ? cycle.envelope + value : cycle.envelope + Math.max(0, value - recurring));
  const future = kind === 'supplement' ? next?.envelope : value;
  const minAmount = kind === 'supplement' ? 1 : 0;
  const amountError = !/^\d+$/.test(amount) || !Number.isInteger(value) || value < minAmount || value > 2147483647 || (immediate ?? 0) > 2147483647
    ? 'Saisissez un nombre entier de crédits dans les limites autorisées.' : undefined;
  const reasonError = !reason.trim() ? 'Indiquez un motif.' : undefined;
  const dateError = !endsOn || endsOn <= startsOn ? 'Le renouvellement doit suivre le début du cycle.' : undefined;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    if (amountError || (cycle && reasonError) || (!cycle && (!startsOn || dateError))) {
      setTouched(new Set(['startsOn', 'endsOn', 'amount', 'reason']));
      return;
    }
    const body = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) if (typeof value === 'string') body.append(name, value);
    setPending(true);
    setMessage('');
    try {
      const response = await fetch(action, { method: 'POST', body });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
      if (!response.ok) {
        setMessage(await response.text() || 'Demande refusée. Actualisez la page.');
        setUncertain(true);
        return;
      }
      setUncertain(true);
      onSuccess();
    } catch {
      setMessage('Modification non confirmée. Actualisez l’enveloppe avant de réessayer.');
      setUncertain(true);
    } finally { setPending(false); }
  }

  return <div className="provider-credit-layout">
    {cycle && next && <section aria-labelledby="envelope-overview">
      <h3 id="envelope-overview">Enveloppe actuelle et renouvellement</h3>
      <dl className="provider-credit-totals">
        <div><dt>Cycle actuel ({cycle.startsOn} – {cycle.endsOn})</dt><dd>{units.format(cycle.envelope)} crédits</dd></div>
        <div><dt>Niveau récurrent actuel</dt><dd>{units.format(recurring)} crédits</dd></div>
        <div><dt>Supplément expirant au renouvellement</dt><dd>{units.format(supplement)} crédits</dd></div>
        <div><dt>Prochain cycle dès le {next.startsOn}</dt><dd>{units.format(next.envelope)} crédits</dd></div>
      </dl>
    </section>}
    <form className="gaia-form provider-credit-form" action={action} method="post" aria-labelledby="credit-adjust-heading" onSubmit={save}>
      <div className="gaia-heading-info">
        <h3 id="credit-adjust-heading">{cycle ? 'Ajuster l’enveloppe' : 'Configurer le premier cycle'}</h3>
        <GaiaInfoButton label="Informations sur l’ajustement de l’enveloppe">
          <p>{cycle
            ? 'La hausse prend effet immédiatement, la baisse au prochain renouvellement. Le supplément est crédité immédiatement après l’achat hors application et expire au renouvellement.'
            : 'Définissez les dates du premier cycle et l’enveloppe mensuelle récurrente en crédits IA.'}</p>
        </GaiaInfoButton>
      </div>
      <input type="hidden" name="csrf" value={csrf} />
      {cycle && next ? <>
        <input type="hidden" name="cycleId" value={cycle.id} />
        <input type="hidden" name="expectedEnvelope" value={cycle.envelope} />
        <input type="hidden" name="expectedNextEnvelope" value={next.envelope} />
        <RadioGroup name="kind" value={kind} onChange={selected => {
          setKind(selected);
          setAmount(selected === 'recurring' ? String(next.envelope) : '');
        }} isDisabled={disabled}>
          <Label className="gaia-label">Type d’ajustement</Label>
          <Radio value="recurring">Niveau récurrent</Radio>
          <Radio value="supplement">Supplément ponctuel</Radio>
        </RadioGroup>
      </> : <>
        <input type="hidden" name="kind" value="initialize" />
        <div className="provider-credit-presets">
          <ActionButton type="button" size="sm" variant="ghost" isDisabled={disabled} onPress={() => {
            const range = nextMonthRange();
            setStartsOn(range.start);
            setEndsOn(range.end);
          }}>
            1er du mois prochain
          </ActionButton>
        </div>
        <GaiaDateField
          name="startsOn"
          label="Début du cycle"
          value={startsOn}
          onChange={setStartsOn}
          onBlur={() => touch('startsOn')}
          isRequired
          isReadOnly={disabled}
          isInvalid={touched.has('startsOn') && !startsOn}
          reserveLine
          error={touched.has('startsOn') && !startsOn ? 'Indiquez le début du cycle.' : undefined}
        />
        <GaiaDateField
          name="endsOn"
          label="Date du renouvellement"
          value={endsOn}
          onChange={setEndsOn}
          onBlur={() => touch('endsOn')}
          isRequired
          isReadOnly={disabled}
          isInvalid={touched.has('endsOn') && Boolean(dateError)}
          reserveLine
          error={touched.has('endsOn') ? dateError : undefined}
        />
      </>}
      <TextField name="amount" type="number" value={amount} onChange={setAmount} onBlur={() => touch('amount')} isRequired validationBehavior="aria" className="gaia-text-field" isReadOnly={disabled} isInvalid={touched.has('amount') && Boolean(amountError)}>
        <Label className="gaia-label">{cycle && kind === 'supplement' ? 'Crédits supplémentaires' : 'Enveloppe récurrente (crédits)'}</Label>
        <Input className="gaia-input" inputMode="numeric" min={minAmount} max={2147483647} step={1} required onInvalid={event => invalid(event, 'amount')} />
        <FieldFeedback reserveLine error={touched.has('amount') ? amountError : undefined} />
      </TextField>
      {cycle && next && <>
        <TextField name="reason" value={reason} onChange={setReason} onBlur={() => touch('reason')} isRequired validationBehavior="aria" className="gaia-text-field" isReadOnly={disabled} isInvalid={touched.has('reason') && Boolean(reasonError)}>
          <Label className="gaia-label">Motif de l’ajustement (obligatoire)</Label>
          <Input className="gaia-input" maxLength={160} required pattern=".*\S.*" autoComplete="off" onInvalid={event => invalid(event, 'reason')} />
          <FieldFeedback reserveLine error={touched.has('reason') ? reasonError : undefined} />
        </TextField>
        <dl className="provider-credit-totals">
          <div><dt>Enveloppe après ajustement</dt><dd>{amountError ? '—' : `${units.format(immediate!)} crédits`}</dd></div>
          <div><dt>Au prochain renouvellement</dt><dd>{amountError ? '—' : `${units.format(future!)} crédits`}</dd></div>
        </dl>
      </>}
      <div className="provider-form-actions">
        <ActionButton variant="primary" type="submit" isPending={pending} isDisabled={uncertain || refreshing || readFailed} pendingLabel="Enregistrement…">{cycle ? 'Appliquer l’ajustement' : 'Configurer le cycle'}</ActionButton>
        {(cycle || readFailed) && (
          <RefreshButton aria-label={readFailed ? 'Réessayer' : 'Actualiser l’enveloppe'} isPending={refreshing} isDisabled={pending} onPress={refresh} />
        )}
      </div>
      {message && <Notice error>{message}</Notice>}
    </form>
  </div>;
}
