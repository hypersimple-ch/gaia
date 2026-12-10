'use client';

import { ActionButton, ActionToast, Button, Checkbox, FieldFeedback, GaiaModal, Input, Label, ListBox, ListBoxItem, Notice, Pictogram, Popover, Radio, RadioGroup, RefreshButton, Select, SelectValue, TextArea, TextField } from '@gaia/ui';
import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { AiRegisteredModel } from '../../../../src/ai-services';
import type { AiAssignment, StoredChatSettings } from '../../../../src/ai-assignments';
import { buildAssignmentPreview, type AssignmentPreview, type AssignmentPreviewSnapshot } from '../../../../src/assignment-preview';
import { singletonUsages, usageLabels, type AiUsage } from '../../../../src/ai-usages';

type Connection = { id: string; serviceId: string; label: string; models: AiRegisteredModel[] };
type Service = { id: string; label: string; endpoint: string; connections: Connection[] };

// One choice of the selector: an exact pre-registered model, told as service / connection label / model id.
// A service and a key alone are never a choice: only a pre-registered model of a connection is offered. A
// model the last successful discovery no longer listed is never offered (ticket #215): no new assignment
// may name it; the existing assignments keep it, flagged below.
type Choice = {
  registryId: string; serviceLabel: string; connectionLabel: string; modelId: string;
  capabilities: string[]; contextWindow: number | null; maxOutputTokens: number | null;
};

function choicesOf(services: Service[]): Choice[] {
  return services.flatMap(service => service.connections.flatMap(connection => connection.models
    .filter(model => model.available)
    .map(model => ({
      registryId: model.id, serviceLabel: service.label, connectionLabel: `${service.label}/${connection.label}`,
      modelId: model.modelId,
      capabilities: model.capabilities, contextWindow: model.contextWindow, maxOutputTokens: model.maxOutputTokens,
    }))));
}

function formatApprovalDate(iso: string): string {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso : parsed.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function formatCapabilities(capabilities: string[]): string {
  return capabilities.length ? capabilities.join(', ') : 'non communiquées';
}

function formatLimits(snapshot: Pick<AssignmentPreviewSnapshot, 'contextWindow' | 'maxOutputTokens'>): string {
  const parts: string[] = [];
  if (snapshot.contextWindow !== null) parts.push(`contexte ${snapshot.contextWindow.toLocaleString('fr-FR')} tokens`);
  if (snapshot.maxOutputTokens !== null) parts.push(`sortie max ${snapshot.maxOutputTokens.toLocaleString('fr-FR')} tokens`);
  return parts.length ? parts.join(' · ') : 'non communiquées';
}

export function AssignmentsEditor({ slug, csrf, services, assignments, settings }: { slug: string; csrf: string; services: Service[]; assignments?: AiAssignment[]; settings?: StoredChatSettings }) {
  const router = useRouter();
  const [notice, setNotice] = useState<string>();
  const [refreshing, startTransition] = useTransition();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [lastRead, setLastRead] = useState({ slug, assignments, settings });
  if (assignments && (lastRead.slug !== slug || lastRead.assignments !== assignments)) setLastRead({ slug, assignments, settings });
  const available = assignments ?? (lastRead.slug === slug ? lastRead.assignments : undefined);
  const currentSettings = settings ?? (lastRead.slug === slug ? lastRead.settings : undefined);
  function refresh() {
    if (refreshing) return;
    startTransition(() => { router.refresh(); setRefreshVersion(version => version + 1); });
  }
  return <>
    {available ? <>
      {!assignments && <div className="provider-read-failure"><Notice error>Impossible d’actualiser les affectations. Les dernières données disponibles sont affichées.</Notice></div>}
      <AssignmentForm key={`${refreshVersion}`} slug={slug} csrf={csrf} services={services} assignments={available}
        readFailed={!assignments} refreshing={refreshing} refresh={refresh} onSuccess={() => { setNotice('Affectation poussée vers l’espace.'); refresh(); }} />
      {available.some(assignment => assignment.usage === 'chat') && currentSettings && <ChatSettingsForm key={`chat-${refreshVersion}`} slug={slug} csrf={csrf} services={services} assignments={available.filter(assignment => assignment.usage === 'chat')} settings={currentSettings}
        readFailed={!assignments} refreshing={refreshing} refresh={refresh} onSuccess={() => { setNotice('Réglages du chat poussés vers l’espace.'); refresh(); }} />}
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
  const [description, setDescription] = useState('');
  const [inputTariff, setInputTariff] = useState('');
  const [outputTariff, setOutputTariff] = useState('');
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const [fieldError, setFieldError] = useState<{ field?: string; error: string }>();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [approved, setApproved] = useState(false);
  const disabled = pending || uncertain || refreshing || readFailed;
  const action = `/api/workspaces/${encodeURIComponent(slug)}/assignments`;
  const selected = choices.find(choice => choice.registryId === model);
  // A singleton usage keeps one active assignment: pushing replaces the active slot, so its name is free.
  const replaced = singletonUsages.includes(usage) ? assignments.find(assignment => assignment.usage === usage) : undefined;
  const remaining = assignments.filter(assignment => assignment !== replaced);
  const duplicate = name.trim() !== '' && remaining.some(assignment => assignment.name.trim().toLocaleLowerCase('fr') === name.trim().toLocaleLowerCase('fr'));
  const validTariff = (raw: string) => /^\d+$/.test(raw.trim()) && Number(raw.trim()) <= 2_147_483_647;
  const canPush = Boolean(selected) && name.trim() !== '' && !duplicate && validTariff(inputTariff) && validTariff(outputTariff);
  const replacementPreview = replaced && selected && canPush
    ? buildAssignmentPreview(replaced, { ...selected, modelRegistryId: selected.registryId }, {
      usage, name: name.trim(), description: '',
      inputCreditsPerMillion: Number(inputTariff.trim()), outputCreditsPerMillion: Number(outputTariff.trim()),
    })
    : undefined;

  async function push(withApproval: boolean) {
    if (disabled || !canPush) return;
    const body = new URLSearchParams({
      csrf, model, usage, name: name.trim(),
      ...(usage === 'chat' ? { description: description.trim() } : {}),
      inputCreditsPerMillion: inputTariff.trim(), outputCreditsPerMillion: outputTariff.trim(),
      ...(withApproval ? { approve: 'yes', ...(replaced?.revision ? { expectedRevision: replaced.revision } : {}) } : {}),
    });
    setPending(true);
    setMessage('');
    setFieldError(undefined);
    try {
      const response = await fetch(action, { method: 'POST', body });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
      if (response.status === 400 || response.status === 409) {
        const refusal = await response.json() as { error: string; field?: string };
        setFieldError(refusal);
        setMessage(refusal.error);
        setPreviewOpen(false);
        return;
      }
      if (!response.ok) { setMessage(await response.text() || 'Affectation refusée. Actualisez avant de réessayer.'); setUncertain(true); setPreviewOpen(false); return; }
      setUncertain(true);
      setPreviewOpen(false);
      onSuccess();
    } catch { setMessage('Affectation non confirmée. Actualisez avant de réessayer.'); setUncertain(true); setPreviewOpen(false); }
    finally { setPending(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !canPush) return;
    if (replaced) {
      setApproved(false);
      setPreviewOpen(true);
      return;
    }
    void push(false);
  }
  return <form className="gaia-form provider-assignments-form" aria-labelledby="assignments-heading" onSubmit={save}>
    <h3 id="assignments-heading">Affecter un modèle préenregistré à un usage</h3>
    <p>Choisissez explicitement le modèle préenregistré exact : service, libellé de connexion d’inférence et identifiant du modèle.
      Le service et la clé seuls ne constituent jamais un choix valide. Le nom affiché et les deux tarifs en crédits IA par million de tokens
      (entrée et sortie) sont propres à cette affectation ; ils ne sont jamais déduits du prix publié par le fournisseur.
      Un même modèle préenregistré peut servir plusieurs affectations, sous des noms distincts. « Good » et « Fast » sont des noms libres,
      jamais des rôles de routage automatique. La condensation du contexte et la mémoire persistante ont au plus une affectation active chacune et ne figurent pas dans le sélecteur du chat.</p>
    {assignments.length > 0 && <ul className="assignments-current">
      {assignments.map(assignment => <li key={assignment.id} className={assignment.available ? undefined : 'assignments-missing'}>
        <strong>{assignment.name}</strong>
        <span>{usageLabels[assignment.usage]}</span>
        <span>{assignment.serviceLabel ? `${assignment.serviceLabel} · ` : ''}{assignment.connectionLabel} · {assignment.modelId}</span>
        {!assignment.available && <span className="assignments-flag"><Pictogram name="alerte" className="notice-icon" />Modèle disparu du service : cette affectation est conservée, aucune nouvelle affectation ne peut le nommer.</span>}
        <span>{assignment.inputCreditsPerMillion} / {assignment.outputCreditsPerMillion} crédits IA par million de tokens (entrée / sortie)</span>
        {assignment.approvedBy && <span className="assignments-approval">Approuvée par {assignment.approvedBy}{assignment.approvedAt ? ` le ${formatApprovalDate(assignment.approvedAt)}` : ''}</span>}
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
      {usage === 'chat' && <TextField className="gaia-text-field" value={description} onChange={value => { setDescription(value); setFieldError(undefined); }} isDisabled={disabled} isInvalid={fieldError?.field === 'description'}>
        <Label className="gaia-label">Description</Label><TextArea className="gaia-input" maxLength={300} />
        <FieldFeedback reserveLine error={fieldError?.field === 'description' ? fieldError.error : undefined} />
      </TextField>}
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
      <ActionButton variant="primary" type="submit" isPending={pending} isDisabled={uncertain || !canPush || refreshing || readFailed} pendingLabel="Affectation…">
        {replaced ? 'Prévisualiser le remplacement' : 'Affecter et pousser vers l’espace'}
      </ActionButton>
      <RefreshButton aria-label={readFailed ? 'Réessayer' : 'Actualiser les affectations'} isPending={refreshing} isDisabled={pending} onPress={refresh} />
    </div>
    {message && !fieldError && <Notice error>{message}</Notice>}
    {previewOpen && replacementPreview && replaced && <GaiaModal title="Prévisualiser et approuver le remplacement" subject={replaced.name}
      description="Vérifiez le changement ci-dessous avant de l’approuver. Seuls les prochains appels de cet usage seront affectés ; l’historique et les débits passés restent inchangés."
      onClose={() => setPreviewOpen(false)} isPending={pending}
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => setPreviewOpen(false) },
        { id: 'approve', label: 'Approuver et pousser', variant: 'primary', isPending: pending, pendingLabel: 'Approbation…', isDisabled: !approved, onPress: () => void push(true) },
      ]}>
      <AssignmentPreviewContent preview={replacementPreview} approved={approved} onApprovedChange={setApproved} disabled={pending || disabled} />
    </GaiaModal>}
  </form>;
}

// The conversational settings of the chat assignments (ticket #213): the description of each assignment, the
// default chat model and the order of the conversational reserves. Names are free labels; the default and
// the reserves are chosen by assignment, never deduced from a name.
function ChatSettingsForm({ slug, csrf, services, assignments, settings, readFailed, refreshing, refresh, onSuccess }: {
  slug: string; csrf: string; services: Service[]; assignments: AiAssignment[]; settings: StoredChatSettings; readFailed: boolean; refreshing: boolean; refresh: () => void; onSuccess: () => void;
}) {
  const [descriptions, setDescriptions] = useState<Record<string, string>>(() => Object.fromEntries(assignments.map(assignment => [assignment.id, settings.descriptions[assignment.id] ?? ''])));
  const [defaultId, setDefaultId] = useState(settings.defaultRouteId && assignments.some(assignment => assignment.id === settings.defaultRouteId) ? settings.defaultRouteId : assignments[0]?.id ?? '');
  const [fallbackIds, setFallbackIds] = useState(settings.fallbackOrder.filter(id => assignments.some(assignment => assignment.id === id)));
  const [editing, setEditing] = useState<AiAssignment>();
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const [fieldError, setFieldError] = useState<{ field?: string; error: string }>();
  const disabled = pending || uncertain || refreshing || readFailed;
  const action = `/api/workspaces/${encodeURIComponent(slug)}/assignments`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const next: StoredChatSettings = {
      descriptions: Object.fromEntries(Object.entries(descriptions).filter(([, text]) => text.trim() !== '').map(([id, text]) => [id, text.trim()])),
      ...(defaultId ? { defaultRouteId: defaultId } : {}),
      fallbackOrder: fallbackIds,
    };
    setPending(true);
    setMessage('');
    setFieldError(undefined);
    try {
      const response = await fetch(`${action}/chat`, { method: 'POST', body: new URLSearchParams({ csrf, settings: JSON.stringify(next) }) });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
      if (response.status === 400) {
        const refusal = await response.json() as { error: string; field?: string };
        setFieldError(refusal);
        setMessage(refusal.error);
        return;
      }
      if (!response.ok) { setMessage(await response.text() || 'Réglages refusés. Actualisez avant de réessayer.'); setUncertain(true); return; }
      setUncertain(true);
      onSuccess();
    } catch { setMessage('Réglages du chat non confirmés. Actualisez avant de réessayer.'); setUncertain(true); }
    finally { setPending(false); }
  }

  return <form className="gaia-form provider-assignments-form" aria-labelledby="chat-settings-heading" onSubmit={save}>
    <h3 id="chat-settings-heading">Réglages du chat de l’espace</h3>
    <p>La description, le modèle par défaut et l’ordre des secours conversationnels sont propres à cet espace.
      Le sélecteur du chat n’affiche que les affectations de chat. Quand l’affectation principale échoue avec une erreur
      temporaire du fournisseur, la réponse vient de la prochaine affectation de l’ordre des secours — jamais après
      un refus de substitution de modèle.</p>
    <fieldset className="provider-assignments-entry" disabled={disabled}>
      <legend>Descriptions des affectations de chat</legend>
      {assignments.map(assignment => <div key={assignment.id} className="assignments-description-row">
        <TextField className="gaia-text-field" value={descriptions[assignment.id] ?? ''} onChange={value => { setDescriptions(current => ({ ...current, [assignment.id]: value })); setFieldError(undefined); }} isDisabled={disabled}>
          <Label className="gaia-label">Description de {assignment.name}</Label><TextArea className="gaia-input" maxLength={300} />
        </TextField>
        <ActionButton type="button" size="sm" className="provider-control-outline" isDisabled={disabled} onPress={() => { setEditing(assignment); setFieldError(undefined); }}>Modifier l’affectation {assignment.name}</ActionButton>
      </div>)}
      <FieldFeedback reserveLine error={fieldError?.field === 'descriptions' ? fieldError.error : undefined} />
    </fieldset>
    <RadioGroup value={defaultId || null} onChange={id => { setDefaultId(id); setFieldError(undefined); }} isDisabled={disabled}>
      <Label className="gaia-label">Modèle de chat par défaut</Label>
      {assignments.map(assignment => <Radio key={assignment.id} value={assignment.id}>{assignment.name}</Radio>)}
    </RadioGroup>
    <FieldFeedback reserveLine error={fieldError?.field === 'defaultRouteId' ? fieldError.error : undefined} />
    <fieldset className="provider-assignments-entry" disabled={disabled}>
      <legend>Secours conversationnel (ordre de priorité)</legend>
      <p>Chaque affectation cochée est un secours, dans l’ordre affiché. Le secours peut passer par une autre connexion
        ou un autre service. Sans secours admissible, le brouillon reste disponible.</p>
      {assignments.map(assignment => <Checkbox key={assignment.id} className="gaia-checkbox" isDisabled={disabled} isSelected={fallbackIds.includes(assignment.id)} onChange={checked => {
        setFallbackIds(ids => checked ? [...ids, assignment.id] : ids.filter(id => id !== assignment.id)); setFieldError(undefined);
      }}><span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span><span>{assignment.name}</span></Checkbox>)}
      <ol className="catalogue-fallback-order">{fallbackIds.map((id, index) => <li key={id}><span>{assignments.find(assignment => assignment.id === id)?.name ?? 'Affectation retirée'}</span><Button type="button" className="gaia-button gaia-icon-button provider-control-outline" isDisabled={disabled || index === 0} aria-label={`Remonter le secours ${index + 1}`} onPress={() => {
        setFallbackIds(ids => { const next = [...ids]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; }); setFieldError(undefined);
      }}><Pictogram name="haut" /></Button></li>)}</ol>
      <FieldFeedback reserveLine error={fieldError?.field === 'fallbackOrder' ? fieldError.error : undefined} />
    </fieldset>
    <div className="provider-form-actions">
      <ActionButton variant="primary" type="submit" isPending={pending} isDisabled={uncertain || refreshing || readFailed} pendingLabel="Enregistrement…">Enregistrer les réglages du chat</ActionButton>
      <RefreshButton aria-label={readFailed ? 'Réessayer' : 'Actualiser les affectations'} isPending={refreshing} isDisabled={pending} onPress={refresh} />
    </div>
    {message && !fieldError && <Notice error>{message}</Notice>}
    {editing && <AssignmentEditModal slug={slug} csrf={csrf} services={services} assignment={editing} assignments={assignments} initialDescription={descriptions[editing.id] ?? settings.descriptions[editing.id] ?? ''}
      disabled={disabled} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); onSuccess(); }} />}
  </form>;
}

// Editing one existing chat assignment in place: its exact pre-registered model, its local name, its
// description and its two tariffs. The route id is kept, so the default and the fallback order that name
// this assignment stay valid; the other assignments are untouched.
function AssignmentEditModal({ slug, csrf, services, assignment, assignments, initialDescription, disabled, onClose, onSaved }: {
  slug: string; csrf: string; services: Service[]; assignment: AiAssignment; assignments: AiAssignment[]; initialDescription: string; disabled: boolean; onClose: () => void; onSaved: () => void;
}) {
  const choices = choicesOf(services);
  const [model, setModel] = useState(assignment.modelRegistryId);
  const [name, setName] = useState(assignment.name);
  const [description, setDescription] = useState(initialDescription);
  const [inputTariff, setInputTariff] = useState(String(assignment.inputCreditsPerMillion));
  const [outputTariff, setOutputTariff] = useState(String(assignment.outputCreditsPerMillion));
  const [step, setStep] = useState<'edit' | 'preview'>('edit');
  const [approved, setApproved] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [fieldError, setFieldError] = useState<{ field?: string; error: string }>();
  const selected = choices.find(choice => choice.registryId === model);
  const duplicate = name.trim() !== '' && assignments.some(other => other.id !== assignment.id && other.name.trim().toLocaleLowerCase('fr') === name.trim().toLocaleLowerCase('fr'));
  const validTariff = (raw: string) => /^\d+$/.test(raw.trim()) && Number(raw.trim()) <= 2_147_483_647;
  const canSave = Boolean(selected) && name.trim() !== '' && !duplicate && validTariff(inputTariff) && validTariff(outputTariff);
  const preview = selected && canSave
    ? buildAssignmentPreview(assignment, { ...selected, modelRegistryId: selected.registryId }, {
      usage: 'chat', name: name.trim(), description: description.trim(),
      inputCreditsPerMillion: Number(inputTariff.trim()), outputCreditsPerMillion: Number(outputTariff.trim()),
    }, initialDescription)
    : undefined;

  async function save() {
    if (pending || !canSave || !approved) return;
    const body = new URLSearchParams({
      csrf, routeId: assignment.id, model, usage: 'chat', name: name.trim(), description: description.trim(),
      inputCreditsPerMillion: inputTariff.trim(), outputCreditsPerMillion: outputTariff.trim(),
      approve: 'yes', ...(assignment.revision ? { expectedRevision: assignment.revision } : {}),
    });
    setPending(true);
    setMessage('');
    setFieldError(undefined);
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/assignments`, { method: 'POST', body });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
      if (response.status === 400 || response.status === 409) {
        const refusal = await response.json() as { error: string; field?: string };
        setFieldError(refusal);
        setMessage(refusal.error);
        setStep('edit');
        return;
      }
      if (!response.ok) { setMessage(await response.text() || 'Modification refusée. Actualisez avant de réessayer.'); return; }
      onSaved();
    } catch { setMessage('Modification non confirmée. Actualisez avant de réessayer.'); }
    finally { setPending(false); }
  }

  if (step === 'preview' && preview) {
    return <GaiaModal title="Prévisualiser et approuver le changement" subject={assignment.name}
      description="Vérifiez le changement ci-dessous avant de l’approuver. Seuls les prochains appels de cet usage seront affectés ; les réponses passées et les autres affectations restent inchangées."
      onClose={onClose} isPending={pending}
      actions={[
        { id: 'back', label: 'Retour', variant: 'secondary', autoFocus: true, onPress: () => setStep('edit') },
        { id: 'approve', label: 'Approuver et pousser', variant: 'primary', isPending: pending, pendingLabel: 'Approbation…', isDisabled: !approved, onPress: () => void save() },
      ]}>
      <AssignmentPreviewContent preview={preview} approved={approved} onApprovedChange={setApproved} disabled={pending || disabled} />
      {message && !fieldError && <Notice error>{message}</Notice>}
    </GaiaModal>;
  }

  return <GaiaModal title="Modifier l’affectation de chat" subject={assignment.name}
    description="Le nom affiché, la description et les tarifs sont propres à cette affectation ; les autres affectations de l’espace ne changent pas."
    onClose={onClose} isPending={pending}
    actions={[
      { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: onClose },
      { id: 'preview', label: 'Prévisualiser le changement', variant: 'primary', isDisabled: !canSave || !preview?.hasChanges, onPress: () => { setApproved(false); setMessage(''); setStep('preview'); } },
    ]}>
    <div className="assignments-edit-fields">
      <Select value={model || null} onChange={id => { setModel(String(id)); setFieldError(undefined); }} isDisabled={pending || disabled || !choices.length} placeholder="Choisir un modèle préenregistré">
        <Label className="gaia-label">Modèle préenregistré (service / connexion / modèle)</Label>
        <Button className="gaia-button provider-control provider-control-outline assignments-model-trigger"><SelectValue>{selected ? `${selected.connectionLabel} / ${selected.modelId}` : 'Choisir un modèle préenregistré'}</SelectValue><Pictogram name="chevron" /></Button>
        <Popover className="provider-assignments-popover"><ListBox items={choices}>{item => <ListBoxItem id={item.registryId} textValue={`${item.connectionLabel} ${item.modelId}`}>
          {item.connectionLabel} / {item.modelId}
        </ListBoxItem>}</ListBox></Popover>
      </Select>
      <FieldFeedback reserveLine error={fieldError?.field === 'model' ? fieldError.error : undefined} />
      <TextField className="gaia-text-field" value={name} onChange={value => { setName(value); setFieldError(undefined); }} isRequired isDisabled={pending || disabled} isInvalid={duplicate || fieldError?.field === 'name'}>
        <Label className="gaia-label">Nom de modèle affiché</Label><Input className="gaia-input" maxLength={120} />
        <FieldFeedback reserveLine error={duplicate ? 'Ce nom est déjà utilisé par une autre affectation de chat.' : fieldError?.field === 'name' ? fieldError.error : undefined} />
      </TextField>
      <TextField className="gaia-text-field" value={description} onChange={value => { setDescription(value); setFieldError(undefined); }} isDisabled={pending || disabled} isInvalid={fieldError?.field === 'description'}>
        <Label className="gaia-label">Description</Label><TextArea className="gaia-input" maxLength={300} />
        <FieldFeedback reserveLine error={fieldError?.field === 'description' ? fieldError.error : undefined} />
      </TextField>
      <TextField className="gaia-text-field" value={inputTariff} onChange={value => { setInputTariff(value); setFieldError(undefined); }} isRequired isDisabled={pending || disabled} isInvalid={fieldError?.field === 'inputCreditsPerMillion'}>
        <Label className="gaia-label">Tarif d’entrée (crédits IA par million de tokens)</Label><Input className="gaia-input" inputMode="numeric" />
        <FieldFeedback reserveLine error={fieldError?.field === 'inputCreditsPerMillion' ? fieldError.error : undefined} />
      </TextField>
      <TextField className="gaia-text-field" value={outputTariff} onChange={value => { setOutputTariff(value); setFieldError(undefined); }} isRequired isDisabled={pending || disabled} isInvalid={fieldError?.field === 'outputCreditsPerMillion'}>
        <Label className="gaia-label">Tarif de sortie (crédits IA par million de tokens)</Label><Input className="gaia-input" inputMode="numeric" />
        <FieldFeedback reserveLine error={fieldError?.field === 'outputCreditsPerMillion' ? fieldError.error : undefined} />
      </TextField>
      {message && !fieldError && <Notice error>{message}</Notice>}
    </div>
  </GaiaModal>;
}

function AssignmentPreviewContent({ preview, approved, onApprovedChange, disabled }: {
  preview: AssignmentPreview; approved: boolean; onApprovedChange: (approved: boolean) => void; disabled: boolean;
}) {
  const { previous, next } = preview;
  const rows: { label: string; before: string; after: string; changed: boolean }[] = [
    { label: 'Connexion et modèle', before: `${previous.connectionLabel} / ${previous.modelId}`, after: `${next.connectionLabel} / ${next.modelId}`, changed: previous.connectionLabel !== next.connectionLabel || previous.modelId !== next.modelId },
    { label: 'Capacités publiées', before: formatCapabilities(previous.capabilities), after: formatCapabilities(next.capabilities), changed: preview.changes.includes('capabilities') },
    { label: 'Limites publiées', before: formatLimits(previous), after: formatLimits(next), changed: preview.changes.includes('limits') },
    { label: 'Nom affiché', before: previous.name, after: next.name, changed: preview.changes.includes('name') },
    ...(next.usage === 'chat' ? [{ label: 'Description', before: previous.description || '—', after: next.description || '—', changed: preview.changes.includes('description') }] : []),
    { label: 'Tarif d’entrée', before: `${previous.inputCreditsPerMillion} crédits IA / M`, after: `${next.inputCreditsPerMillion} crédits IA / M`, changed: preview.changes.includes('inputCreditsPerMillion') },
    { label: 'Tarif de sortie', before: `${previous.outputCreditsPerMillion} crédits IA / M`, after: `${next.outputCreditsPerMillion} crédits IA / M`, changed: preview.changes.includes('outputCreditsPerMillion') },
  ];
  return <div className="assignments-preview">
    <dl className="assignments-diff">
      {rows.map(row => <div key={row.label} className={row.changed ? 'assignments-diff-changed' : undefined}>
        <dt>{row.label}</dt>
        <dd>{row.changed ? `${row.before} → ${row.after}` : row.after}</dd>
      </div>)}
    </dl>
    <Checkbox className="gaia-checkbox" isDisabled={disabled} isSelected={approved} onChange={onApprovedChange}>
      <span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span>
      <span>J’approuve explicitement ce changement d’affectation pour les prochains appels.</span>
    </Checkbox>
  </div>;
}
