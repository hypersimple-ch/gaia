'use client';

import {
  ActionButton, ActionLink, ActionToast, Cell, Column, FieldFeedback, GaiaBreadcrumb, GaiaCode, GaiaDropdown, GaiaEmptyState, GaiaModal, GaiaModalPresence,
  GaiaSearchField, GaiaTable, GaiaTableAction, Input, Label, Notice, PasswordField, Pictogram, Row, TableBody, TableHeader, TextField,
} from '@gaia/ui';
import { dateInSentence, writtenNumber } from '@gaia/provisioning/format';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { InstancePushResult } from '../../lib/connection-push';
import type { AiModelDiscovery, AiRegisteredModel, DiscoveredModel, RegistrySpace } from '../../src/ai-services';
import {
  connectionChoiceLabel, connectionTitle, discoveredGroup, keyReplacementScopeText, missingModelWarning, modelColumns,
  notCommunicatedLegend, selectedConnection, type DiscoveredGroup, type ModelCell, type PublishedModel,
} from '../../src/service-ia';
import { sessionExpiredPath } from '../../src/sign-in-path';

type ConnectionAssignment = { slug: string; name: string; model: string; usage: string };
type Connection = { id: string; serviceId: string; label: string; disabledAt?: string; createdAt: string };
type ConnectionView = Connection & { discovery: AiModelDiscovery; models: AiRegisteredModel[]; spaces: RegistrySpace[]; assignments: ConnectionAssignment[]; modelSpaces: Record<string, RegistrySpace[]> };
type Service = { id: string; label: string; endpoint: string; connections: ConnectionView[] };
type Feedback = { title: string; description?: string; error?: boolean };

const unconfirmed: Feedback = { title: 'Enregistrement non confirmé', description: 'Actualisez la page avant de réessayer.', error: true };

function Field({ name, label, help, error, type = 'text', autoComplete, maxLength, disabled }: {
  name: string; label: string; help: string; error?: string; type?: string; autoComplete?: string; maxLength: number; disabled: boolean;
}) {
  return (
    <TextField className="gaia-text-field" name={name} type={type} isRequired isInvalid={Boolean(error)} isDisabled={disabled}
      validationBehavior="aria" autoComplete={autoComplete}>
      <Label className="gaia-label">{label}</Label>
      <Input className="gaia-input" maxLength={maxLength} spellCheck={false} autoCapitalize="none" autoCorrect="off" />
      <FieldFeedback reserveLine description={help} error={error} />
    </TextField>
  );
}

// Whether a field of a form that opens empty holds a text.
function hasText(form: HTMLFormElement): boolean {
  return [...new FormData(form).values()].some(value => String(value).trim() !== '');
}

export function ServiceIaEditor({ csrf, services: initial, selectedConnectionId }: {
  csrf: string;
  services: Service[];
  selectedConnectionId?: string;
}) {
  const declareFormId = useId();
  const connFormId = useId();
  const [services, setServices] = useState(initial);
  const [declareOpen, setDeclareOpen] = useState(false);
  const [addingConnectionFor, setAddingConnectionFor] = useState<Service>();
  // Whether the form of the dialog open, « Déclarer un service IA » or « Enregistrer une connexion d’inférence » (one
  // at a time), holds a text not saved yet.
  const [formHasText, setFormHasText] = useState(false);
  const [serviceErrors, setServiceErrors] = useState<{ label?: string; endpoint?: string }>({});
  const [connectionErrors, setConnectionErrors] = useState<Record<string, { label?: string; key?: string }>>({});
  const [modelErrors, setModelErrors] = useState<Record<string, string>>({});
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string>();
  const [result, setResult] = useState<Feedback>();
  const [deleting, setDeleting] = useState<{ kind: 'model' | 'connection'; id: string; label: string }>();
  const [deleteRefusal, setDeleteRefusal] = useState<{ error: string; spaces: RegistrySpace[] }>();
  const [rotating, setRotating] = useState<{ connection: ConnectionView; label: string }>();
  const [rotationKey, setRotationKey] = useState('');
  const [rotationError, setRotationError] = useState<string>();
  const [rotationResults, setRotationResults] = useState<InstancePushResult[]>();
  const [disabling, setDisabling] = useState<{ connection: ConnectionView; label: string }>();
  const [disableError, setDisableError] = useState<string>();
  const [disableResults, setDisableResults] = useState<InstancePushResult[]>();

  const selected = selectedConnection(services, selectedConnectionId);

  // A page left removes its dialog, so that no key stays in the history of the browser. Restored from there, a dialog
  // still open comes back with empty fields: what was typed is forgotten with them.
  useEffect(() => {
    const forget = () => flushSync(() => {
      setFormHasText(false);
      setRotationKey('');
    });
    window.addEventListener('pagehide', forget);
    return () => window.removeEventListener('pagehide', forget);
  }, []);

  async function submit(action: string, body: URLSearchParams, what: string): Promise<boolean> {
    if (pending) return false;
    setPending(what);
    setResult(undefined);
    try {
      const response = await fetch(action, { method: 'POST', body: new URLSearchParams({ csrf, ...Object.fromEntries(body) }) });
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return false; }
      if (response.status === 422) {
        const refusal = await response.json() as { error: string; field?: string };
        if (what === 'service') setServiceErrors({ [refusal.field ?? 'endpoint']: refusal.error });
        else setConnectionErrors(previous => ({ ...previous, [what]: { [refusal.field ?? 'key']: refusal.error } }));
        return false;
      }
      if (response.status !== 201) throw new Error('non confirmé');
      const created = await response.json();
      if (what === 'service') {
        setServices(previous => [...previous, { ...created, connections: [] }]);
        setServiceErrors({});
        setDeclareOpen(false);
      } else {
        setServices(previous => previous.map(service => service.id === created.serviceId
          ? { ...service, connections: [...service.connections, { ...created, discovery: emptyDiscovery(created.id), models: [], spaces: [], assignments: [], modelSpaces: {} }] } : service));
        setConnectionErrors(previous => ({ ...previous, [what]: {} }));
        setAddingConnectionFor(undefined);
      }
      setResult({ title: what === 'service' ? 'Service IA déclaré.' : 'Connexion d’inférence enregistrée.' });
      return true;
    } catch {
      setResult(unconfirmed);
      return false;
    } finally {
      setPending(undefined);
    }
  }

  function declareService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new URLSearchParams({ label: String(new FormData(form).get('label') ?? ''), endpoint: String(new FormData(form).get('endpoint') ?? '') });
    void submit('/api/ai-services', body, 'service').then((recorded) => { if (recorded) form.reset(); });
  }

  function registerConnection(serviceId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = new URLSearchParams({ label: String(data.get('label') ?? ''), key: String(data.get('key') ?? '') });
    void submit(`/api/ai-services/${encodeURIComponent(serviceId)}/connections`, body, serviceId).then((recorded) => { if (recorded) form.reset(); });
  }

  async function discover(connectionId: string) {
    if (pending) return;
    setPending(`discovery:${connectionId}`);
    setModelErrors(previous => ({ ...previous, [connectionId]: '' }));
    try {
      const response = await fetch('/api/ai-models/discovery', { method: 'POST', body: new URLSearchParams({ csrf, connectionId }) });
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (response.status === 422) {
        const refusal = await response.json() as { error: string };
        setModelErrors(previous => ({ ...previous, [connectionId]: refusal.error }));
        return;
      }
      if (!response.ok) throw new Error('non confirmé');
      const { discovery, models } = await response.json() as { discovery: AiModelDiscovery; models: AiRegisteredModel[] };
      setServices(previous => previous.map(service => ({
        ...service,
        connections: service.connections.map(connection => connection.id === connectionId ? { ...connection, discovery, models } : connection),
      })));
      setStatuses(previous => ({
        ...previous,
        [connectionId]: discovery.failure ? ''
          : `${writtenNumber(discovery.models.length)} modèle${discovery.models.length > 1 ? 's' : ''} découvert${discovery.models.length > 1 ? 's' : ''} pour cette clé.`,
      }));
    } catch {
      setStatuses(previous => ({ ...previous, [connectionId]: 'Découverte non confirmée. Ce qui était connu reste affiché.' }));
    } finally {
      setPending(undefined);
    }
  }

  async function confirmDelete() {
    if (!deleting || pending) return;
    setPending(`delete:${deleting.id}`);
    setDeleteRefusal(undefined);
    const action = deleting.kind === 'model' ? '/api/ai-models/delete' : '/api/ai-services/connections/delete';
    const body: Record<string, string> = deleting.kind === 'model' ? { modelId: deleting.id } : { connectionId: deleting.id };
    try {
      const response = await fetch(action, { method: 'POST', body: new URLSearchParams({ csrf, ...body }) });
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (response.status === 409) {
        const refusal = await response.json() as { error: string; spaces: RegistrySpace[] };
        setDeleteRefusal(refusal);
        return;
      }
      if (response.status !== 204) throw new Error('non confirmé');
      setServices(previous => previous.map(service => ({
        ...service,
        connections: deleting.kind === 'connection'
          ? service.connections.filter(connection => connection.id !== deleting.id)
          : service.connections.map(connection => ({ ...connection, models: connection.models.filter(model => model.id !== deleting.id) })),
      })));
      setResult({ title: deleting.kind === 'model' ? 'Modèle préenregistré supprimé.' : 'Connexion d’inférence supprimée.' });
      setDeleting(undefined);
    } catch {
      setResult(unconfirmed);
    } finally {
      setPending(undefined);
    }
  }

  async function pushConnectionOp<ResponseBody>({ pendingKey, action, body, setError, setResults, unconfirmedMessage, onSuccess }: {
    pendingKey: string;
    action: string;
    body: Record<string, string>;
    setError: (error: string | undefined) => void;
    setResults: (results: InstancePushResult[] | undefined) => void;
    unconfirmedMessage: string;
    onSuccess: (done: ResponseBody) => void;
  }) {
    if (pending) return;
    setPending(pendingKey);
    setError(undefined);
    setResults(undefined);
    try {
      const response = await fetch(action, {
        method: 'POST',
        body: new URLSearchParams({ csrf, ...body }),
      });
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (response.status === 422) {
        const refusal = await response.json() as { error: string };
        setError(refusal.error);
        return;
      }
      if (response.status === 502) {
        const partial = await response.json() as { confirmed: false; results: InstancePushResult[] };
        setResults(partial.results);
        return;
      }
      if (!response.ok) throw new Error('non confirmé');
      onSuccess(await response.json() as ResponseBody);
    } catch {
      setError(unconfirmedMessage);
    } finally {
      setPending(undefined);
    }
  }

  function closeRotationModal() {
    setRotating(undefined);
    setRotationKey('');
    setRotationError(undefined);
    setRotationResults(undefined);
  }

  async function confirmRotate(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!rotating) return;
    await pushConnectionOp<{ confirmed: boolean; results: InstancePushResult[] }>({
      pendingKey: `rotate:${rotating.connection.id}`,
      action: '/api/ai-services/connections/rotate',
      body: { connectionId: rotating.connection.id, key: rotationKey },
      setError: setRotationError,
      setResults: setRotationResults,
      unconfirmedMessage: 'Rotation non confirmée. Actualisez la page avant de réessayer.',
      onSuccess: (done) => {
        closeRotationModal();
        setResult({
          title: done.results.length
            ? `Rotation confirmée et acquittée par ${writtenNumber(done.results.length)} instance${done.results.length > 1 ? 's' : ''}.`
            : 'Clé remplacée dans le registre (aucun espace concerné).',
        });
      },
    });
  }

  async function confirmDisable() {
    if (!disabling) return;
    await pushConnectionOp<{ connection: Connection; confirmed: boolean; results: InstancePushResult[] }>({
      pendingKey: `disable:${disabling.connection.id}`,
      action: '/api/ai-services/connections/disable',
      body: { connectionId: disabling.connection.id },
      setError: setDisableError,
      setResults: setDisableResults,
      unconfirmedMessage: 'Coupure d’urgence non confirmée. Actualisez la page avant de réessayer.',
      onSuccess: (done) => {
        setServices(previous => previous.map(service => ({
          ...service,
          connections: service.connections.map(connection => connection.id === done.connection.id
            ? { ...connection, disabledAt: done.connection.disabledAt } : connection),
        })));
        setDisabling(undefined);
        setResult({
          title: done.results.length
            ? `Coupure d’urgence confirmée et acquittée par ${writtenNumber(done.results.length)} instance${done.results.length > 1 ? 's' : ''}.`
            : 'Connexion désactivée dans le registre (aucun espace concerné).',
        });
      },
    });
  }

  async function registerModel(connectionId: string, modelId: string) {
    if (pending) return;
    setPending(`model:${connectionId}:${modelId}`);
    setModelErrors(previous => ({ ...previous, [connectionId]: '' }));
    try {
      const response = await fetch('/api/ai-models', { method: 'POST', body: new URLSearchParams({ csrf, connectionId, model: modelId }) });
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (response.status === 422) {
        const refusal = await response.json() as { error: string };
        setModelErrors(previous => ({ ...previous, [connectionId]: refusal.error }));
        return;
      }
      if (response.status !== 201) throw new Error('non confirmé');
      const model: AiRegisteredModel = await response.json();
      setServices(previous => previous.map(service => ({
        ...service,
        connections: service.connections.map(connection => connection.id === connectionId
          ? { ...connection, models: [...connection.models, model] } : connection),
      })));
      setStatuses(previous => ({ ...previous, [connectionId]: `${model.modelId} préenregistré pour cette connexion.` }));
    } catch {
      setStatuses(previous => ({ ...previous, [connectionId]: 'Préenregistrement non confirmé. Actualisez la page avant de réessayer.' }));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <div className="service-ia-registry">
      <ActionToast {...result} onDismiss={() => setResult(undefined)} />
      {selected && (
        <GaiaBreadcrumb
          items={[
            { label: 'Service IA', href: '/service-ia' },
            { label: selected.service.label },
            { label: selected.connection.label, href: `/service-ia?connexion=${encodeURIComponent(selected.connection.id)}`, current: true },
          ]}
          action={<ActionLink variant="secondary" href="/service-ia">Voir tout le registre</ActionLink>}
        />
      )}

      <div className="provider-section-head">
        <h2>Registre des services</h2>
        <ActionButton variant="primary" isDisabled={Boolean(pending)}
          onPress={() => { setServiceErrors({}); setFormHasText(false); setDeclareOpen(true); }}>
          Déclarer un service IA
        </ActionButton>
      </div>

      {services.length === 0 ? (
        <GaiaEmptyState
          title="Aucun service IA déclaré pour l’instant."
          description="Déclarez un service compatible OpenAI et ses connexions d’inférence pour préenregistrer des modèles."
        />
      ) : <>
        <p className="service-ia-legend">{notCommunicatedLegend}</p>
        {services.map(service => (
          <section key={service.id} id={`service-${service.id}`} className="service-ia-service" aria-labelledby={`service-${service.id}-heading`}>
            <div className="service-ia-service-head">
              <div className="service-ia-service-name">
                <h3 id={`service-${service.id}-heading`}>{service.label}</h3>
                <p className="service-ia-endpoint">{service.endpoint}</p>
              </div>
              <ActionButton variant="secondary" isDisabled={Boolean(pending)}
                onPress={() => { setConnectionErrors(previous => ({ ...previous, [service.id]: {} })); setFormHasText(false); setAddingConnectionFor(service); }}>
                Ajouter une connexion
              </ActionButton>
            </div>
            {service.connections.length === 0 ? (
              <GaiaEmptyState
                className="service-ia-connection"
                title="Aucune connexion d’inférence enregistrée pour ce service."
                description="Ajoutez une connexion nommée pour découvrir et préenregistrer les modèles disponibles."
              />
            ) : service.connections.map(connection => {
              const scopedLabel = connectionChoiceLabel(service.label, connection.label);
              return (
                <ConnectionSection
                  key={connection.id}
                  serviceHeadingId={`service-${service.id}-heading`}
                  connection={connection}
                  selected={selected?.connection.id === connection.id}
                  pending={pending}
                  filter={filters[connection.id] ?? ''}
                  onFilter={(value) => setFilters(previous => ({ ...previous, [connection.id]: value }))}
                  status={statuses[connection.id]}
                  error={modelErrors[connection.id]}
                  onReplaceKey={() => { setRotationKey(''); setRotationError(undefined); setRotationResults(undefined); setRotating({ connection, label: scopedLabel }); }}
                  onCommand={(command) => {
                    if (pending) return;
                    if (command === 'disable') {
                      setDisableError(undefined);
                      setDisableResults(undefined);
                      setDisabling({ connection, label: scopedLabel });
                    } else {
                      setDeleteRefusal(undefined);
                      setDeleting({ kind: 'connection', id: connection.id, label: scopedLabel });
                    }
                  }}
                  onDiscover={() => void discover(connection.id)}
                  onRegister={(modelId) => void registerModel(connection.id, modelId)}
                  onDelete={(model) => { setDeleteRefusal(undefined); setDeleting({ kind: 'model', id: model.id, label: `${scopedLabel} / ${model.modelId}` }); }}
                />
              );
            })}
          </section>
        ))}
      </>}

      <GaiaModalPresence value={declareOpen}>{() => <GaiaModal
        title="Déclarer un service IA"
        description="Un service se déclare une fois par son endpoint HTTPS public compatible OpenAI."
        onClose={() => { if (pending !== 'service') setDeclareOpen(false); }}
        isPending={pending === 'service'}
        hasUnsavedText={formHasText}
        actions={[
          { id: 'cancel', label: 'Annuler', variant: 'secondary', onPress: () => setDeclareOpen(false) },
          { id: 'declare', label: 'Déclarer le service', variant: 'primary', form: declareFormId, isPending: pending === 'service', pendingLabel: 'Déclaration…' },
        ]}>
        <form id={declareFormId} className="gaia-form" onSubmit={declareService} onInput={event => setFormHasText(hasText(event.currentTarget))}>
          <fieldset disabled={pending === 'service'}>
            <Field name="label" label="Nom du service" help="Le nom sous lequel le service apparaît dans le registre commun." maxLength={80}
              autoComplete="off" error={serviceErrors.label} disabled={pending === 'service'} />
            <Field name="endpoint" label="Endpoint HTTPS public" help="L’adresse de base de l’API compatible OpenAI, par exemple https://service.exemple.ch/v1. Elle ne pourra plus être modifiée."
              type="url" autoComplete="url" maxLength={2048} error={serviceErrors.endpoint} disabled={pending === 'service'} />
          </fieldset>
        </form>
      </GaiaModal>}</GaiaModalPresence>

      <GaiaModalPresence value={addingConnectionFor}>{(addingConnectionFor) => <GaiaModal
        title="Enregistrer une connexion d’inférence"
        subject={addingConnectionFor.label}
        onClose={() => { if (pending !== addingConnectionFor.id) setAddingConnectionFor(undefined); }}
        isPending={pending === addingConnectionFor.id}
        hasUnsavedText={formHasText}
        actions={[
          { id: 'cancel', label: 'Annuler', variant: 'secondary', onPress: () => setAddingConnectionFor(undefined) },
          { id: 'add-connection', label: 'Enregistrer la connexion', variant: 'primary', form: connFormId, isPending: pending === addingConnectionFor.id, pendingLabel: 'Enregistrement…' },
        ]}>
        <form id={connFormId} className="gaia-form" onSubmit={(event) => registerConnection(addingConnectionFor.id, event)} onInput={event => setFormHasText(hasText(event.currentTarget))}>
          <fieldset disabled={pending === addingConnectionFor.id}>
            <Field name="label" label="Nom de la connexion" help="Un nom unique dans ce service, par exemple «&nbsp;clé 1&nbsp;»." maxLength={80}
              autoComplete="off" error={connectionErrors[addingConnectionFor.id]?.label} disabled={pending === addingConnectionFor.id} />
            <PasswordField
              name="key"
              label="Clé"
              autoComplete="new-password"
              maxLength={512}
              description="Écrite une seule fois&nbsp;: elle n’est jamais renvoyée par une lecture."
              error={connectionErrors[addingConnectionFor.id]?.key}
              pending={pending === addingConnectionFor.id}
            />
          </fieldset>
        </form>
      </GaiaModal>}</GaiaModalPresence>

      <GaiaModalPresence value={deleting}>{(deleting) => <GaiaModal
        title={deleting.kind === 'model' ? 'Supprimer ce modèle préenregistré\u00a0?' : 'Supprimer cette connexion d’inférence\u00a0?'}
        subject={deleting.label}
        description={deleting.kind === 'model'
          ? 'Le modèle est retiré du registre commun. S’il est encore affecté dans au moins un espace, la suppression est refusée et les espaces concernés sont nommés\u00a0; les affectations existantes ne sont jamais effacées.'
          : 'La connexion, sa clé et les modèles préenregistrés par elle sont retirés du registre commun. Si la connexion est encore affectée dans au moins un espace, la suppression est refusée et les espaces concernés sont nommés.'}
        onClose={() => { setDeleting(undefined); setDeleteRefusal(undefined); }}
        isPending={pending === `delete:${deleting.id}`}
        actions={[
          { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => { setDeleting(undefined); setDeleteRefusal(undefined); } },
          { id: 'delete', label: 'Supprimer', variant: 'destructive', isPending: pending === `delete:${deleting.id}`, pendingLabel: 'Suppression…', onPress: () => void confirmDelete() },
        ]}>
        {deleteRefusal && <Notice error>{deleteRefusal.error}</Notice>}
      </GaiaModal>}</GaiaModalPresence>

      <GaiaModalPresence value={rotating}>{(rotating) => <GaiaModal
        title="Remplacer la clé de connexion"
        subject={rotating.label}
        description="La nouvelle clé est poussée à toutes les instances concernées. Les appels déjà admis conservent leur configuration sans rejeu et les routes inchangées restent approuvées. La révocation de l’ancienne clé chez le service IA externe est une action distincte."
        onClose={closeRotationModal}
        isPending={pending === `rotate:${rotating.connection.id}`}
        hasUnsavedText={rotationKey.trim() !== ''}
        actions={[
          { id: 'cancel', label: 'Annuler', variant: 'secondary', onPress: closeRotationModal },
          { id: 'rotate', label: rotationResults ? 'Réessayer le push' : 'Confirmer la rotation', variant: 'primary', isPending: pending === `rotate:${rotating.connection.id}`, pendingLabel: 'Rotation…', onPress: () => void confirmRotate() },
        ]}>
        <ConnectionImpact
          spaces={rotating.connection.spaces}
          assignments={rotating.connection.assignments}
          scopeText={keyReplacementScopeText(rotating.label, rotating.connection.spaces)}
        />
        <form className="gaia-form" onSubmit={(event) => void confirmRotate(event)}>
          <PasswordField
            name="key"
            label="Nouvelle clé"
            autoComplete="new-password"
            maxLength={512}
            description="Écriture seule, chiffrée au repos, jamais renvoyée ni journalisée."
            error={rotationError}
            pending={pending === `rotate:${rotating.connection.id}`}
            onChange={setRotationKey}
          />
        </form>
        {rotationResults && <PartialPushNotice what="Rotation" results={rotationResults} />}
      </GaiaModal>}</GaiaModalPresence>

      <GaiaModalPresence value={disabling}>{(disabling) => <GaiaModal
        title="Désactiver la connexion en urgence&nbsp;?"
        subject={disabling.label}
        description="Bloque tous les nouveaux appels sur cette connexion et demande l’arrêt de ses appels en cours sur toutes les instances concernées, sans interrompre les autres connexions du même espace. La révocation de la clé chez le service IA externe est distincte."
        onClose={() => { setDisabling(undefined); setDisableError(undefined); setDisableResults(undefined); }}
        isPending={pending === `disable:${disabling.connection.id}`}
        actions={[
          { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => { setDisabling(undefined); setDisableError(undefined); setDisableResults(undefined); } },
          { id: 'disable', label: disableResults ? 'Réessayer la coupure' : 'Confirmer la coupure d’urgence', variant: 'destructive', isPending: pending === `disable:${disabling.connection.id}`, pendingLabel: 'Coupure…', onPress: () => void confirmDisable() },
        ]}>
        <ConnectionImpact spaces={disabling.connection.spaces} assignments={disabling.connection.assignments} />
        {disableError && <Notice error>{disableError}</Notice>}
        {disableResults && <PartialPushNotice what="Coupure d’urgence" results={disableResults} />}
      </GaiaModal>}</GaiaModalPresence>
    </div>
  );
}

function SpacesConcerned({ spaces }: { spaces: RegistrySpace[] }) {
  return <p className="service-ia-spaces">{spaces.length
    ? `Espaces concernés\u00a0: ${spaces.map(space => space.name).join(', ')}`
    : 'Aucun espace concerné\u00a0: aucune affectation ne l’utilise.'}</p>;
}

function ConnectionImpact({ spaces, assignments, scopeText }: {
  spaces: RegistrySpace[];
  assignments: ConnectionAssignment[];
  scopeText?: string;
}) {
  if (!spaces.length && !assignments.length) {
    return <p className="service-ia-spaces">{scopeText ?? 'Aucun espace d’entreprise ni aucune affectation n’utilise cette connexion.'}</p>;
  }
  return (
    <div className="service-ia-impact">
      {scopeText ? <p className="service-ia-spaces">{scopeText}</p> : <SpacesConcerned spaces={spaces} />}
      {assignments.length > 0 && <ul className="service-ia-impact-list">
        {assignments.map((assignment, index) => <li key={`${assignment.slug}-${assignment.usage}-${assignment.model}-${index}`}>
          {assignment.name} ({assignment.slug}) — {assignment.usage}&nbsp;: {assignment.model}
        </li>)}
      </ul>}
    </div>
  );
}

function PartialPushNotice({ what, results }: { what: string; results: InstancePushResult[] }) {
  return (
    <Notice error>
      <p>{what} non confirmée&nbsp;: toutes les instances concernées n’ont pas acquitté.</p>
      <ul className="service-ia-partial-list">
        {results.map((entry) => <li key={entry.slug}>
          {entry.name} ({entry.slug})&nbsp;: {entry.status === 'acknowledged'
            ? `acquitté${entry.aborted !== undefined ? ` (${entry.aborted} appel${entry.aborted > 1 ? 's' : ''} interrompu${entry.aborted > 1 ? 's' : ''})` : ''}`
            : `échec — ${entry.error ?? 'erreur inconnue'}`}
        </li>)}
      </ul>
    </Notice>
  );
}

function emptyDiscovery(connectionId: string): AiModelDiscovery {
  return { connectionId, refreshedAt: null, failedAt: null, failure: null, models: [] };
}


// The lines of a cell; « — » for an information the service does not communicate, with what a screen reader
// says in its place.
function ModelValue({ cell }: { cell: ModelCell }) {
  return <>{cell.lines.map((line, index) => (
    <span key={index} className="service-ia-line">
      {typeof line === 'string' ? line : <>
        <span className="service-ia-dash" aria-hidden="true">{line.shown}</span><span className="sr-only">{line.spoken}</span>
      </>}
    </span>
  ))}</>;
}

// One model in the table of its connection: what its service published, the espaces that use it, its action.
function ModelRow({ id, modelId, model, spaces, connectionId, withAlert, action }: {
  id: string;
  modelId: string;
  model: PublishedModel;
  spaces: RegistrySpace[];
  connectionId: string;
  withAlert?: boolean;
  action: ReactNode;
}) {
  const columns = modelColumns(model);
  return (
    <Row id={id} textValue={modelId} className={withAlert ? 'service-ia-with-alert' : undefined}>
      <Cell><code className="service-ia-model">{modelId}</code></Cell>
      <Cell data-label="Prix par million de tokens"><ModelValue cell={columns.price} /></Cell>
      <Cell data-label="Capacités"><ModelValue cell={columns.capabilities} /></Cell>
      <Cell data-label="Fenêtre de contexte"><ModelValue cell={columns.contextWindow} /></Cell>
      <Cell data-label="Sortie maximale"><ModelValue cell={columns.maxOutputTokens} /></Cell>
      <Cell data-label="Espaces" className="service-ia-spaces-cell">
        {spaces.length
          ? spaces.map(space => (
            <a key={space.slug} className="service-ia-line"
              href={`/workspaces/${encodeURIComponent(space.slug)}/catalogue?depuis=connexion&connexion=${encodeURIComponent(connectionId)}`}>
              {space.name}
            </a>))
          : <span className="service-ia-none">Aucun</span>}
      </Cell>
      <Cell className="service-ia-action-cell"><div className="service-ia-action">{action}</div></Cell>
    </Row>
  );
}

// The columns of a table of models: Modèle, the four published values, Espaces and the action.
const modelTableColumns = 7;

// A line of the table across all its columns: the group of the discovered models, or an alert.
function WideRow({ id, className, children, textValue }: { id: string; className: string; children: ReactNode; textValue: string }) {
  return <Row id={id} textValue={textValue} className={className}><Cell colSpan={modelTableColumns}>{children}</Cell></Row>;
}

// The models of a connection, one table per connection with the same fixed columns, so that they line up
// from one connection to the next: the pre-registered models, then those discovered and not pre-registered yet.
function ModelTable({ labelledBy, connection, group, registering, onRegister, onDelete }: {
  labelledBy: string;
  connection: ConnectionView;
  group?: DiscoveredGroup<DiscoveredModel>;
  registering?: string;
  onRegister: (modelId: string) => void;
  onDelete: (model: AiRegisteredModel) => void;
}) {
  return (
    <GaiaTable heading={labelledBy} className="service-ia-table" stackAt="46rem">
      <TableHeader>
        <Column id="model" isRowHeader>Modèle</Column>
        <Column id="price">Prix par million de tokens</Column>
        <Column id="capabilities">Capacités</Column>
        <Column id="context">Fenêtre de contexte</Column>
        <Column id="output">Sortie maximale</Column>
        <Column id="spaces">Espaces</Column>
        <Column id="action" textValue="Action"><span className="sr-only">Action</span></Column>
      </TableHeader>
      <TableBody>
        {connection.models.flatMap(model => {
          const warning = model.available ? undefined : missingModelWarning(model.modelId, model.missingSince);
          return [
            <ModelRow key={model.id} id={model.id} modelId={model.modelId} model={model} connectionId={connection.id}
              spaces={connection.modelSpaces[model.id] ?? []} withAlert={Boolean(warning)}
              action={<GaiaTableAction onPress={() => onDelete(model)}>Supprimer<span className="sr-only"> {model.modelId}</span></GaiaTableAction>} />,
            ...(warning ? [
              <WideRow key={`disparu-${model.id}`} id={`disparu-${model.id}`} className="service-ia-alert-row" textValue={warning}>
                <span className="service-ia-flag"><Pictogram name="alerte" className="gaia-text-pictogram" />{warning}</span>
              </WideRow>,
            ] : []),
          ];
        })}
        {group && <WideRow id="decouverts" className="service-ia-group" textValue={group.title}>{group.title}</WideRow>}
        {group?.shown.map(model => (
          <ModelRow key={`decouvert-${model.id}`} id={`decouvert-${model.id}`} modelId={model.id} model={model} spaces={[]}
            connectionId={connection.id}
            action={<GaiaTableAction onPress={() => onRegister(model.id)} isPending={registering === model.id} pendingLabel="Préenregistrement…">
              Préenregistrer<span className="sr-only"> {model.id}</span>
            </GaiaTableAction>} />
        ))}
        {group && !group.shown.length && (
          <WideRow id="decouverts-filtres" className="service-ia-group-empty" textValue="Aucun modèle découvert ne correspond à ce filtre.">
            Aucun modèle découvert ne correspond à ce filtre.
          </WideRow>
        )}
      </TableBody>
    </GaiaTable>
  );
}

// A named inference connection of a service, always open: its title and actions, its table of models, and
// « Découvrir les modèles », a real request to the service, with what it answered just below.
function ConnectionSection({
  serviceHeadingId, connection, selected, pending, filter, onFilter, status, error, onReplaceKey, onCommand, onDiscover, onRegister, onDelete,
}: {
  serviceHeadingId: string;
  connection: ConnectionView;
  selected: boolean;
  pending?: string;
  filter: string;
  onFilter: (value: string) => void;
  status?: string;
  error?: string;
  onReplaceKey: () => void;
  onCommand: (command: 'disable' | 'delete') => void;
  onDiscover: () => void;
  onRegister: (modelId: string) => void;
  onDelete: (model: AiRegisteredModel) => void;
}) {
  const { name, scope } = connectionTitle(connection.label, connection.spaces.length);
  const nameId = `connexion-${connection.id}-nom`;
  const labelledBy = `${serviceHeadingId} ${nameId}`;
  const group = discoveredGroup(connection.discovery.models, connection.models, filter);
  const discovering = pending === `discovery:${connection.id}`;
  const registering = pending?.startsWith(`model:${connection.id}:`) ? pending.slice(`model:${connection.id}:`.length) : undefined;
  return (
    <section id={`connexion-${connection.id}`} className="service-ia-connection" data-selected={selected || undefined}>
      <div className="service-ia-connection-head">
        <h4 className="service-ia-connection-title">
          <span id={nameId}>{name}</span> <span className="service-ia-connection-scope">· {scope}</span>
        </h4>
        <div className="service-ia-connection-actions">
          <ActionButton variant="secondary" onPress={onReplaceKey} isDisabled={Boolean(pending)}>Remplacer la clé</ActionButton>
          <GaiaDropdown
            label={`Actions de la connexion «\u00a0${connection.label}\u00a0»`}
            trigger={<Pictogram name="plus3" />}
            triggerClassName="gaia-button gaia-icon-button service-ia-connection-more"
            items={[
              ...(!connection.disabledAt ? [{ label: 'Désactiver en urgence', command: 'disable' as const, destructive: true }] : []),
              { label: `Supprimer la connexion «\u00a0${connection.label}\u00a0»`, command: 'delete' as const, destructive: true },
            ]}
            onCommand={onCommand}
          />
        </div>
      </div>
      {connection.disabledAt && <Notice error>Connexion désactivée en urgence depuis le {dateInSentence(connection.disabledAt)}&nbsp;: nouveaux appels bloqués.</Notice>}
      {!connection.models.length && !group && <p className="service-ia-empty">Aucun modèle préenregistré.</p>}
      {group?.filterable && (
        <GaiaSearchField
          className="service-ia-filter"
          label={<>Filtrer<span className="sr-only"> les modèles découverts de «&nbsp;{connection.label}&nbsp;»</span></>}
          value={filter}
          onChange={onFilter}
          isDisabled={discovering}
          inputProps={{ spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off' }}
        />
      )}
      {(connection.models.length > 0 || group) && (
        <ModelTable labelledBy={labelledBy} connection={connection} group={group} registering={registering}
          onRegister={onRegister} onDelete={onDelete} />
      )}
      <div className="service-ia-discovery">
        <GaiaTableAction onPress={onDiscover} isPending={discovering} pendingLabel="Découverte…">
          Découvrir les modèles<span className="sr-only"> de «&nbsp;{connection.label}&nbsp;»</span>
        </GaiaTableAction>
        {connection.discovery.failure && (
          <p className="service-ia-error" role="alert">Découverte impossible&nbsp;: {connection.discovery.failure} Ce qui était découvert reste affiché.</p>
        )}
        {error && <p className="service-ia-error" role="alert">{error}</p>}
        {status && <p className="service-ia-status" role="status">{status}</p>}
      </div>
    </section>
  );
}
