'use client';

import { brandingFieldsInput, type Branding, type BrandingFields } from '@gaia/provisioning';
import { logoMediaType, logoReading, logoSizeLimit, type LogoCorrection, type LogoReading } from '@gaia/provisioning/logo';
import {
  ActionButton, ActionToast, FieldFeedback, GaiaInfoButton, GaiaLogoField, GaiaSkeleton, Input, Label, Notice, Pictogram, RefreshButton, TextField,
  brandingTheme, type GaiaLogoFile,
} from '@gaia/ui';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { flushSync } from 'react-dom';

type BrandingResult = { branding: Branding; confirmed: boolean };

type Operation = 'load' | 'verify' | 'save';
type Feedback = { title: string; description?: string; error?: boolean };

type FieldName = keyof BrandingFields;
type FieldErrors = Partial<Record<FieldName, string>>;

// A logo as the page holds it until the apparence is saved (#232): none, the one the espace holds (by its
// hash), or a file chosen and kept by the console (by its id). A logo also carries what Gaia does with it
// when it is too clear (#233), measured here as soon as the file is chosen.
type LogoChoice =
  | { kind: 'none' }
  | { kind: 'kept'; file: GaiaLogoFile; sha256: string; reading: LogoReading }
  | { kind: 'uploaded'; file: GaiaLogoFile; id: string; reading: LogoReading };
type LogoSlot = { choice: LogoChoice; uploading?: string; error?: string };
type LogoKey = 'logo' | 'lightLogo';

const formatError = 'Ce fichier n’est pas une image SVG ou PNG.';
const sizeError = 'Le fichier dépasse 1 Mo.';
const readable: LogoReading = { correction: 'none' };

function readFields(form: HTMLFormElement): BrandingFields {
  const data = new FormData(form);
  return {
    name: String(data.get('name') ?? ''),
    color: String(data.get('color') ?? ''),
  };
}

function validateFields(fields: BrandingFields): FieldErrors {
  const result = brandingFieldsInput.safeParse(fields);
  if (result.success) return {};
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (field === 'name') errors.name ??= fields.name.trim() ? issue.message : 'Saisissez le nom affiché.';
    if (field === 'color') errors.color ??= issue.message;
  }
  return errors;
}

// The logos the espace holds, as the page shows them: their thumbnails come through the console, whose pages
// show only images of their own origin.
function savedLogos(action: string, branding: Branding): Record<LogoKey, LogoSlot> {
  const kept = (variant: 'logo' | 'light-logo', logo: Branding['lightLogo'], reading: LogoReading): LogoSlot => ({
    choice: logo ? {
      kind: 'kept', sha256: logo.sha256, reading,
      file: { src: `${action}/logos/${variant}?v=${logo.sha256.slice(0, 16)}`, name: logo.name, type: logo.type, size: logo.size },
    } : { kind: 'none' },
  });
  const { logo } = branding;
  const reading: LogoReading = logo?.correction === 'darken' && logo.displayColor
    ? { correction: 'darken', displayColor: logo.displayColor }
    : { correction: logo?.correction === 'darken' ? 'none' : logo?.correction ?? 'none' } as LogoReading;
  return { logo: kept('logo', logo, reading), lightLogo: kept('light-logo', branding.lightLogo, readable) };
}

// What the field sends for a logo: none, the one to keep, or the file chosen.
function logoValue(choice: LogoChoice) {
  return choice.kind === 'none' ? '' : choice.kind === 'kept' ? `keep:${choice.sha256}` : `upload:${choice.id}`;
}

// The logo drawn in a small image nobody sees, the size it has in the application, then measured (#233).
async function measureLogo(src: string): Promise<LogoReading> {
  const image = new Image();
  image.src = src;
  await image.decode();
  const ratio = (image.naturalWidth || 300) / (image.naturalHeight || 150);
  const height = 132;
  const width = Math.max(1, Math.min(600, Math.round(height * ratio)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Mesure impossible.');
  context.drawImage(image, 0, 0, width, height);
  return logoReading(context.getImageData(0, 0, width, height));
}

// What Gaia does with a logo too clear for the light backgrounds of the application, said under it (#233).
function LogoAnalysis({ reading }: { reading: LogoReading }) {
  if (reading.correction === 'none') return null;
  return (
    <p className="gaia-logo-analysis"><Pictogram name="info" /><span>
      {reading.correction === 'primary' && 'Ce logo est blanc : il ne se verrait pas sur les fonds clairs. Comme il n’a qu’une couleur, Gaia l’affiche à la couleur des actions.'}
      {reading.correction === 'darken' && <>Un peu trop clair pour nos fonds : Gaia l’affiche un peu plus soutenu, en{' '}
        <span className="gaia-logo-swatch" style={{ '--swatch': reading.displayColor } as CSSProperties} aria-hidden="true" />{reading.displayColor}.</>}
      {reading.correction === 'plate' && 'Ce logo est trop clair pour les fonds clairs : Gaia le pose sur une plaque à la couleur des actions. Ajoutez un logo pour fond clair pour l’éviter.'}
    </span></p>
  );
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

function BrandingPreview({ branding }: { branding: Branding }) {
  return (
    <section className="branding-preview" aria-labelledby="branding-preview-title">
      <h3 id="branding-preview-title">Aperçu de l’apparence enregistrée</h3>
      <div className="branding-sample" style={brandingTheme(branding.color)}>
        <p className="branding-sample-name">{branding.name}</p>
        <div className="branding-sample-panel gaia-preview-panel">
          <p>Connexion</p>
          <span className="branding-sample-action">Continuer</span>
        </div>
      </div>
    </section>
  );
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

export function BrandingEditor({ slug, csrf, verifying }: { slug: string; csrf: string; verifying: boolean }) {
  const action = `/api/workspaces/${encodeURIComponent(slug)}/branding`;
  const [saved, setSaved] = useState<BrandingResult>();
  const [revision, setRevision] = useState(0);
  const [colorDraft, setColorDraft] = useState('');
  const [pending, setPending] = useState<Operation | null>('load');
  const [feedback, setFeedback] = useState<Feedback>();
  // Why the apparence could not be read when none is shown: said once, in the box that offers to read it
  // again, without a notification.
  const [readFailure, setReadFailure] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [logos, setLogos] = useState<Record<LogoKey, LogoSlot>>({ logo: { choice: { kind: 'none' } }, lightLogo: { choice: { kind: 'none' } } });
  // The logos as the save reads them, and the files still on their way, which the save waits for.
  const logosNow = useRef(logos);
  const uploads = useRef(new Set<Promise<void>>());
  const submitting = useRef(false);

  function changeLogos(next: (previous: Record<LogoKey, LogoSlot>) => Record<LogoKey, LogoSlot>) {
    logosNow.current = next(logosNow.current);
    setLogos(logosNow.current);
  }
  function changeLogo(key: LogoKey, slot: (previous: LogoSlot) => LogoSlot) {
    changeLogos(previous => ({ ...previous, [key]: slot(previous[key]) }));
  }
  function showSaved(value: BrandingResult) {
    setSaved(value);
    setColorDraft(value.branding.color);
    changeLogos(() => savedLogos(action, value.branding));
  }

  // A file chosen or dropped: checked here for its size and its first bytes, sent to the console, which checks
  // it again and keeps it, then measured. Refused, it says why under the field, and the previous logo stays.
  function chooseLogo(key: LogoKey, file: File) {
    const upload = (async () => {
      changeLogo(key, slot => ({ choice: slot.choice, uploading: file.name }));
      const refuse = (error: string) => changeLogo(key, slot => ({ choice: slot.choice, error }));
      if (file.size > logoSizeLimit) return refuse(sizeError);
      if (!logoMediaType(new Uint8Array(await file.slice(0, 64 * 1024).arrayBuffer()))) return refuse(formatError);
      try {
        const response = await fetch(`${action}/logos`, {
          method: 'POST', body: file,
          headers: { 'content-type': 'application/octet-stream', 'x-gaia-csrf': csrf, 'x-gaia-file-name': encodeURIComponent(file.name) },
        });
        if (response.status === 400) return refuse(await response.text() || formatError);
        if (response.status === 401 || response.status === 403) return refuse('La session n’est plus valide. Retournez à la console avant de réessayer.');
        if (!response.ok) return refuse('Envoi du fichier impossible. Réessayez dans quelques instants.');
        const staged = await response.json() as { id: string; name: string; type: GaiaLogoFile['type']; size: number };
        const src = `${action}/logos/${staged.id}`;
        // A file that does not draw is no image, whatever its first bytes say.
        const reading = await measureLogo(src).catch(() => undefined);
        if (!reading) return refuse(formatError);
        changeLogo(key, () => ({
          choice: { kind: 'uploaded', id: staged.id, file: { src, name: staged.name, type: staged.type, size: staged.size }, reading: key === 'logo' ? reading : readable },
        }));
      } catch {
        refuse('Envoi du fichier impossible. Réessayez dans quelques instants.');
      }
    })();
    uploads.current.add(upload);
    void upload.finally(() => uploads.current.delete(upload));
  }
  const initial = useRef<Promise<BrandingResult> | null>(null);

  useEffect(() => {
    // Reuse the same read when React replays the mount effect in development.
    const result = initial.current ??= readSaved(action, csrf);
    let active = true;
    void result.then((value) => {
      if (active) {
        showSaved(value);
        if (!value.confirmed) setFeedback(unconfirmed);
        else if (verifying) setFeedback(confirmation);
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
      showSaved(value);
      setReadFailure(undefined);
      setRevision((previous) => previous + 1);
      setFieldErrors({});
      setFeedback(value.confirmed ? confirmation : unconfirmed);
    } catch (failure) {
      if (saved) setFeedback(failureFeedback(failure, readError));
      else setReadFailure(failureMessage(failure, readError));
    } finally {
      submitting.current = false;
      setPending(null);
    }
  }

  function revalidate(event: FormEvent<HTMLFormElement>) {
    if (!(event.target instanceof HTMLInputElement)) return;
    const field = event.target.name;
    if (field !== 'name' && field !== 'color') return;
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
      await Promise.allSettled([...uploads.current]);
      const { logo, lightLogo } = logosNow.current;
      const reading = logo.choice.kind === 'uploaded' ? logo.choice.reading : undefined;
      const body = new URLSearchParams({
        csrf, ...fields, logo: logoValue(logo.choice), lightLogo: logoValue(lightLogo.choice),
        ...(reading && { logoCorrection: reading.correction }),
        ...(reading?.correction === 'darken' && { logoDisplayColor: reading.displayColor }),
      });
      await post(action, body, saveError.description);
      // Confirmed by the espace: when its values cannot be read back, the page keeps the ones just sent.
      const value = await readSaved(action, csrf).catch(() => undefined);
      if (value) showSaved(value);
      setRevision((previous) => previous + 1);
      setFeedback(!value || value.confirmed ? savedToast : unconfirmed);
    } catch (failure) {
      setFeedback(failureFeedback(failure, saveError));
    } finally {
      submitting.current = false;
      setPending(null);
    }
  }

  const swatchColor = /^#[0-9a-fA-F]{6}$/.test(colorDraft) ? colorDraft : (saved?.branding.color ?? '#263e6c');
  const logoReadingNow = logos.logo.choice.kind === 'none' ? readable : logos.logo.choice.reading;
  const logoField = (key: LogoKey, label: string) => {
    const slot = logos[key];
    const file = slot.choice.kind === 'none' ? null : slot.choice.file;
    return (
      <GaiaLogoField label={label} file={file} uploading={slot.uploading} error={slot.error} isDisabled={Boolean(pending)}
        onSelect={(chosen) => chooseLogo(key, chosen)} onRemove={() => changeLogo(key, () => ({ choice: { kind: 'none' } }))}
        note={key === 'lightLogo' && file && logoReadingNow.correction !== 'none' ? 'Affiché à la place du logo, qui est trop clair.' : undefined}>
        {key === 'logo' && <LogoAnalysis reading={logoReadingNow} />}
      </GaiaLogoField>
    );
  };

  return (
    <>
      <ActionToast {...feedback} onDismiss={() => setFeedback(undefined)} />
      {pending === 'load' && !saved ? (
        <BrandingLoadingSkeleton />
      ) : saved ? (
        <div className="branding-editor">
          <form className="gaia-form" action={action} method="post" noValidate onSubmit={save} onChange={revalidate} aria-labelledby="branding-edit-title">
            <div className="gaia-heading-info">
              <h3 id="branding-edit-title">Réglages de l’espace</h3>
              <GaiaInfoButton label="Informations sur les réglages de l’espace">
                <p>Ces réglages s’appliquent uniquement à l’espace « {slug} ». L’aperçu ne change pas tant que les modifications ne sont pas enregistrées.</p>
              </GaiaInfoButton>
            </div>
            <input type="hidden" name="csrf" value={csrf} />
            {/* Only the fields start again from the values read back: the buttons stay, and keep the focus. */}
            <fieldset disabled={Boolean(pending)} key={revision}>
              <legend className="sr-only">Nom, logo et couleur</legend>
              <TextField className="gaia-text-field" name="name" defaultValue={saved.branding.name} isRequired validationBehavior="aria" isInvalid={Boolean(fieldErrors.name)}>
                <Label className="gaia-label">Nom affiché</Label>
                <Input className="gaia-input" maxLength={100} autoComplete="organization" />
                <FieldFeedback reserveLine error={fieldErrors.name} />
              </TextField>
              {logoField('logo', 'Logo')}
              {logoField('lightLogo', 'Logo pour fond clair')}
              <TextField className="gaia-text-field" name="color" defaultValue={saved.branding.color} onChange={setColorDraft} isRequired pattern="#[a-fA-F0-9]{6}" validationBehavior="aria" isInvalid={Boolean(fieldErrors.color)}>
                <Label className="gaia-label">Couleur des actions</Label>
                <div className="branding-color-row">
                  <Input className="gaia-input branding-color-input" maxLength={7} autoComplete="off" spellCheck={false} autoCapitalize="none" autoCorrect="off" />
                  {/* The colour as it is written: the swatch takes it as its accent, uncorrected. The preview
                      shows the one the screens paint. */}
                  <span className="branding-color-swatch" style={{ '--gaia-accent': swatchColor } as CSSProperties} aria-hidden="true" />
                </div>
                <FieldFeedback reserveLine description="Au format #RRGGBB, par exemple #263E6C." error={fieldErrors.color} />
              </TextField>
            </fieldset>
            <div className="provider-form-actions">
              <ActionButton type="submit" variant="primary" isDisabled={pending === 'verify'}
                isPending={pending === 'save'} pendingLabel="Enregistrement…">Enregistrer l’apparence</ActionButton>
              <RefreshButton aria-label="Vérifier l’apparence" isDisabled={pending === 'save'} isPending={pending === 'verify'} onPress={verify} />
              <GaiaInfoButton label="Informations sur la vérification de l’apparence">
                <p>La vérification recharge les valeurs enregistrées sans les modifier.</p>
              </GaiaInfoButton>
            </div>
          </form>
          <BrandingPreview branding={saved.branding} />
        </div>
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
