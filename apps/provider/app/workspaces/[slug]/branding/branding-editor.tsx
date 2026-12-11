'use client';

import { brandingInput, type Branding } from '@gaia/provisioning';
import { ActionButton, ActionToast, FieldFeedback, GaiaInfoButton, Input, Label, TextField, brandingTheme } from '@gaia/ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';

type BrandingResult = { branding: Branding; confirmed: boolean };

type Operation = 'load' | 'verify' | 'save';
type Feedback = { title: string; description?: string; error?: boolean };

type FieldName = keyof Branding;
type FieldErrors = Partial<Record<FieldName, string>>;

function readFields(form: HTMLFormElement): Branding {
  const data = new FormData(form);
  return {
    name: String(data.get('name') ?? ''),
    logoUrl: String(data.get('logoUrl') ?? ''),
    color: String(data.get('color') ?? ''),
  };
}

function validateFields(fields: Branding): FieldErrors {
  const result = brandingInput.safeParse(fields);
  if (result.success) return {};
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (field === 'name') errors.name ??= fields.name.trim() ? issue.message : 'Saisissez le nom affiché.';
    if (field === 'logoUrl') errors.logoUrl ??= fields.logoUrl.length > 2048
      ? 'Le logo est limité à 2 048 caractères.'
      : 'URL HTTPS sans identifiants ou chemin local, sans espace.';
    if (field === 'color') errors.color ??= issue.message;
  }
  return errors;
}

async function post(action: string, body: URLSearchParams, fallback: string) {
  const response = await fetch(action, { method: 'POST', body }).catch(() => { throw new Error(fallback); });
  if (response.ok) return response;
  if (response.status === 400) {
    const message = await response.text();
    if (message) throw new Error(message);
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('La session n’est plus valide. Retournez à la console avant de réessayer.');
  }
  throw new Error(fallback);
}

const readError = { title: 'Chargement de l’apparence impossible', description: 'Réessayez dans quelques instants.', error: true };
const saveError = { title: 'Enregistrement non confirmé', description: 'Vérifiez l’apparence avant de réessayer.', error: true };
const confirmation = { title: 'Apparence confirmée' };
const unconfirmed = { title: 'Modification non confirmée', description: 'L’aperçu montre les valeurs renvoyées par l’espace.', error: true };

function failureFeedback(failure: unknown, fallback: Feedback): Feedback {
  return { ...fallback, description: failure instanceof Error ? failure.message : fallback.description };
}

async function readSaved(action: string, csrf: string): Promise<BrandingResult> {
  const response = await post(`${action}/verify`, new URLSearchParams({ csrf }), readError.description);
  return response.json();
}

function BrandingPreview({ branding }: { branding: Branding }) {
  return (
    <section className="branding-preview" aria-labelledby="branding-preview-title">
      <h2 id="branding-preview-title">Aperçu de l’apparence enregistrée</h2>
      <div className="branding-sample" style={brandingTheme(branding.color)}>
        <p className="branding-sample-name">{branding.name}</p>
        <div className="branding-sample-panel">
          <p>Connexion</p>
          <span className="branding-sample-action">Continuer</span>
        </div>
      </div>
      <p className="branding-note">{branding.logoUrl
        ? 'Le logo est configuré mais n’est pas chargé dans la console.'
        : 'Aucun logo n’est configuré.'}</p>
    </section>
  );
}

export function BrandingEditor({ slug, csrf, back, verifying }: { slug: string; csrf: string; back: string; verifying: boolean }) {
  const action = `/api/workspaces/${encodeURIComponent(slug)}/branding`;
  const [saved, setSaved] = useState<BrandingResult>();
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState<Operation | null>('load');
  const [feedback, setFeedback] = useState<Feedback>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const submitting = useRef(false);
  const initial = useRef<Promise<BrandingResult> | null>(null);
  const navigating = useRef(false);

  useEffect(() => {
    // Reuse the same read when React replays the mount effect in development.
    const result = initial.current ??= readSaved(action, csrf);
    let active = true;
    void result.then((value) => {
      if (active) {
        setSaved(value);
        if (!value.confirmed) setFeedback(unconfirmed);
        else if (verifying) setFeedback(confirmation);
      }
    }, (failure: unknown) => {
      if (active) setFeedback(failureFeedback(failure, readError));
    }).finally(() => {
      if (active) setPending(null);
    });
    return () => { active = false; };
  }, [action, csrf, verifying]);

  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (!event.persisted || !navigating.current) return;
      navigating.current = false;
      submitting.current = false;
      setPending(null);
    }
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  async function verify() {
    if (pending || submitting.current) return;
    submitting.current = true;
    setPending('verify');
    setFeedback(undefined);
    try {
      const value = await readSaved(action, csrf);
      setSaved(value);
      setRevision((previous) => previous + 1);
      setFieldErrors({});
      setFeedback(value.confirmed ? confirmation : unconfirmed);
    } catch (failure) {
      setFeedback(failureFeedback(failure, readError));
    } finally {
      submitting.current = false;
      setPending(null);
    }
  }

  function revalidate(event: FormEvent<HTMLFormElement>) {
    if (!(event.target instanceof HTMLInputElement)) return;
    const field = event.target.name;
    if (field !== 'name' && field !== 'logoUrl' && field !== 'color') return;
    if (!fieldErrors[field]) return;
    const errors = validateFields(readFields(event.currentTarget));
    setFieldErrors(previous => ({ ...previous, [field]: errors[field] }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || submitting.current) return;
    const form = event.currentTarget;
    const fields = readFields(form);
    const errors = validateFields(fields);
    const firstInvalid = (['name', 'logoUrl', 'color'] as const).find(field => errors[field]);
    if (firstInvalid) {
      flushSync(() => {
        setFeedback(undefined);
        setFieldErrors(errors);
      });
      (form.elements.namedItem(firstInvalid) as HTMLInputElement).focus();
      return;
    }
    setFieldErrors({});
    submitting.current = true;
    const body = new URLSearchParams({ csrf, ...fields });
    setPending('save');
    setFeedback(undefined);
    try {
      await post(action, body, saveError.description);
      navigating.current = true;
      window.location.assign(back);
    } catch (failure) {
      navigating.current = false;
      submitting.current = false;
      setFeedback(failureFeedback(failure, saveError));
      setPending(null);
    }
  }

  return (
    <>
      <ActionToast {...feedback} />
      {saved && (
        <div className="branding-editor">
          <form className="gaia-form" action={action} method="post" noValidate onSubmit={save} onChange={revalidate} aria-labelledby="branding-edit-title" key={revision}>
            <div className="gaia-heading-info">
              <h2 id="branding-edit-title">Réglages de l’espace</h2>
              <GaiaInfoButton label="Informations sur les réglages de l’espace">
                <p>Ces réglages s’appliquent uniquement à l’espace « {slug} ». L’aperçu ne change pas tant que les modifications ne sont pas enregistrées.</p>
              </GaiaInfoButton>
            </div>
            <input type="hidden" name="csrf" value={csrf} />
            <fieldset disabled={Boolean(pending)}>
              <legend className="sr-only">Nom, logo et couleur</legend>
              <TextField className="gaia-text-field" name="name" defaultValue={saved.branding.name} isRequired validationBehavior="aria" isInvalid={Boolean(fieldErrors.name)}>
                <Label className="gaia-label">Nom affiché</Label>
                <Input className="gaia-input" maxLength={100} />
                <FieldFeedback reserveLine error={fieldErrors.name} />
              </TextField>
              <TextField className="gaia-text-field" name="logoUrl" defaultValue={saved.branding.logoUrl} validationBehavior="aria" isInvalid={Boolean(fieldErrors.logoUrl)}>
                <Label className="gaia-label">Adresse du logo <span className="branding-note">(facultatif)</span></Label>
                <Input className="gaia-input" maxLength={2048} inputMode="url" spellCheck={false} autoCapitalize="none" autoCorrect="off" />
                <FieldFeedback reserveLine description="Une URL HTTPS ou un chemin dans l’espace, comme /logo.svg." error={fieldErrors.logoUrl} />
              </TextField>
              <TextField className="gaia-text-field" name="color" defaultValue={saved.branding.color} isRequired pattern="#[a-fA-F0-9]{6}" validationBehavior="aria" isInvalid={Boolean(fieldErrors.color)}>
                <Label className="gaia-label">Couleur des actions</Label>
                <Input className="gaia-input" maxLength={7} spellCheck={false} autoCapitalize="none" autoCorrect="off" />
                <FieldFeedback reserveLine description="Au format #RRGGBB, par exemple #263E6C." error={fieldErrors.color} />
              </TextField>
            </fieldset>
            <div className="provider-form-actions">
              <ActionButton type="submit" variant="primary" size="md" isDisabled={pending === 'verify'}
                isPending={pending === 'save'} pendingLabel="Enregistrement…">Enregistrer l’apparence</ActionButton>
            </div>
          </form>
          <BrandingPreview branding={saved.branding} />
        </div>
      )}
      <div className="branding-verify">
        <div className="provider-form-actions">
          <ActionButton type="button" variant="secondary" size="md"
            isDisabled={pending === 'save'} isPending={pending === 'load' || pending === 'verify'}
            pendingLabel={pending === 'load' ? 'Chargement de l’apparence…' : 'Vérification de l’apparence…'} onPress={verify}>
            {saved ? 'Vérifier l’apparence' : 'Recharger l’apparence'}
          </ActionButton>
          {saved && (
            <GaiaInfoButton label="Informations sur la vérification de l’apparence">
              <p>La vérification recharge les valeurs enregistrées sans les modifier.</p>
            </GaiaInfoButton>
          )}
        </div>
      </div>
    </>
  );
}
