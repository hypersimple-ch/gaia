'use client';

import { ActionButton, ActionToast, FieldFeedback, Input, Label, TextField } from '@gaia/ui';
import { useState, type FormEvent } from 'react';

type Connection = { id: string; serviceId: string; label: string; createdAt: string };
type Service = { id: string; label: string; endpoint: string; connections: Connection[] };
type Feedback = { title: string; description?: string };

const unconfirmed: Feedback = { title: 'Enregistrement non confirmé', description: 'Actualisez la page avant de réessayer.' };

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

export function ModelesEditor({ csrf, services: initial }: { csrf: string; services: Service[] }) {
  const [services, setServices] = useState(initial);
  const [serviceErrors, setServiceErrors] = useState<{ label?: string; endpoint?: string }>({});
  const [connectionErrors, setConnectionErrors] = useState<Record<string, { label?: string; key?: string }>>({});
  const [pending, setPending] = useState<string>();
  const [result, setResult] = useState<Feedback>();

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
          ? { ...service, connections: [...service.connections, created] } : service));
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
              {service.connections.map(connection => <li key={connection.id}>{connection.label}</li>)}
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
    </div>
  );
}
