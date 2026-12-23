'use client';

import { ActionButton, ActionLink, ActionToast, Button, Checkbox, FieldFeedback, GaiaBadge, GaiaCode, GaiaEmptyState, GaiaFieldGroup, GaiaInfoButton, GaiaModal, GaiaModalPresence, GaiaSelect, Input, Label, Notice, Pictogram, Radio, RadioGroup, RefreshButton, TextArea, TextField, restoreTriggerFocus, type GaiaFieldGroupHandle } from '@gaia/ui';
import { dateInSentence, writtenNumber } from '@gaia/provisioning/format';
import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import type { AiRegisteredModel } from '../../../../src/ai-services';
import type { AiAssignment, StoredChatSettings } from '../../../../src/ai-assignments';
import { buildAssignmentPreview, type AssignmentPreview, type AssignmentPreviewSnapshot } from '../../../../src/assignment-preview';
import { singletonUsages, usageLabels, type AiUsage } from '../../../../src/ai-usages';
import { buildRouteRows, partitionAssignmentError, partitionChatSettingsError } from '../../../../src/routes-ia';
import { sessionExpiredPath } from '../../../../src/sign-in-path';

type Connection = { id: string; serviceId: string; label: string; models: AiRegisteredModel[] };
type Service = { id: string; label: string; endpoint: string; connections: Connection[] };

type Choice = {
  id: string;
  registryId: string;
  serviceLabel: string;
  connectionLabel: string;
  modelId: string;
  priceLabel: string;
  capabilities: string[];
  contextWindow: number | null;
  maxOutputTokens: number | null;
};

function choicesOf(services: Service[]): Choice[] {
  return services.flatMap(service => service.connections.flatMap(connection => connection.models
    .filter(model => model.available)
    .map(model => ({
      id: model.id,
      registryId: model.id,
      serviceLabel: service.label,
      connectionLabel: `${service.label}/${connection.label}`,
      modelId: model.modelId,
      priceLabel: model.priceLabel,
      capabilities: model.capabilities,
      contextWindow: model.contextWindow,
      maxOutputTokens: model.maxOutputTokens,
    }))));
}

function formatCapabilities(capabilities: string[]): string {
  return capabilities.length ? capabilities.join(', ') : 'non communiquées';
}

function formatLimits(snapshot: Pick<AssignmentPreviewSnapshot, 'contextWindow' | 'maxOutputTokens'>): string {
  const parts: string[] = [];
  if (snapshot.contextWindow !== null) parts.push(`contexte ${writtenNumber(snapshot.contextWindow)} tokens`);
  if (snapshot.maxOutputTokens !== null) parts.push(`sortie max ${writtenNumber(snapshot.maxOutputTokens)} tokens`);
  return parts.length ? parts.join(' · ') : 'non communiquées';
}

function validTariff(raw: string): boolean {
  return /^\d+$/.test(raw.trim()) && Number(raw.trim()) <= 2_147_483_647;
}

function isDuplicateName(name: string, assignments: AiAssignment[]): boolean {
  const normalized = name.trim().toLocaleLowerCase('fr');
  return normalized !== '' && assignments.some(assignment => assignment.name.trim().toLocaleLowerCase('fr') === normalized);
}

// Whether a text of an assignment dialog differs from that of its opening, spaces around it aside. The texts of the
// opening are kept even if the page refreshes its data under the dialog.
function useTextsChanged(texts: string[]): boolean {
  const [openingTexts] = useState(texts);
  return texts.some((text, index) => text.trim() !== openingTexts[index].trim());
}

function ScopeNotice({ workspaceName }: { workspaceName: string }) {
  return (
    <Notice note>
      Portée&nbsp;: <strong>{workspaceName} uniquement</strong> — ce réglage n’affecte aucun autre espace d’entreprise.
    </Notice>
  );
}

function AssignmentFields({
  choices,
  model,
  onModelChange,
  selected,
  name,
  onNameChange,
  duplicate,
  duplicateMessage,
  showDescription,
  description,
  onDescriptionChange,
  inputTariff,
  onInputTariffChange,
  outputTariff,
  onOutputTariffChange,
  fieldError,
  disabled,
}: {
  choices: Choice[];
  model: string;
  onModelChange: (model: string) => void;
  selected: Choice | undefined;
  name: string;
  onNameChange: (name: string) => void;
  duplicate: boolean;
  duplicateMessage: string;
  showDescription: boolean;
  description: string;
  onDescriptionChange: (description: string) => void;
  inputTariff: string;
  onInputTariffChange: (value: string) => void;
  outputTariff: string;
  onOutputTariffChange: (value: string) => void;
  fieldError?: { field?: string; error: string };
  disabled: boolean;
}) {
  return <>
    <GaiaSelect
      name="model"
      label="Modèle préenregistré (service / connexion / modèle)"
      items={choices}
      selectedKey={model || null}
      onSelectionChange={onModelChange}
      placeholder="Choisir un modèle préenregistré"
      isDisabled={disabled || !choices.length}
      reserveLine
      error={fieldError?.field === 'model' ? fieldError.error : undefined}
      getTextValue={item => `${item.connectionLabel} / ${item.modelId}`}
      renderValue={item => item ? `${item.connectionLabel} / ${item.modelId}` : 'Choisir un modèle préenregistré'}
      renderItem={item => (
        <div className="assignments-model-option">
          <span>{item.connectionLabel} / {item.modelId}</span>
          <span className="assignments-model-price">Prix publié&nbsp;: {item.priceLabel}</span>
        </div>
      )}
    />
    {selected && (
      <p className="provider-muted">
        Prix publié&nbsp;: {selected.priceLabel} · Capacités&nbsp;: {formatCapabilities(selected.capabilities)}
      </p>
    )}
    <TextField className="gaia-text-field" value={name} onChange={onNameChange} isRequired isDisabled={disabled} isInvalid={duplicate || fieldError?.field === 'name'}>
      <Label className="gaia-label">Nom de modèle affiché</Label><Input className="gaia-input" maxLength={120} autoComplete="off" />
      <FieldFeedback reserveLine error={duplicate ? duplicateMessage : fieldError?.field === 'name' ? fieldError.error : undefined} />
    </TextField>
    {showDescription && <TextField className="gaia-text-field" value={description} onChange={onDescriptionChange} isDisabled={disabled} isInvalid={fieldError?.field === 'description'}>
      <Label className="gaia-label">Description</Label><TextArea className="gaia-input" maxLength={300} />
      <FieldFeedback reserveLine error={fieldError?.field === 'description' ? fieldError.error : undefined} />
    </TextField>}
    <TextField className="gaia-text-field" value={inputTariff} onChange={onInputTariffChange} isRequired isDisabled={disabled} isInvalid={fieldError?.field === 'inputCreditsPerMillion'}>
      <Label className="gaia-label">Tarif d’entrée (crédits IA par million de tokens)</Label><Input className="gaia-input" inputMode="numeric" autoComplete="off" />
      <FieldFeedback reserveLine error={fieldError?.field === 'inputCreditsPerMillion' ? fieldError.error : undefined} />
    </TextField>
    <TextField className="gaia-text-field" value={outputTariff} onChange={onOutputTariffChange} isRequired isDisabled={disabled} isInvalid={fieldError?.field === 'outputCreditsPerMillion'}>
      <Label className="gaia-label">Tarif de sortie (crédits IA par million de tokens)</Label><Input className="gaia-input" inputMode="numeric" autoComplete="off" />
      <FieldFeedback reserveLine error={fieldError?.field === 'outputCreditsPerMillion' ? fieldError.error : undefined} />
    </TextField>
  </>;
}

export function AssignmentsEditor({ slug, workspaceName, csrf, services, assignments, settings }: {
  slug: string;
  workspaceName: string;
  csrf: string;
  services: Service[];
  assignments?: AiAssignment[];
  settings?: StoredChatSettings;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<string>();
  const [editing, setEditing] = useState<AiAssignment>();
  const [assignOpen, setAssignOpen] = useState(false);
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
  const rows = available ? buildRouteRows(available, services) : [];
  const readFailed = !assignments;
  const routesDisabled = refreshing || readFailed;
  // « Réessayer » of the chat settings reads the page again (#354); the form starts afresh, and the focus goes to
  // what stands in its place: « Enregistrer les réglages du chat », or « Réessayer » again after a read that failed.
  const [chatRetried, setChatRetried] = useState(false);
  useEffect(() => {
    if (chatRetried && !refreshing) setChatRetried(false);
  }, [chatRetried, refreshing]);
  // The dialog of a new assignment gives the focus back to « Affecter un modèle », which the refresh that follows a
  // success disables for a moment: the focus goes back once the dialog has left and the button is enabled again.
  const assignButton = useRef<HTMLButtonElement>(null);
  const [focusBack, setFocusBack] = useState(false);
  useEffect(() => {
    if (!focusBack || routesDisabled) return;
    setFocusBack(false);
    restoreTriggerFocus(assignButton.current);
  }, [focusBack, routesDisabled]);

  return <>
    {available ? <>
      {!assignments && <div className="provider-read-failure"><Notice error>Impossible d’actualiser les affectations. Les dernières données disponibles sont affichées.</Notice></div>}
      <section className="assignments-routes" aria-labelledby="routes-list-heading">
        <div className="provider-section-head">
          <div className="gaia-heading-info">
            <h3 id="routes-list-heading">Routes configurées pour {workspaceName}</h3>
            <GaiaInfoButton label="Informations sur l’affectation de modèle">
              <p>Choisissez explicitement le modèle préenregistré exact&nbsp;: service, libellé de connexion d’inférence et identifiant du modèle.
                Le service et la clé seuls ne constituent jamais un choix valide. Le nom affiché et les deux tarifs en crédits IA par million de tokens
                (entrée et sortie) sont propres à cette affectation&nbsp;; ils ne sont jamais déduits du prix publié par le fournisseur.
                Les clés restent gérées uniquement dans le registre partagé «&nbsp;Service IA&nbsp;».</p>
            </GaiaInfoButton>
          </div>
          <div className="provider-form-actions">
            <ActionButton ref={assignButton} variant="primary" isDisabled={routesDisabled} onPress={() => setAssignOpen(true)}>
              Affecter un modèle
            </ActionButton>
            <RefreshButton aria-label={readFailed ? 'Réessayer' : 'Actualiser les affectations'} isPending={refreshing} onPress={refresh} />
          </div>
        </div>
        <ul className="assignments-current">
          {rows.map(row => row.kind === 'assigned' ? (
            <li key={row.id} className={row.available ? 'assignments-route-row' : 'assignments-route-row assignments-missing'}>
              <div className="assignments-route-head">
                <div className="assignments-route-title">
                  <strong id={`route-name-${row.id}`}>{row.name}</strong>
                  <GaiaBadge>{row.usageLabel}</GaiaBadge>
                </div>
                <ActionButton
                  type="button"
                  variant="ghost"
                  className="gaia-table-action"
                  isDisabled={routesDisabled}
                  aria-describedby={`route-name-${row.id}`}
                  onPress={() => setEditing(row.assignment)}
                >
                  Modifier
                </ActionButton>
              </div>
              <div className="assignments-route-meta">
                <span>Service IA&nbsp;: {row.serviceLabel || 'Inconnu'}</span>
                <span>
                  Connexion&nbsp;:{' '}
                  {row.connectionHref ? (
                    <a className="assignments-connection-link" href={row.connectionHref}>
                      {row.connectionName || 'Inconnue'}
                    </a>
                  ) : (row.connectionName || 'Inconnue')}
                </span>
                <span>Modèle&nbsp;: <GaiaCode>{row.modelId}</GaiaCode></span>
              </div>
              {!row.available && <span className="assignments-flag"><Pictogram name="alerte" className="gaia-text-pictogram" />Modèle disparu du service&nbsp;: cette affectation est conservée, aucune nouvelle affectation ne peut le nommer.</span>}
              <span className="assignments-route-tariffs">{writtenNumber(row.inputCreditsPerMillion)} / {writtenNumber(row.outputCreditsPerMillion)} crédits IA par million de tokens (entrée / sortie)</span>
              {row.approvedBy && <span className="assignments-approval">Approuvée par {row.approvedBy}{row.approvedAt ? ` le ${dateInSentence(row.approvedAt)}` : ''}</span>}
            </li>
          ) : (
            <li key={`unassigned-${row.usage}`} className="assignments-route-row assignments-route-unassigned">
              <div className="assignments-route-head">
                <div className="assignments-route-title">
                  <strong>{row.usageLabel}</strong>
                  <GaiaBadge>{row.statusLabel}</GaiaBadge>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* The dialog of a new assignment starts afresh when the data is refreshed while it is open; closed, it keeps
          its last opening while it leaves, so that the refresh that follows a success does not cut its exit. */}
      <GaiaModalPresence value={assignOpen ? refreshVersion : null} onExited={() => setFocusBack(true)}>{() => (
        <AssignmentCreateModal
          slug={slug}
          workspaceName={workspaceName}
          csrf={csrf}
          services={services}
          assignments={available}
          disabled={routesDisabled}
          onClose={() => setAssignOpen(false)}
          onSuccess={() => { setAssignOpen(false); setNotice('Affectation poussée vers l’espace.'); refresh(); }}
        />
      )}</GaiaModalPresence>

      {available.some(assignment => assignment.usage === 'chat') && currentSettings && (
        <ChatSettingsForm
          key={`chat-${refreshVersion}`}
          slug={slug}
          workspaceName={workspaceName}
          csrf={csrf}
          assignments={available.filter(assignment => assignment.usage === 'chat')}
          settings={currentSettings}
          readFailed={readFailed}
          refreshing={refreshing}
          retry={() => { setChatRetried(true); refresh(); }}
          retried={chatRetried}
          onSuccess={() => { setNotice('Réglages du chat poussés vers l’espace.'); refresh(); }}
        />
      )}

      <GaiaModalPresence value={editing}>{(editing) => (
        <AssignmentEditModal
          slug={slug}
          workspaceName={workspaceName}
          csrf={csrf}
          services={services}
          assignment={editing}
          assignments={available}
          initialDescription={editing.usage === 'chat' ? (currentSettings?.descriptions[editing.id] ?? '') : ''}
          disabled={routesDisabled}
          onClose={() => setEditing(undefined)}
          onSaved={() => { setEditing(undefined); setNotice('Affectation poussée vers l’espace.'); refresh(); }}
        />
      )}</GaiaModalPresence>
    </> : <div className="provider-read-failure"><Notice error>Affectations indisponibles.</Notice><ActionButton isPending={refreshing} onPress={refresh}>Réessayer</ActionButton></div>}
    <ActionToast title={notice} onDismiss={() => setNotice(undefined)} />
  </>;
}

function AssignmentCreateModal({ slug, workspaceName, csrf, services, assignments, disabled: parentDisabled, onClose, onSuccess }: {
  slug: string; workspaceName: string; csrf: string; services: Service[]; assignments: AiAssignment[]; disabled: boolean; onClose: () => void; onSuccess: () => void;
}) {
  const formId = useId();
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
  const [step, setStep] = useState<'form' | 'preview'>('form');
  const [approved, setApproved] = useState(false);
  const disabled = pending || uncertain || parentDisabled;
  const action = `/api/workspaces/${encodeURIComponent(slug)}/assignments`;
  const selected = choices.find(choice => choice.registryId === model);
  const replaced = singletonUsages.includes(usage) ? assignments.find(assignment => assignment.usage === usage) : undefined;
  const remaining = assignments.filter(assignment => assignment !== replaced);
  const duplicate = isDuplicateName(name, remaining);
  // The preview keeps the texts of the form, still to be saved.
  const hasUnsavedText = useTextsChanged([name, description, inputTariff, outputTariff]);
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
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (response.status === 400 || response.status === 409) {
        const refusal = await response.json() as { error: string; field?: string };
        const partitioned = partitionAssignmentError(refusal, { showDescription: usage === 'chat' });
        setFieldError(partitioned.fieldError);
        setMessage(partitioned.bannerError ?? '');
        setStep('form');
        return;
      }
      if (!response.ok) { setMessage(await response.text() || 'Affectation refusée. Actualisez avant de réessayer.'); setUncertain(true); setStep('form'); return; }
      setUncertain(true);
      onSuccess();
    } catch { setMessage('Affectation non confirmée. Actualisez avant de réessayer.'); setUncertain(true); setStep('form'); }
    finally { setPending(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !canPush) return;
    if (replaced) {
      setApproved(false);
      setStep('preview');
      return;
    }
    void push(false);
  }

  if (choices.length === 0) {
    return (
      <GaiaModal
        title="Affecter un modèle préenregistré à un usage"
        subject={workspaceName}
        onClose={onClose}
        actions={[
          { id: 'close', label: 'Fermer', variant: 'secondary', autoFocus: true, onPress: onClose },
        ]}
      >
        <GaiaEmptyState
          title="Aucun modèle préenregistré disponible dans le registre commun."
          description="Déclarez un service, une connexion et préenregistrez un modèle dans «&nbsp;Service IA&nbsp;»&nbsp;; un modèle disparu du service n’est jamais proposé."
          action={<ActionLink href="/service-ia" variant="primary">Configurer un service IA</ActionLink>}
        />
      </GaiaModal>
    );
  }

  if (step === 'preview' && replacementPreview && replaced) {
    return (
      <GaiaModal
        title="Prévisualiser et approuver le remplacement"
        subject={replaced.name}
        description="Vérifiez le changement ci-dessous avant de l’approuver. Seuls les prochains appels de cet usage seront affectés&nbsp;; l’historique et les débits passés restent inchangés."
        onClose={onClose}
        isPending={pending}
        hasUnsavedText={hasUnsavedText}
        actions={[
          { id: 'back', label: 'Retour', variant: 'secondary', autoFocus: true, onPress: () => setStep('form') },
          { id: 'approve', label: 'Approuver et pousser', variant: 'primary', isPending: pending, pendingLabel: 'Approbation…', isDisabled: !approved, onPress: () => void push(true) },
        ]}
      >
        <AssignmentPreviewContent workspaceName={workspaceName} preview={replacementPreview} approved={approved} onApprovedChange={setApproved} disabled={pending || disabled} />
        {message && <Notice error>{message}</Notice>}
      </GaiaModal>
    );
  }

  return (
    <GaiaModal
      title="Affecter un modèle préenregistré à un usage"
      subject={workspaceName}
      onClose={onClose}
      isPending={pending}
      hasUnsavedText={hasUnsavedText}
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', onPress: onClose },
        {
          id: 'submit',
          label: replaced ? 'Prévisualiser le remplacement' : 'Affecter et pousser vers l’espace',
          variant: 'primary',
          form: formId,
          isPending: pending,
          isDisabled: uncertain || !canPush || parentDisabled,
          pendingLabel: 'Affectation…',
        },
      ]}
    >
      <form id={formId} className="gaia-form" aria-label="Affecter un modèle préenregistré à un usage" onSubmit={save}>
        <fieldset disabled={disabled}>
          <RadioGroup value={usage} onChange={value => { setUsage(value as AiUsage); setFieldError(undefined); }} isDisabled={disabled}>
            <Label className="gaia-label">Usage</Label>
            <Radio value="chat">Chat</Radio>
            <Radio value="condensation">Condensation du contexte</Radio>
            <Radio value="memory">Mémoire persistante</Radio>
          </RadioGroup>
          {replaced && <Notice info>Une seule affectation active pour cet usage&nbsp;: la nouvelle affectation remplacera «&nbsp;{replaced.name}&nbsp;».</Notice>}
          <AssignmentFields
            choices={choices}
            model={model}
            onModelChange={value => { setModel(value); setFieldError(undefined); }}
            selected={selected}
            name={name}
            onNameChange={value => { setName(value); setFieldError(undefined); }}
            duplicate={duplicate}
            duplicateMessage="Ce nom est déjà utilisé par une autre affectation."
            showDescription={usage === 'chat'}
            description={description}
            onDescriptionChange={value => { setDescription(value); setFieldError(undefined); }}
            inputTariff={inputTariff}
            onInputTariffChange={value => { setInputTariff(value); setFieldError(undefined); }}
            outputTariff={outputTariff}
            onOutputTariffChange={value => { setOutputTariff(value); setFieldError(undefined); }}
            fieldError={fieldError}
            disabled={disabled}
          />
          <ScopeNotice workspaceName={workspaceName} />
          {message && <Notice error>{message}</Notice>}
        </fieldset>
      </form>
    </GaiaModal>
  );
}

// The page is read again from the one ⟳ of the tab (#354). « Réessayer », with its label, comes beside
// « Enregistrer les réglages du chat » only after a read that failed or a save that was not confirmed.
function ChatSettingsForm({ slug, csrf, assignments, settings, readFailed, refreshing, retry, retried, onSuccess }: {
  slug: string; workspaceName: string; csrf: string; assignments: AiAssignment[]; settings: StoredChatSettings; readFailed: boolean; refreshing: boolean;
  retry: () => void; retried: boolean; onSuccess: () => void;
}) {
  const [descriptions, setDescriptions] = useState<Record<string, string>>(() => Object.fromEntries(assignments.map(assignment => [assignment.id, settings.descriptions[assignment.id] ?? ''])));
  const [defaultId, setDefaultId] = useState(settings.defaultRouteId && assignments.some(assignment => assignment.id === settings.defaultRouteId) ? settings.defaultRouteId : assignments[0]?.id ?? '');
  const [fallbackIds, setFallbackIds] = useState(settings.fallbackOrder.filter(id => assignments.some(assignment => assignment.id === id)));
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [message, setMessage] = useState('');
  const [fieldError, setFieldError] = useState<{ field?: string; error: string }>();
  const descriptionsGroup = useRef<GaiaFieldGroupHandle>(null);
  const defaultGroup = useRef<GaiaFieldGroupHandle>(null);
  const fallbackGroup = useRef<GaiaFieldGroupHandle>(null);
  const settingGroups: Record<string, RefObject<GaiaFieldGroupHandle | null>> = { descriptions: descriptionsGroup, defaultRouteId: defaultGroup, fallbackOrder: fallbackGroup };
  const disabled = pending || uncertain || refreshing || readFailed;
  const action = `/api/workspaces/${encodeURIComponent(slug)}/assignments`;
  const errorOf = (field: string) => fieldError?.field === field ? fieldError.error : undefined;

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
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (response.status === 400) {
        const refusal = await response.json() as { error: string; field?: string };
        const partitioned = partitionChatSettingsError(refusal);
        // The settings come back, then the focus goes to the first one of the group refused.
        flushSync(() => {
          setPending(false);
          setFieldError(partitioned.fieldError);
          setMessage(partitioned.bannerError ?? '');
        });
        if (partitioned.fieldError) settingGroups[partitioned.fieldError.field]?.current?.focus();
        return;
      }
      if (!response.ok) { setMessage(await response.text() || 'Réglages refusés. Actualisez avant de réessayer.'); setUncertain(true); setUnconfirmed(true); return; }
      setUncertain(true);
      onSuccess();
    } catch { setMessage('Réglages du chat non confirmés. Actualisez avant de réessayer.'); setUncertain(true); setUnconfirmed(true); }
    finally { setPending(false); }
  }

  return (
    <section aria-labelledby="chat-settings-heading">
      <form className="gaia-form provider-assignments-form" aria-labelledby="chat-settings-heading" onSubmit={save}>
        <div className="gaia-heading-info">
          <h3 id="chat-settings-heading">Réglages du chat de l’espace</h3>
          <GaiaInfoButton label="Informations sur les réglages du chat">
            <p>La description, le modèle par défaut et l’ordre des secours conversationnels sont propres à cet espace.
              Le sélecteur du chat n’affiche que les affectations de chat. Quand l’affectation principale échoue avec une erreur
              temporaire du fournisseur, la réponse vient de la prochaine affectation de l’ordre des secours — jamais après
              un refus de substitution de modèle.</p>
          </GaiaInfoButton>
        </div>
        <GaiaFieldGroup ref={descriptionsGroup} className="assignments-settings-group" aria-labelledby="chat-descriptions-heading" error={errorOf('descriptions')}>
          <h4 id="chat-descriptions-heading">Descriptions des affectations de chat</h4>
          {assignments.map(assignment => (
            <div key={assignment.id} className="assignments-description-row">
              <TextField className="gaia-text-field" value={descriptions[assignment.id] ?? ''} onChange={value => { setDescriptions(current => ({ ...current, [assignment.id]: value })); setFieldError(undefined); }} isDisabled={disabled}>
                <Label className="gaia-label">Description de {assignment.name}</Label><TextArea className="gaia-input" maxLength={300} />
              </TextField>
            </div>
          ))}
        </GaiaFieldGroup>
        <GaiaFieldGroup ref={defaultGroup} className="assignments-settings-group" error={errorOf('defaultRouteId')}>
          <RadioGroup value={defaultId || null} onChange={id => { setDefaultId(id); setFieldError(undefined); }} isDisabled={disabled}>
            <Label className="gaia-label">Modèle de chat par défaut</Label>
            {assignments.map(assignment => <Radio key={assignment.id} value={assignment.id}>{assignment.name}</Radio>)}
          </RadioGroup>
        </GaiaFieldGroup>
        <GaiaFieldGroup ref={fallbackGroup} className="assignments-settings-group" aria-labelledby="chat-fallback-heading" error={errorOf('fallbackOrder')}>
          <div className="gaia-heading-info">
            <h4 id="chat-fallback-heading">Secours conversationnel (ordre de priorité)</h4>
            <GaiaInfoButton label="Informations sur le secours conversationnel">
              <p>Chaque affectation cochée est un secours, dans l’ordre affiché. Le secours peut passer par une autre connexion
                ou un autre service. Sans secours admissible, le brouillon reste disponible.</p>
            </GaiaInfoButton>
          </div>
          {assignments.map(assignment => (
            <Checkbox key={assignment.id} className="gaia-checkbox" isDisabled={disabled} isSelected={fallbackIds.includes(assignment.id)} onChange={checked => {
              setFallbackIds(ids => checked ? [...ids, assignment.id] : ids.filter(id => id !== assignment.id)); setFieldError(undefined);
            }}>
              <span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span>
              <span>{assignment.name}</span>
            </Checkbox>
          ))}
          <ol className="catalogue-fallback-order">
            {fallbackIds.map((id, index) => (
              <li key={id}>
                <span>{assignments.find(assignment => assignment.id === id)?.name ?? 'Affectation retirée'}</span>
                <Button type="button" className="gaia-button gaia-icon-button assignments-move-up" isDisabled={disabled || index === 0} aria-label={`Remonter le secours ${index + 1}`} onPress={() => {
                  setFallbackIds(ids => { const next = [...ids]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; }); setFieldError(undefined);
                }}><Pictogram name="haut" /></Button>
              </li>
            ))}
          </ol>
        </GaiaFieldGroup>
        <div className="provider-form-actions">
          <ActionButton variant="primary" type="submit" autoFocus={retried && !readFailed} isPending={pending} isDisabled={uncertain || refreshing || readFailed} pendingLabel="Enregistrement…">Enregistrer les réglages du chat</ActionButton>
          {(readFailed || unconfirmed) && <ActionButton autoFocus={unconfirmed || retried} isPending={refreshing} onPress={retry}>Réessayer</ActionButton>}
        </div>
        {message && <Notice error>{message}</Notice>}
      </form>
    </section>
  );
}

function AssignmentEditModal({ slug, workspaceName, csrf, services, assignment, assignments, initialDescription, disabled, onClose, onSaved }: {
  slug: string; workspaceName: string; csrf: string; services: Service[]; assignment: AiAssignment; assignments: AiAssignment[]; initialDescription: string; disabled: boolean; onClose: () => void; onSaved: () => void;
}) {
  const isChat = assignment.usage === 'chat';
  const choices = choicesOf(services);
  const [model, setModel] = useState(assignment.modelRegistryId);
  const [name, setName] = useState(assignment.name);
  const [description, setDescription] = useState(isChat ? initialDescription : '');
  const [inputTariff, setInputTariff] = useState(String(assignment.inputCreditsPerMillion));
  const [outputTariff, setOutputTariff] = useState(String(assignment.outputCreditsPerMillion));
  const [step, setStep] = useState<'edit' | 'preview'>('edit');
  const [approved, setApproved] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [fieldError, setFieldError] = useState<{ field?: string; error: string }>();
  const selected = choices.find(choice => choice.registryId === model);
  const duplicate = isDuplicateName(name, assignments.filter(other => other.id !== assignment.id));
  // The preview keeps the texts of the form, still to be saved.
  const hasUnsavedText = useTextsChanged([name, description, inputTariff, outputTariff]);
  const canSave = Boolean(selected) && name.trim() !== '' && !duplicate && validTariff(inputTariff) && validTariff(outputTariff);
  const preview = selected && canSave
    ? buildAssignmentPreview(assignment, { ...selected, modelRegistryId: selected.registryId }, {
      usage: assignment.usage, name: name.trim(), description: isChat ? description.trim() : '',
      inputCreditsPerMillion: Number(inputTariff.trim()), outputCreditsPerMillion: Number(outputTariff.trim()),
    }, isChat ? initialDescription : '')
    : undefined;

  async function save() {
    if (pending || !canSave || !approved) return;
    const body = new URLSearchParams({
      csrf, routeId: assignment.id, model, usage: assignment.usage, name: name.trim(),
      ...(isChat ? { description: description.trim() } : {}),
      inputCreditsPerMillion: inputTariff.trim(), outputCreditsPerMillion: outputTariff.trim(),
      approve: 'yes', ...(assignment.revision ? { expectedRevision: assignment.revision } : {}),
    });
    setPending(true);
    setMessage('');
    setFieldError(undefined);
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/assignments`, { method: 'POST', body });
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (response.status === 400 || response.status === 409) {
        const refusal = await response.json() as { error: string; field?: string };
        const partitioned = partitionAssignmentError(refusal, { showDescription: isChat });
        setFieldError(partitioned.fieldError);
        setMessage(partitioned.bannerError ?? '');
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
      description="Vérifiez le changement ci-dessous avant de l’approuver. Seuls les prochains appels de cet usage seront affectés&nbsp;; les réponses passées et les autres affectations restent inchangées."
      onClose={onClose} isPending={pending} hasUnsavedText={hasUnsavedText}
      actions={[
        { id: 'back', label: 'Retour', variant: 'secondary', autoFocus: true, onPress: () => setStep('edit') },
        { id: 'approve', label: 'Approuver et pousser', variant: 'primary', isPending: pending, pendingLabel: 'Approbation…', isDisabled: !approved, onPress: () => void save() },
      ]}>
      <AssignmentPreviewContent workspaceName={workspaceName} preview={preview} approved={approved} onApprovedChange={setApproved} disabled={pending || disabled} />
      {message && <Notice error>{message}</Notice>}
    </GaiaModal>;
  }

  return <GaiaModal
    title={isChat ? 'Modifier l’affectation de chat' : `Modifier l’affectation — ${usageLabels[assignment.usage]}`}
    subject={assignment.name}
    description={isChat
      ? 'Le nom affiché, la description et les tarifs sont propres à cette affectation\u00a0; les autres affectations de l’espace ne changent pas.'
      : 'Le nom affiché et les tarifs sont propres à cette affectation\u00a0; les autres affectations de l’espace ne changent pas.'}
    onClose={onClose} isPending={pending} hasUnsavedText={hasUnsavedText}
    actions={[
      { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: onClose },
      { id: 'preview', label: 'Prévisualiser le changement', variant: 'primary', isDisabled: !canSave || !preview?.hasChanges, onPress: () => { setApproved(false); setMessage(''); setStep('preview'); } },
    ]}>
    <div className="gaia-form">
      <AssignmentFields
        choices={choices}
        model={model}
        onModelChange={value => { setModel(value); setFieldError(undefined); }}
        selected={selected}
        name={name}
        onNameChange={value => { setName(value); setFieldError(undefined); }}
        duplicate={duplicate}
        duplicateMessage={isChat ? 'Ce nom est déjà utilisé par une autre affectation de chat.' : 'Ce nom est déjà utilisé par une autre affectation.'}
        showDescription={isChat}
        description={description}
        onDescriptionChange={value => { setDescription(value); setFieldError(undefined); }}
        inputTariff={inputTariff}
        onInputTariffChange={value => { setInputTariff(value); setFieldError(undefined); }}
        outputTariff={outputTariff}
        onOutputTariffChange={value => { setOutputTariff(value); setFieldError(undefined); }}
        fieldError={fieldError}
        disabled={pending || disabled}
      />
      <ScopeNotice workspaceName={workspaceName} />
      {message && <Notice error>{message}</Notice>}
    </div>
  </GaiaModal>;
}

function AssignmentPreviewContent({ workspaceName, preview, approved, onApprovedChange, disabled }: {
  workspaceName: string; preview: AssignmentPreview; approved: boolean; onApprovedChange: (approved: boolean) => void; disabled: boolean;
}) {
  const { previous, next } = preview;
  const rows: { label: string; before: string; after: string; changed: boolean }[] = [
    { label: 'Connexion et modèle', before: `${previous.connectionLabel} / ${previous.modelId}`, after: `${next.connectionLabel} / ${next.modelId}`, changed: previous.connectionLabel !== next.connectionLabel || previous.modelId !== next.modelId },
    { label: 'Capacités publiées', before: formatCapabilities(previous.capabilities), after: formatCapabilities(next.capabilities), changed: preview.changes.includes('capabilities') },
    { label: 'Limites publiées', before: formatLimits(previous), after: formatLimits(next), changed: preview.changes.includes('limits') },
    { label: 'Nom affiché', before: previous.name, after: next.name, changed: preview.changes.includes('name') },
    ...(next.usage === 'chat' ? [{ label: 'Description', before: previous.description || '—', after: next.description || '—', changed: preview.changes.includes('description') }] : []),
    { label: 'Tarif d’entrée', before: `${writtenNumber(previous.inputCreditsPerMillion)} crédits IA / M`, after: `${writtenNumber(next.inputCreditsPerMillion)} crédits IA / M`, changed: preview.changes.includes('inputCreditsPerMillion') },
    { label: 'Tarif de sortie', before: `${writtenNumber(previous.outputCreditsPerMillion)} crédits IA / M`, after: `${writtenNumber(next.outputCreditsPerMillion)} crédits IA / M`, changed: preview.changes.includes('outputCreditsPerMillion') },
  ];
  return <div className="assignments-preview">
    <ScopeNotice workspaceName={workspaceName} />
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
