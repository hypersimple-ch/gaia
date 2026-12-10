'use client';

import { ActionButton, ActionToast, FieldFeedback, GaiaModal, Input, Label, Notice, Pictogram, SearchField, TextField } from '@gaia/ui';
import { useState, type FormEvent } from 'react';
import type { AiModelDiscovery, AiRegisteredModel, RegistrySpace } from '../../src/ai-services';

type Connection = { id: string; serviceId: string; label: string; createdAt: string };
type ConnectionView = Connection & { discovery: AiModelDiscovery; models: AiRegisteredModel[]; spaces: RegistrySpace[]; modelSpaces: Record<string, RegistrySpace[]> };
type Service = { id: string; label: string; endpoint: string; connections: ConnectionView[] };
type Feedback = { title: string; description?: string; error?: boolean };

const unconfirmed: Feedback = { title: 'Enregistrement non confirmé', description: 'Actualisez la page avant de réessayer.', error: true };
const tokens = new Intl.NumberFormat('fr-CH');

// A field of one of the two forms: its label, its help, the error the console answered under it.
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

// What a service published of a model, told in words: what is not published is said so, never guessed.
function publishedMetadata(model: { capabilities: string[]; contextWindow: number | null; maxOutputTokens: number | null }) {
  return <>
    <span>Capacités : {model.capabilities.length ? model.capabilities.join(', ') : 'non communiquées'}</span>
    <span>Fenêtre de contexte : {model.contextWindow === null ? 'non communiquée' : `${tokens.format(model.contextWindow)} tokens`}</span>
    <span>Sortie maximale : {model.maxOutputTokens === null ? 'non communiquée' : `${tokens.format(model.maxOutputTokens)} tokens`}</span>
  </>;
}

export function ModelesEditor({ csrf, services: initial }: { csrf: string; services: Service[] }) {
  const [services, setServices] = useState(initial);
  const [serviceErrors, setServiceErrors] = useState<{ label?: string; endpoint?: string }>({});
  const [connectionErrors, setConnectionErrors] = useState<Record<string, { label?: string; key?: string }>>({});
  const [modelErrors, setModelErrors] = useState<Record<string, string>>({});
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<string>();
  const [result, setResult] = useState<Feedback>();
  const [deleting, setDeleting] = useState<{ kind: 'model' | 'connection'; id: string; label: string }>();
  const [deleteRefusal, setDeleteRefusal] = useState<{ error: string; spaces: RegistrySpace[] }>();

  async function submit(action: string, body: URLSearchParams, what: string): Promise<boolean> {
    if (pending) return false;
    setPending(what);
    setResult(undefined);
    try {
      const response = await fetch(action, { method: 'POST', body: new URLSearchParams({ csrf, ...Object.fromEntries(body) }) });
      if (response.status === 401) { window.location.assign('/connexion'); return false; }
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
      } else {
        setServices(previous => previous.map(service => service.id === created.serviceId
          ? { ...service, connections: [...service.connections, { ...created, discovery: emptyDiscovery(created.id), models: [], spaces: [], modelSpaces: {} }] } : service));
        setConnectionErrors(previous => ({ ...previous, [what]: {} }));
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

  // The connection is asked for the models its key gives access to: the list of models, and nothing else.
  async function discover(connectionId: string) {
    if (pending) return;
    setPending(`discovery:${connectionId}`);
    setModelErrors(previous => ({ ...previous, [connectionId]: '' }));
    try {
      const response = await fetch('/api/ai-models/discovery', { method: 'POST', body: new URLSearchParams({ csrf, connectionId }) });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
      if (response.status === 422) {
        const refusal = await response.json() as { error: string };
        setModelErrors(previous => ({ ...previous, [connectionId]: refusal.error }));
        return;
      }
      if (!response.ok) throw new Error('non confirmé');
      // What the connection now knows: the models its key gives access to, and those pre-registered, as they
      // now stand — a model the service no longer declares is flagged here, and kept.
      const { discovery, models } = await response.json() as { discovery: AiModelDiscovery; models: AiRegisteredModel[] };
      setServices(previous => previous.map(service => ({
        ...service,
        connections: service.connections.map(connection => connection.id === connectionId ? { ...connection, discovery, models } : connection),
      })));
      // A failed discovery is told by its notice, which stays as long as the failure does; a successful one
      // says how many models the key gives access to.
      setStatuses(previous => ({
        ...previous,
        [connectionId]: discovery.failure ? ''
          : `${discovery.models.length} modèle${discovery.models.length > 1 ? 's' : ''} découvert${discovery.models.length > 1 ? 's' : ''} pour cette clé.`,
      }));
    } catch {
      setStatuses(previous => ({ ...previous, [connectionId]: 'Découverte non confirmée. Ce qui était connu reste affiché.' }));
    } finally {
      setPending(undefined);
    }
  }

  // Deleting a pre-registered model or an inference connection (ticket #215): still assigned in at least one
  // espace, the console refuses and names them; once no space uses it, the registry drops it.
  async function confirmDelete() {
    if (!deleting || pending) return;
    setPending(`delete:${deleting.id}`);
    setDeleteRefusal(undefined);
    const action = deleting.kind === 'model' ? '/api/ai-models/delete' : '/api/ai-services/connections/delete';
    const body: Record<string, string> = deleting.kind === 'model' ? { modelId: deleting.id } : { connectionId: deleting.id };
    try {
      const response = await fetch(action, { method: 'POST', body: new URLSearchParams({ csrf, ...body }) });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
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

  // A model is pre-registered among those this connection discovered: the identifier is the one the service
  // declared, and the console refuses any other.
  async function registerModel(connectionId: string, modelId: string) {
    if (pending) return;
    setPending(`model:${connectionId}:${modelId}`);
    setModelErrors(previous => ({ ...previous, [connectionId]: '' }));
    try {
      const response = await fetch('/api/ai-models', { method: 'POST', body: new URLSearchParams({ csrf, connectionId, model: modelId }) });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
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
    <div className="modeles-registry">
      <ActionToast {...result} onDismiss={() => setResult(undefined)} />
      <section className="gaia-form modeles-service" aria-labelledby="modeles-declarer">
        <h2 id="modeles-declarer">Déclarer un service IA</h2>
        <form className="gaia-form" onSubmit={declareService}>
          <fieldset disabled={pending === 'service'}>
            <Field name="label" label="Nom du service" help="Le nom sous lequel le service apparaît dans le registre commun." maxLength={80}
              error={serviceErrors.label} disabled={pending === 'service'} />
            <Field name="endpoint" label="Endpoint HTTPS public" help="L’adresse de base de l’API compatible OpenAI, par exemple https://service.exemple.ch/v1. Elle ne pourra plus être modifiée."
              maxLength={2048} error={serviceErrors.endpoint} disabled={pending === 'service'} />
          </fieldset>
          <div className="provider-form-actions">
            <ActionButton type="submit" variant="primary" isPending={pending === 'service'} pendingLabel="Déclaration…">Déclarer le service</ActionButton>
          </div>
        </form>
      </section>

      {services.length === 0 ? <p className="modeles-empty">Aucun service IA déclaré pour l’instant.</p> : services.map(service => (
        <section key={service.id} className="gaia-form modeles-service" aria-labelledby={`modeles-${service.id}`}>
          <h2 id={`modeles-${service.id}`}>{service.label}</h2>
          <p className="modeles-endpoint">Endpoint déclaré : <span>{service.endpoint}</span></p>
          {service.connections.length === 0
            ? <p className="modeles-empty">Aucune connexion d’inférence enregistrée pour ce service.</p>
            : <ul className="modeles-connections">
              {service.connections.map(connection => <li key={connection.id}>
                <div className="modeles-connection-head">
                  <span className="modeles-connection-name">{connection.label}</span>
                  <ActionButton onPress={() => { setDeleteRefusal(undefined); setDeleting({ kind: 'connection', id: connection.id, label: `${service.label}/${connection.label}` }); }}
                    isDisabled={Boolean(pending)}>Supprimer la connexion « {connection.label} »</ActionButton>
                </div>
                <SpacesConcerned spaces={connection.spaces} />
                <ConnectionModels connection={connection} filter={filters[connection.id] ?? ''}
                  onFilter={(value) => setFilters(previous => ({ ...previous, [connection.id]: value }))}
                  status={statuses[connection.id]} error={modelErrors[connection.id]}
                  discovering={pending === `discovery:${connection.id}`}
                  registering={pending?.startsWith(`model:${connection.id}:`) ? pending.slice(`model:${connection.id}:`.length) : undefined}
                  onDiscover={() => void discover(connection.id)}
                  onRegister={(modelId) => void registerModel(connection.id, modelId)}
                  onDelete={(model) => { setDeleteRefusal(undefined); setDeleting({ kind: 'model', id: model.id, label: model.modelId }); }} />
              </li>)}
            </ul>}
          <form className="gaia-form" onSubmit={(event) => registerConnection(service.id, event)}>
            <fieldset disabled={pending === service.id}>
              <legend>Enregistrer une connexion d’inférence</legend>
              <Field name="label" label="Nom de la connexion" help="Un nom unique dans ce service, par exemple « clé 1 »." maxLength={80}
                error={connectionErrors[service.id]?.label} disabled={pending === service.id} />
              <Field name="key" label="Clé" type="password" autoComplete="off" maxLength={512}
                help="Écrite une seule fois : elle n’est jamais renvoyée par une lecture." error={connectionErrors[service.id]?.key} disabled={pending === service.id} />
            </fieldset>
            <div className="provider-form-actions">
              <ActionButton type="submit" isPending={pending === service.id} pendingLabel="Enregistrement…">Enregistrer la connexion</ActionButton>
            </div>
          </form>
        </section>
      ))}
      {deleting && <GaiaModal
        title={deleting.kind === 'model' ? 'Supprimer ce modèle préenregistré ?' : 'Supprimer cette connexion d’inférence ?'}
        subject={deleting.label}
        description={deleting.kind === 'model'
          ? 'Le modèle est retiré du registre commun. S’il est encore affecté dans au moins un espace, la suppression est refusée et les espaces concernés sont nommés ; les affectations existantes ne sont jamais effacées.'
          : 'La connexion, sa clé et les modèles préenregistrés par elle sont retirés du registre commun. Si la connexion est encore affectée dans au moins un espace, la suppression est refusée et les espaces concernés sont nommés.'}
        onClose={() => { setDeleting(undefined); setDeleteRefusal(undefined); }}
        isPending={pending === `delete:${deleting.id}`}
        actions={[
          { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => { setDeleting(undefined); setDeleteRefusal(undefined); } },
          { id: 'delete', label: 'Supprimer', variant: 'primary', isPending: pending === `delete:${deleting.id}`, pendingLabel: 'Suppression…', onPress: () => void confirmDelete() },
        ]}>
        {deleteRefusal && <Notice error>{deleteRefusal.error}</Notice>}
      </GaiaModal>}
    </div>
  );
}

// The espaces d'entreprise concerned by a connection or a pre-registered model (ticket #215): those whose
// assignments use it, named; none is concerned when no assignment names it.
function SpacesConcerned({ spaces }: { spaces: RegistrySpace[] }) {
  return <p className="modeles-spaces">{spaces.length
    ? <>Espaces concernés : {spaces.map((space, index) => <span key={space.slug}>{index > 0 ? ', ' : ''}{space.name}</span>)}</>
    : 'Aucun espace concerné : aucune affectation ne l’utilise.'}</p>;
}

// What a connection has never been asked for yet.
function emptyDiscovery(connectionId: string): AiModelDiscovery {
  return { connectionId, refreshedAt: null, failedAt: null, failure: null, models: [] };
}

// The models of one connection: those it discovered and that are not pre-registered yet, offered one by one,
// and those the operator pre-registered, with what their service published. No identifier is typed here: the
// only models offered are those the service declared for this key.
function ConnectionModels({ connection, filter, onFilter, status, error, discovering, registering, onDiscover, onRegister, onDelete }: {
  connection: ConnectionView;
  filter: string;
  onFilter: (value: string) => void;
  status?: string;
  error?: string;
  discovering: boolean;
  registering?: string;
  onDiscover: () => void;
  onRegister: (modelId: string) => void;
  onDelete: (model: AiRegisteredModel) => void;
}) {
  const { discovery, models } = connection;
  const registered = new Set(models.map(({ modelId }) => modelId));
  const offered = discovery.models.filter(({ id }) => !registered.has(id));
  const needle = filter.trim().toLocaleLowerCase('fr');
  const shown = needle ? offered.filter(({ id }) => id.toLocaleLowerCase('fr').includes(needle)) : offered;
  return (
    <div className="modeles-connexion">
      <div className="provider-form-actions">
        <ActionButton onPress={onDiscover} isPending={discovering} pendingLabel="Découverte…">Découvrir les modèles de « {connection.label} »</ActionButton>
      </div>
      {discovery.failure && <Notice error>Découverte impossible : {discovery.failure} Ce qui était découvert reste affiché.</Notice>}
      {status && <p className="modeles-status" role="status">{status}</p>}
      {error && <Notice error>{error}</Notice>}

      {models.length > 0 && <div className="modeles-registered">
        <h4>Modèles préenregistrés</h4>
        <ul>
          {models.map(model => <li key={model.id} className={model.available ? undefined : 'modeles-missing'}>
            <strong>{model.modelId}</strong>
            {model.available ? null : <span className="modeles-flag"><Pictogram name="alerte" className="notice-icon" />Disparu du service depuis le {new Date(model.missingSince ?? '').toLocaleString('fr-CH')} : conservé, aucune nouvelle affectation ne peut le nommer.</span>}
            <span className="modeles-published">Prix publié : {model.priceLabel}</span>
            <span className="modeles-published">{publishedMetadata(model)}</span>
            <SpacesConcerned spaces={connection.modelSpaces[model.id] ?? []} />
            <div className="provider-form-actions">
              <ActionButton onPress={() => onDelete(model)}>Supprimer {model.modelId}</ActionButton>
            </div>
          </li>)}
        </ul>
      </div>}

      {discovery.refreshedAt === null && discovery.failure === null
        ? <p className="modeles-empty">Aucun modèle découvert pour cette connexion.</p>
        : offered.length === 0
          ? <p className="modeles-empty">{discovery.models.length
            ? 'Tous les modèles découverts sont préenregistrés.'
            : discovery.failure ? 'Aucun modèle découvert pour cette connexion.' : 'Le service ne déclare aucun modèle pour cette clé.'}</p>
          : <>
            <SearchField className="modeles-filter" value={filter} onChange={onFilter} isDisabled={discovering}>
              <Label className="gaia-label">Filtrer les modèles découverts de « {connection.label} »</Label>
              <Pictogram name="loupe" />
              <Input className="gaia-input" placeholder="Filtrer" spellCheck={false} autoCapitalize="none" autoCorrect="off" />
            </SearchField>
            {shown.length === 0
              ? <p className="modeles-empty">Aucun modèle découvert ne correspond à ce filtre.</p>
              : <ul className="modeles-discovered">
                {shown.map(model => <li key={model.id}>
                  <strong>{model.id}</strong>
                  <span className="modeles-published">Prix publié : {model.priceLabel}</span>
                  <span className="modeles-published">{publishedMetadata(model)}</span>
                  <ActionButton onPress={() => onRegister(model.id)} isPending={registering === model.id}
                    pendingLabel="Préenregistrement…">Préenregistrer {model.id}</ActionButton>
                </li>)}
              </ul>}
          </>}
    </div>
  );
}
