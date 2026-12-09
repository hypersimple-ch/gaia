'use client';

import { ActionButton, ActionToast, Button, FieldFeedback, Input, Label, ListBox, ListBoxItem, Notice, Pictogram, Popover, Radio, RadioGroup, RefreshButton, Select, SelectValue, TextField } from '@gaia/ui';
import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { AiRegisteredModel } from '../../../../src/ai-services';
import type { AiAssignment } from '../../../../src/ai-assignments';
import { singletonUsages, usageLabels, type AiUsage } from '../../../../src/ai-usages';

type Connection = { id: string; serviceId: string; label: string; models: AiRegisteredModel[] };
type Service = { id: string; label: string; endpoint: string; connections: Connection[] };

// One choice of the selector: an exact pre-registered model, told as service / connection label / model id.
// A service and a key alone are never a choice: only a pre-registered model of a connection is offered. A
// model the last successful discovery no longer listed is never offered (ticket #215): no new assignment
// may name it; the existing assignments keep it, flagged below.
type Choice = { registryId: string; serviceLabel: string; connectionLabel: string; modelId: string };

function choicesOf(services: Service[]): Choice[] {
  return services.flatMap(service => service.connections.flatMap(connection => connection.models
    .filter(model => model.available)
    .map(model => ({
      registryId: model.id, serviceLabel: service.label, connectionLabel: `${service.label}/${connection.label}`,
      modelId: model.modelId,
    }))));
}

export function AssignmentsEditor({ slug, csrf, services, assignments }: { slug: string; csrf: string; services: Service[]; assignments?: AiAssignment[] }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string>();
  const [refreshing, startTransition] = useTransition();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [lastRead, setLastRead] = useState({ slug, assignments });
  if (assignments && (lastRead.slug !== slug || lastRead.assignments !== assignments)) setLastRead({ slug, assignments });
  const available = assignments ?? (lastRead.slug === slug ? lastRead.assignments : undefined);
  function refresh() {
    if (refreshing) return;
    startTransition(() => { router.refresh(); setRefreshVersion(version => version + 1); });
  }
  return <>
    {available ? <>
      {!assignments && <div className="provider-read-failure"><Notice error>Impossible d’actualiser les affectations. Les dernières données disponibles sont affichées.</Notice></div>}
      <AssignmentForm key={`${refreshVersion}`} slug={slug} csrf={csrf} services={services} assignments={available}
        readFailed={!assignments} refreshing={refreshing} refresh={refresh} onSuccess={() => { setNotice('Affectation poussée vers l’espace.'); refresh(); }} />
    </> : <div className="provider-read-failure"><Notice error>Affectations indisponibles.</Notice><ActionButton size="sm" isPending={refreshing} onPress={refresh}>Réessayer</ActionButton></div>}
    <ActionToast title={notice} onDismiss={() => setNotice(undefined)} />
  </>;
}

function AssignmentForm({ slug, csrf, services, assignments, readFailed, refreshing, refresh, onSuccess }: {
  slug: string; csrf: string; services: Service[]; assignments: AiAssignment[]; readFailed: boolean; refreshing: boolean; refresh: () => void; onSuccess: () => void;
}) {
  const choices = choicesOf(services);
  const [usage, setUsage] = useState<AiUsage>('chat');
  const [model, setModel] = useState('');
  const [name, setName] = useState('');
  const [inputTariff, setInputTariff] = useState('');
  const [outputTariff, setOutputTariff] = useState('');
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const [fieldError, setFieldError] = useState<{ field?: string; error: string }>();
  const disabled = pending || uncertain || refreshing || readFailed;
  const action = `/api/workspaces/${encodeURIComponent(slug)}/assignments`;
  const selected = choices.find(choice => choice.registryId === model);
  // A singleton usage keeps one active assignment: pushing replaces the active slot, so its name is free.
  const replaced = singletonUsages.includes(usage) ? assignments.find(assignment => assignment.usage === usage) : undefined;
  const remaining = assignments.filter(assignment => assignment !== replaced);
  const duplicate = name.trim() !== '' && remaining.some(assignment => assignment.name.trim().toLocaleLowerCase('fr') === name.trim().toLocaleLowerCase('fr'));
  const validTariff = (raw: string) => /^\d+$/.test(raw.trim()) && Number(raw.trim()) <= 2_147_483_647;
  const canPush = Boolean(selected) && name.trim() !== '' && !duplicate && validTariff(inputTariff) && validTariff(outputTariff);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !canPush) return;
    const body = new URLSearchParams({ csrf, model, usage, name: name.trim(), inputCreditsPerMillion: inputTariff.trim(), outputCreditsPerMillion: outputTariff.trim() });
    setPending(true);
    setMessage('');
    setFieldError(undefined);
    try {
      const response = await fetch(action, { method: 'POST', body });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
      if (response.status === 400) {
        const refusal = await response.json() as { error: string; field?: string };
        setFieldError(refusal);
        setMessage(refusal.error);
        return;
      }
      if (!response.ok) { setMessage(await response.text() || 'Affectation refusée. Actualisez avant de réessayer.'); setUncertain(true); return; }
      setUncertain(true);
      onSuccess();
    } catch { setMessage('Affectation non confirmée. Actualisez avant de réessayer.'); setUncertain(true); }
    finally { setPending(false); }
  }

  return <form className="gaia-form provider-assignments-form" aria-labelledby="assignments-heading" onSubmit={save}>
    <h3 id="assignments-heading">Affecter un modèle préenregistré à un usage</h3>
    <p>Choisissez explicitement le modèle préenregistré exact : service, libellé de connexion d’inférence et identifiant du modèle.
      Le service et la clé seuls ne constituent jamais un choix valide. Le nom affiché et les deux tarifs en crédits IA par million de tokens
      (entrée et sortie) sont propres à cette affectation ; ils ne sont jamais déduits du prix publié par le fournisseur.
      La condensation du contexte et la mémoire persistante ont au plus une affectation active chacune et ne figurent pas dans le sélecteur du chat.</p>
    {assignments.length > 0 && <ul className="assignments-current">
      {assignments.map(assignment => <li key={assignment.id} className={assignment.available ? undefined : 'assignments-missing'}>
        <strong>{assignment.name}</strong>
        <span>{usageLabels[assignment.usage]}</span>
        <span>{assignment.serviceLabel ? `${assignment.serviceLabel} · ` : ''}{assignment.connectionLabel} · {assignment.modelId}</span>
        {!assignment.available && <span className="assignments-flag"><Pictogram name="alerte" className="notice-icon" />Modèle disparu du service : cette affectation est conservée, aucune nouvelle affectation ne peut le nommer.</span>}
        <span>{assignment.inputCreditsPerMillion} / {assignment.outputCreditsPerMillion} crédits IA par million de tokens (entrée / sortie)</span>
      </li>)}
    </ul>}
    {!assignments.some(assignment => assignment.usage === 'chat') && <p className="notice" role="status"><Pictogram name="info" className="notice-icon" /><span>Aucune affectation de chat pour cet espace.</span></p>}
    {!assignments.some(assignment => assignment.usage === 'condensation') && <p className="notice" role="status"><Pictogram name="info" className="notice-icon" /><span>Aucune affectation de condensation du contexte pour cet espace.</span></p>}
    {!assignments.some(assignment => assignment.usage === 'memory') && <p className="notice" role="status"><Pictogram name="info" className="notice-icon" /><span>Aucune affectation de mémoire persistante pour cet espace.</span></p>}
    <fieldset className="provider-assignments-entry" disabled={disabled}>
      <legend>Nouvelle affectation</legend>
      <RadioGroup value={usage} onChange={value => { setUsage(value as AiUsage); setFieldError(undefined); }} isDisabled={disabled}>
        <Label className="gaia-label">Usage</Label>
        <Radio value="chat">Chat</Radio>
        <Radio value="condensation">Condensation du contexte</Radio>
        <Radio value="memory">Mémoire persistante</Radio>
      </RadioGroup>
      {replaced && <p className="notice" role="status"><Pictogram name="info" className="notice-icon" /><span>Une seule affectation active pour cet usage : la nouvelle affectation remplacera « {replaced.name} ».</span></p>}
      <Select value={model || null} onChange={id => { setModel(String(id)); setFieldError(undefined); }} isDisabled={disabled || !choices.length} placeholder="Choisir un modèle préenregistré">
        <Label className="gaia-label">Modèle préenregistré (service / connexion / modèle)</Label>
        <Button className="gaia-button provider-control provider-control-outline assignments-model-trigger"><SelectValue>{selected ? `${selected.connectionLabel} / ${selected.modelId}` : 'Choisir un modèle préenregistré'}</SelectValue><Pictogram name="chevron" /></Button>
        <Popover className="provider-assignments-popover"><ListBox items={choices}>{item => <ListBoxItem id={item.registryId} textValue={`${item.connectionLabel} ${item.modelId}`}>
          {item.connectionLabel} / {item.modelId}
        </ListBoxItem>}</ListBox></Popover>
      </Select>
      <FieldFeedback reserveLine error={fieldError?.field === 'model' ? fieldError.error : undefined} />
      {!choices.length && <p>Aucun modèle préenregistré disponible dans le registre commun. Déclarez un service, une connexion et préenregistrez un modèle dans « Modèles » ; un modèle disparu du service n’est jamais proposé.</p>}
      <TextField className="gaia-text-field" value={name} onChange={value => { setName(value); setFieldError(undefined); }} isRequired isDisabled={disabled} isInvalid={duplicate || fieldError?.field === 'name'}>
        <Label className="gaia-label">Nom de modèle affiché</Label><Input className="gaia-input" maxLength={120} />
        <FieldFeedback reserveLine error={duplicate ? 'Ce nom est déjà utilisé par une autre affectation.' : fieldError?.field === 'name' ? fieldError.error : undefined} />
      </TextField>
      <TextField className="gaia-text-field" value={inputTariff} onChange={value => { setInputTariff(value); setFieldError(undefined); }} isRequired isDisabled={disabled} isInvalid={fieldError?.field === 'inputCreditsPerMillion'}>
        <Label className="gaia-label">Tarif d’entrée (crédits IA par million de tokens)</Label><Input className="gaia-input" inputMode="numeric" />
        <FieldFeedback reserveLine error={fieldError?.field === 'inputCreditsPerMillion' ? fieldError.error : undefined} />
      </TextField>
      <TextField className="gaia-text-field" value={outputTariff} onChange={value => { setOutputTariff(value); setFieldError(undefined); }} isRequired isDisabled={disabled} isInvalid={fieldError?.field === 'outputCreditsPerMillion'}>
        <Label className="gaia-label">Tarif de sortie (crédits IA par million de tokens)</Label><Input className="gaia-input" inputMode="numeric" />
        <FieldFeedback reserveLine error={fieldError?.field === 'outputCreditsPerMillion' ? fieldError.error : undefined} />
      </TextField>
    </fieldset>
    <div className="provider-form-actions">
      <ActionButton variant="primary" type="submit" isPending={pending} isDisabled={uncertain || !canPush || refreshing || readFailed} pendingLabel="Affectation…">Affecter et pousser vers l’espace</ActionButton>
      <RefreshButton aria-label={readFailed ? 'Réessayer' : 'Actualiser les affectations'} isPending={refreshing} isDisabled={pending} onPress={refresh} />
    </div>
    {message && !fieldError && <Notice error>{message}</Notice>}
  </form>;
}
