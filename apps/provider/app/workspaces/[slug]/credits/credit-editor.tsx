'use client';

import { ActionButton, Notice } from '@gaia/ui';
import { Input, Label, Radio, RadioGroup, TextField } from 'react-aria-components';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { ProviderCredits } from '../../../../src/workspaces';
const units = new Intl.NumberFormat('fr-CH');

export function CreditEditor({ slug, csrf, credits }: { slug: string; csrf: string; credits: ProviderCredits }) {
  const router = useRouter();
  const [kind, setKind] = useState('recurring');
  const [amount, setAmount] = useState(String(credits.next?.envelope ?? 0));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const { cycle, next, recurring = 0, supplement = 0 } = credits;
  const action = `/api/workspaces/${encodeURIComponent(slug)}/credits`;
  const value = Number(amount);
  const immediate = cycle && (kind === 'supplement' ? cycle.envelope + value : cycle.envelope + Math.max(0, value - recurring));
  const future = kind === 'supplement' ? next?.envelope : value;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || uncertain) return;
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
      setMessage('Modification enregistrée.');
      setUncertain(true);
      router.refresh();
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
    <form className="provider-credit-form" action={action} method="post" aria-labelledby="credit-adjust-heading" onSubmit={save}>
      <h3 id="credit-adjust-heading">{cycle ? 'Ajuster l’enveloppe' : 'Configurer le premier cycle'}</h3>
      <input type="hidden" name="csrf" value={csrf} />
      {cycle && next ? <>
        <input type="hidden" name="cycleId" value={cycle.id} />
        <input type="hidden" name="expectedEnvelope" value={cycle.envelope} />
        <input type="hidden" name="expectedNextEnvelope" value={next.envelope} />
        <RadioGroup name="kind" value={kind} onChange={selected => {
          setKind(selected);
          setAmount(selected === 'recurring' ? String(next.envelope) : '');
        }} isDisabled={pending || uncertain}>
          <Label>Type d’ajustement</Label>
          <Radio value="recurring">Niveau récurrent</Radio>
          <Radio value="supplement">Supplément ponctuel</Radio>
        </RadioGroup>
        <p className="branding-note">La hausse prend effet immédiatement, la baisse au prochain renouvellement. Le supplément est crédité immédiatement après l’achat hors application et expire au renouvellement.</p>
      </> : <>
        <input type="hidden" name="kind" value="initialize" />
        <TextField name="startsOn" type="date" isRequired className="gaia-text-field"><Label className="gaia-label">Début du cycle</Label><Input className="gaia-input" required /></TextField>
        <TextField name="endsOn" type="date" isRequired className="gaia-text-field"><Label className="gaia-label">Date du renouvellement</Label><Input className="gaia-input" required /></TextField>
      </>}
      <TextField name="amount" type="number" value={amount} onChange={setAmount} isRequired className="gaia-text-field" isReadOnly={pending || uncertain}>
        <Label className="gaia-label">{cycle && kind === 'supplement' ? 'Crédits supplémentaires' : 'Enveloppe récurrente (crédits)'}</Label>
        <Input className="gaia-input" inputMode="numeric" min={kind === 'supplement' ? 1 : 0} max={2147483647} step={1} required />
      </TextField>
      {cycle && next && <>
        <TextField name="reason" isRequired className="gaia-text-field" isReadOnly={pending || uncertain}><Label className="gaia-label">Motif de l’ajustement (obligatoire)</Label><Input className="gaia-input" maxLength={160} required pattern=".*\S.*" /></TextField>
        {amount.trim() && Number.isInteger(value) && value >= 0 && <dl className="provider-credit-totals">
          <div><dt>Enveloppe après ajustement</dt><dd>{units.format(immediate!)} crédits</dd></div>
          <div><dt>Au prochain renouvellement</dt><dd>{units.format(future!)} crédits</dd></div>
        </dl>}
      </>}
      <ActionButton className="provider-control provider-control-primary" type="submit" isPending={pending} isDisabled={uncertain} pendingLabel="Enregistrement…">{cycle ? 'Appliquer l’ajustement' : 'Configurer le cycle'}</ActionButton>
      {message && <div role="status"><Notice>{message}</Notice></div>}
      {uncertain && <button type="button" className="provider-control provider-control-outline" onClick={() => window.location.reload()}>Actualiser l’enveloppe</button>}
    </form>
  </div>;
}
