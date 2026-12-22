'use client';

import { brandingFieldsInput, type Branding } from '@gaia/provisioning';
import { gaiaNavy } from '@gaia/provisioning/appearance';
import {
  ActionButton, ActionToast, FieldFeedback, GaiaBrandingPreview, GaiaInfoButton, GaiaSkeleton, Input, Label, Notice, TextField,
} from '@gaia/ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import {
  BrandingFields, brandingFormValues, changedFrom, newBranding, previewOf, savedBranding, useBrandingDraft, type BrandingDraftValues,
} from '../../branding-fields';

type BrandingResult = { branding: Branding; confirmed: boolean };

type Operation = 'load' | 'verify' | 'save';
type Feedback = { title: string; description?: string; error?: boolean };

type FieldName = 'name' | 'color';
type FieldErrors = Partial<Record<FieldName, string>>;

// The apparence the page holds as saved: what the espace answered, or what was just sent when its answer could
// not be read back. The fields are « modifiés » while they differ from it.
type Baseline = { name: string; values: BrandingDraftValues };

function validateFields(name: string, color: string): FieldErrors {
  const result = brandingFieldsInput.safeParse({ name, color });
  if (result.success) return {};
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (field === 'name') errors.name ??= name.trim() ? issue.message : 'Saisissez le nom affiché.';
    if (field === 'color') errors.color ??= issue.message;
  }
  return errors;
}

// A request the console refused: nothing reached the espace. Any other failure leaves the outcome unknown.
class Refused extends Error {}

async function post(action: string, body: URLSearchParams, fallback: string) {
  const response = await fetch(action, { method: 'POST', body }).catch(() => { throw new Error(fallback); });
  if (response.ok) return response;
  if (response.status === 400) {
    const message = await response.text();
    if (message) throw new Refused(message);
  }
  if (response.status === 401 || response.status === 403) {
    throw new Refused('La session n’est plus valide. Retournez à la console avant de réessayer.');
  }
  throw new Error(fallback);
}

const readError = { title: 'Chargement de l’apparence impossible', description: 'Réessayez dans quelques instants.', error: true };
const saveError = { title: 'Enregistrement non confirmé', description: 'Vérifiez l’apparence avant de réessayer.', error: true };
const refusedError = { title: 'Enregistrement refusé', error: true };
const confirmation = { title: 'Apparence confirmée' };
const savedToast = { title: 'Apparence enregistrée.' };
const unconfirmed = { title: 'Modification non confirmée', description: 'L’aperçu montre les valeurs renvoyées par l’espace.', error: true };

function failureMessage(failure: unknown, fallback: Feedback) {
  return failure instanceof Error ? failure.message : fallback.description;
}

function failureFeedback(failure: unknown, fallback: Feedback): Feedback {
  return { ...fallback, description: failureMessage(failure, fallback) };
}

async function readSaved(action: string, csrf: string): Promise<BrandingResult> {
  const response = await post(`${action}/verify`, new URLSearchParams({ csrf }), readError.description);
  return response.json();
}

function BrandingLoadingSkeleton() {
  return (
    <div className="branding-editor branding-skeleton" role="status" aria-busy="true" aria-label="Chargement de l’apparence…">
      <div className="branding-skeleton-column" aria-hidden="true">
        <GaiaSkeleton className="branding-skeleton-heading" />
        <GaiaSkeleton className="branding-skeleton-field" />
        <GaiaSkeleton className="branding-skeleton-field" />
        <GaiaSkeleton className="branding-skeleton-field" />
        <GaiaSkeleton className="branding-skeleton-button" />
      </div>
      <div className="branding-skeleton-column" aria-hidden="true">
        <GaiaSkeleton className="branding-skeleton-heading" />
        <GaiaSkeleton className="branding-skeleton-preview" />
      </div>
    </div>
  );
}

/**
 * The page Apparence of an espace (#235, #236): its fields, and beside them, or under them on a phone, the preview
 * of the apparence as they are. Nothing reaches the espace before « Enregistrer l’apparence »; « Annuler les
 * modifications » comes back to what it holds. « Vérifier l’apparence » shows only while a change is not confirmed.
 */
export function BrandingEditor({ slug, csrf, verifying }: { slug: string; csrf: string; verifying: boolean }) {
  const action = `/api/workspaces/${encodeURIComponent(slug)}/branding`;
  const logosAction = `${action}/logos`;
  const [baseline, setBaseline] = useState<Baseline>();
  const [name, setName] = useState('');
  const draft = useBrandingDraft({ logosAction, csrf, initial: newBranding });
  const [pending, setPending] = useState<Operation | null>('load');
  const [feedback, setFeedback] = useState<Feedback>();
  // A change the espace has not confirmed: « Vérifier l’apparence » reads what it holds.
  const [toVerify, setToVerify] = useState(false);
  // Why the apparence could not be read when none is shown: said once, in the box that offers to read it
  // again, without a notification.
  const [readFailure, setReadFailure] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  // An apparence read that the page cannot show (an answer of another shape) is no refusal to explain in the
  // box: the page fails, and the console says it is unavailable (app/error.tsx).
  const [broken, setBroken] = useState<{ error: unknown }>();
  const submitting = useRef(false);
  const saveButton = useRef<HTMLButtonElement>(null);
  const verifyButton = useRef<HTMLButtonElement>(null);

  function showSaved(value: BrandingResult) {
    const values = savedBranding(logosAction, value.branding);
    setBaseline({ name: value.branding.name, values });
    setName(value.branding.name);
    draft.reset(values);
    setFieldErrors({});
  }

  const initial = useRef<Promise<BrandingResult> | null>(null);

  useEffect(() => {
    // Reuse the same read when React replays the mount effect in development.
    const result = initial.current ??= readSaved(action, csrf);
    let active = true;
    void result.then((value) => {
      if (active) {
        try {
          showSaved(value);
        } catch (error) {
          setBroken({ error });
          return;
        }
        if (!value.confirmed) {
          setFeedback(unconfirmed);
          setToVerify(true);
        } else if (verifying) setFeedback(confirmation);
      }
    }, (failure: unknown) => {
      if (active) setReadFailure(failureMessage(failure, readError));
    }).finally(() => {
      if (active) setPending(null);
    });
    return () => { active = false; };
  }, [action, csrf, verifying]);

  async function verify() {
    if (pending || submitting.current) return;
    submitting.current = true;
    setPending('verify');
    setFeedback(undefined);
    try {
      const value = await readSaved(action, csrf);
      try {
        showSaved(value);
      } catch (error) {
        setBroken({ error });
        return;
      }
      setReadFailure(undefined);
      setToVerify(!value.confirmed);
      setFeedback(value.confirmed ? confirmation : unconfirmed);
    } catch (failure) {
      if (baseline) setFeedback(failureFeedback(failure, readError));
      else setReadFailure(failureMessage(failure, readError));
    } finally {
      submitting.current = false;
      const focused = verifyButton.current !== null && verifyButton.current === document.activeElement;
      flushSync(() => setPending(null));
      // Confirmed, the change leaves nothing to check: « Vérifier l’apparence » leaves, and the focus goes to
      // « Enregistrer l’apparence ».
      if (focused && !verifyButton.current) saveButton.current?.focus();
    }
  }

  function changeName(value: string) {
    setName(value);
    if (fieldErrors.name) setFieldErrors(previous => ({ ...previous, name: validateFields(value, draft.values.color).name }));
  }
  function changeColor(value: string) {
    draft.setColor(value);
    if (fieldErrors.color) setFieldErrors(previous => ({ ...previous, color: validateFields(name, value).color }));
  }

  // Back to what the espace holds; the button leaves, and the focus goes to « Enregistrer l’apparence ».
  function cancel() {
    if (!baseline) return;
    flushSync(() => {
      setName(baseline.name);
      draft.reset(baseline.values);
      setFieldErrors({});
    });
    saveButton.current?.focus();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || submitting.current) return;
    const form = event.currentTarget;
    const errors = validateFields(name, draft.values.color);
    const firstInvalid = (['name', 'color'] as const).find(field => errors[field]);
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
    setPending('save');
    setFeedback(undefined);
    try {
      // A file still on its way is waited for: the apparence goes with it.
      const values = await draft.settled();
      await post(action, new URLSearchParams({ csrf, name, ...brandingFormValues(values) }), saveError.description);
      // Confirmed by the espace: when its values cannot be read back, the page keeps the ones just sent.
      const value = await readSaved(action, csrf).catch(() => undefined);
      if (value) showSaved(value);
      else setBaseline({ name, values });
      setToVerify(Boolean(value && !value.confirmed));
      setFeedback(!value || value.confirmed ? savedToast : unconfirmed);
    } catch (failure) {
      // Refused, the espace holds what it held, and a change still to check stays so; otherwise it may hold the
      // change, which « Vérifier l’apparence » reads.
      const refused = failure instanceof Refused;
      setFeedback(refused ? { ...refusedError, description: failure.message } : saveError);
      if (!refused) setToVerify(true);
    } finally {
      submitting.current = false;
      setPending(null);
    }
  }

  const changed = baseline !== undefined && (name !== baseline.name || changedFrom(draft.values, baseline.values));
  const shownColor = baseline && /^#[0-9a-f]{6}$/i.test(baseline.values.color) ? baseline.values.color : gaiaNavy;
  if (broken) throw broken.error;

  return (
    <>
      <ActionToast {...feedback} onDismiss={() => setFeedback(undefined)} />
      {pending === 'load' && !baseline ? (
        <BrandingLoadingSkeleton />
      ) : baseline ? (
        <form className="gaia-form branding-editor" action={action} method="post" noValidate onSubmit={save} aria-labelledby="branding-edit-title">
          <div className="gaia-heading-info branding-heading">
            <h3 id="branding-edit-title">Réglages de l’espace</h3>
            <GaiaInfoButton label="Informations sur les réglages de l’espace">
              <p>Ces réglages s’appliquent uniquement à l’espace «&nbsp;{slug}&nbsp;». L’aperçu suit vos modifications&nbsp;; l’espace ne change qu’après l’enregistrement.</p>
            </GaiaInfoButton>
          </div>
          <input type="hidden" name="csrf" value={csrf} />
          <fieldset className="branding-fields" disabled={Boolean(pending)}>
            <legend className="sr-only">Nom, logo et couleur</legend>
            <TextField className="gaia-text-field" name="name" value={name} onChange={changeName} isRequired validationBehavior="aria" isInvalid={Boolean(fieldErrors.name)}>
              <Label className="gaia-label">Nom affiché</Label>
              <Input className="gaia-input" maxLength={100} autoComplete="organization" />
              <FieldFeedback reserveLine error={fieldErrors.name} />
            </TextField>
            <BrandingFields draft={{ ...draft, setColor: changeColor }} colorError={fieldErrors.color} isDisabled={Boolean(pending)} />
          </fieldset>
          {/* Between the fields and the buttons on a phone, beside the fields on a computer: it takes no focus. */}
          <GaiaBrandingPreview branding={previewOf(name, draft.values, shownColor)} />
          <div className="provider-form-actions branding-actions">
            <ActionButton ref={saveButton} type="submit" variant="primary" isDisabled={pending === 'verify'}
              isPending={pending === 'save'} pendingLabel="Enregistrement…">Enregistrer l’apparence</ActionButton>
            {changed && (
              <ActionButton variant="ghost" isDisabled={Boolean(pending)} onPress={cancel}>Annuler les modifications</ActionButton>
            )}
            {toVerify && (
              <ActionButton ref={verifyButton} variant="secondary" isDisabled={pending === 'save'} isPending={pending === 'verify'} onPress={verify}>
                Vérifier l’apparence
              </ActionButton>
            )}
          </div>
        </form>
      ) : (
        <div className="provider-read-failure">
          <Notice error>{readFailure ?? readError.description}</Notice>
          <ActionButton type="button" variant="secondary" isPending={pending === 'verify'} onPress={verify}>
            Recharger l’apparence
          </ActionButton>
        </div>
      )}
    </>
  );
}
