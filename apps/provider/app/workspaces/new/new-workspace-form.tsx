'use client';

import { provisionInput, type ProvisionInput } from '@gaia/provisioning';
import { gaiaNavy } from '@gaia/provisioning/appearance';
import { ActionButton, ActionLink, ActionToast, FieldFeedback, Input, Label, TextField } from '@gaia/ui';
import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type FormEvent } from 'react';
import { flushSync } from 'react-dom';

const action = '/api/workspaces';
const unconfirmed = { title: 'Création non confirmée', description: 'Consultez l’inventaire avant de réessayer.' };

type FieldName = keyof ProvisionInput | 'slug';
type FieldErrors = Partial<Record<FieldName, string>>;
const fieldNames: readonly FieldName[] = ['slug', 'name', 'logoUrl', 'color', 'email'];

function businessError(field: FieldName, form: HTMLFormElement, slugPattern: string) {
  const data = new FormData(form);
  const value = (name: FieldName) => String(data.get(name) ?? '');
  if (field === 'slug') {
    const slug = value('slug').trim();
    return slug.length > 30 || !new RegExp(`^${slugPattern}$`).test(slug)
      ? 'Utilisez 1 à 30 lettres minuscules, chiffres ou tirets, en commençant par une lettre.' : undefined;
  }
  if (field === 'name' && !value('name').trim()) return 'Saisissez le nom de l’entreprise.';
  const result = provisionInput.safeParse({
    name: value('name'), logoUrl: value('logoUrl'), color: value('color'), email: value('email'),
  });
  return result.success ? undefined : result.error.issues.find(issue => issue.path[0] === field)?.message;
}

function Field({ name, label, help, invalidMessage, type, defaultValue, required, pattern, error, onFeedback, ...input }: Omit<ComponentProps<typeof Input>, 'defaultValue'> & {
  name: FieldName;
  label: string;
  help?: string;
  invalidMessage: string;
  defaultValue?: string;
  error?: string;
  onFeedback: (field: FieldName, control: HTMLInputElement, message?: string) => void;
}) {
  const id = `workspace-create-${name}`;
  return (
    <TextField id={id} className="gaia-text-field" name={name} type={type} defaultValue={defaultValue} isRequired={required} pattern={pattern}
      validationBehavior="aria" isInvalid={Boolean(error)}>
      <Label className="gaia-label">{label}</Label>
      <Input {...input} className="gaia-input" required={required}
        onInvalid={event => {
          event.preventDefault();
          onFeedback(name, event.currentTarget, invalidMessage);
          const control = event.currentTarget;
          if (control.form?.querySelector('input:invalid') === control) control.focus();
        }}
        onInput={event => {
          if (error) onFeedback(name, event.currentTarget, event.currentTarget.validity.valid ? undefined : invalidMessage);
        }} />
      <FieldFeedback reserveLine description={help} error={error} />
    </TextField>
  );
}

export function NewWorkspaceForm({ csrf, slugPattern }: { csrf: string; slugPattern: string }) {
  const [pending, setPending] = useState(false);
  const [colorDraft, setColorDraft] = useState<string>(gaiaNavy);
  const [error, setError] = useState<{ title: string; description?: string }>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const rejectedSlug = useRef<{ value: string; message: string } | undefined>(undefined);
  const submitting = useRef(false);

  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      submitting.current = false;
      setPending(false);
    }
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);

  function updateFeedback(field: FieldName, control: HTMLInputElement, nativeError?: string) {
    if (!control.form) return;
    if (field === 'color') setColorDraft(control.value);
    const duplicate = field === 'slug' && rejectedSlug.current?.value === control.value.trim() ? rejectedSlug.current.message : undefined;
    const message = nativeError ?? businessError(field, control.form, slugPattern) ?? duplicate;
    setFieldErrors(previous => ({ ...previous, [field]: message }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const form = event.currentTarget;
    const body = new URLSearchParams();
    for (const [name, value] of new FormData(form)) {
      if (typeof value === 'string') body.append(name, value);
    }
    setError(undefined);
    setPending(true);
    let navigating = false;
    let rejectedField: FieldName | undefined;
    try {
      const response = await fetch(action, { method: 'POST', headers: { Accept: 'application/json' }, body });
      const location = response.headers.get('Location');
      if (response.status === 201 && location) {
        window.location.assign(location);
        navigating = true;
      } else if (response.status === 422) {
        const result = await response.json() as { error: string; field?: FieldName };
        const field = result.field;
        if (field && fieldNames.includes(field)) {
          rejectedField = field;
          if (field === 'slug') rejectedSlug.current = { value: body.get('slug')?.trim() ?? '', message: result.error };
          setFieldErrors(previous => ({ ...previous, [field]: result.error }));
        } else setError({ title: 'Création impossible', description: result.error });
      } else if (response.status === 400) {
        setFieldErrors({});
        rejectedSlug.current = undefined;
        form.reset();
        setColorDraft(gaiaNavy);
        setError({ title: 'Formulaire trop volumineux ou illisible', description: 'Saisissez de nouveau les informations.' });
      } else if (response.status === 401) {
        window.location.assign('/connexion');
        navigating = true;
      } else if (response.status === 403) {
        setError({ title: 'Création refusée', description: 'Revenez à l’inventaire et ouvrez de nouveau le formulaire.' });
      } else {
        setError(unconfirmed);
      }
    } catch {
      setError(unconfirmed);
    } finally {
      if (!navigating) {
        submitting.current = false;
        flushSync(() => setPending(false));
        if (rejectedField) (form.elements.namedItem(rejectedField) as HTMLInputElement).focus();
      }
    }
  }

  const swatchColor = /^#[0-9a-fA-F]{6}$/.test(colorDraft) ? colorDraft : gaiaNavy;

  return (
    <form className="gaia-form workspace-create-form" aria-labelledby="main-title" action={action} method="post" onSubmit={submit}>
      <ActionToast {...error} error />
      <input type="hidden" name="csrf" value={csrf} />
      <section className="workspace-create-section" aria-labelledby="create-section-space">
        <h3 id="create-section-space">Espace</h3>
        <fieldset disabled={pending}>
          <legend className="sr-only">Espace</legend>
          <Field name="slug" error={fieldErrors.slug} onFeedback={updateFeedback} label="Identifiant de l’espace" help="1 à 30 caractères : lettres minuscules, chiffres et tirets. Commencez par une lettre."
            invalidMessage="Utilisez 1 à 30 lettres minuscules, chiffres ou tirets, en commençant par une lettre."
            pattern={slugPattern} maxLength={30} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
        </fieldset>
      </section>
      <section className="workspace-create-section" aria-labelledby="create-section-appearance">
        <h3 id="create-section-appearance">Apparence</h3>
        <fieldset disabled={pending}>
          <legend className="sr-only">Apparence</legend>
          <Field name="name" error={fieldErrors.name} onFeedback={updateFeedback} label="Nom de l’entreprise" maxLength={100} autoComplete="organization" required invalidMessage="Saisissez le nom de l’entreprise." />
          <Field name="logoUrl" error={fieldErrors.logoUrl} onFeedback={updateFeedback} label="Adresse du logo (facultatif)" help="Une URL HTTPS ou un chemin dans l’espace, par exemple /gaia.svg."
            invalidMessage="Le logo est limité à 2 048 caractères." maxLength={2048} autoComplete="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          <TextField id="workspace-create-color" className="gaia-text-field" name="color" defaultValue={gaiaNavy} onChange={setColorDraft} isRequired pattern="#[0-9A-Fa-f]{6}"
            validationBehavior="aria" isInvalid={Boolean(fieldErrors.color)}>
            <Label className="gaia-label">Couleur des actions</Label>
            <div className="workspace-create-color-row">
              <Input className="gaia-input workspace-create-color-input" required maxLength={7} autoComplete="off" spellCheck={false}
                onInvalid={event => {
                  event.preventDefault();
                  updateFeedback('color', event.currentTarget, 'Utilisez le format #RRGGBB.');
                  const control = event.currentTarget;
                  if (control.form?.querySelector('input:invalid') === control) control.focus();
                }}
                onInput={event => {
                  setColorDraft(event.currentTarget.value);
                  if (fieldErrors.color) updateFeedback('color', event.currentTarget, event.currentTarget.validity.valid ? undefined : 'Utilisez le format #RRGGBB.');
                }} />
              {/* The colour as it is written: the swatch takes it as its accent, uncorrected. */}
              <span className="workspace-create-color-swatch" style={{ '--gaia-accent': swatchColor } as CSSProperties} aria-hidden="true" />
            </div>
            <FieldFeedback reserveLine description="Au format #RRGGBB, par exemple #263E6C." error={fieldErrors.color} />
          </TextField>
        </fieldset>
      </section>
      <section className="workspace-create-section" aria-labelledby="create-section-admin">
        <h3 id="create-section-admin">Premier administrateur</h3>
        <fieldset disabled={pending}>
          <legend className="sr-only">Premier administrateur</legend>
          <Field name="email" error={fieldErrors.email} onFeedback={updateFeedback} label="Adresse e-mail" help="Vous lui transmettrez le lien d’invitation après le déploiement."
            invalidMessage="Saisissez une adresse e-mail valide."
            type="email" autoComplete="off" maxLength={254} autoCorrect="off" spellCheck={false} required />
        </fieldset>
      </section>
      <div className="provider-form-actions">
        <ActionButton type="submit" variant="primary" isPending={pending} pendingLabel="Création en cours…">Créer l’espace</ActionButton>
        <ActionLink href="/" variant="secondary">Annuler</ActionLink>
      </div>
    </form>
  );
}
