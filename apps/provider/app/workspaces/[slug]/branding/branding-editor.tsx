'use client';

import type { Branding } from '@gaia/provisioning';
import { brandingTheme, SubmitButton } from '@gaia/ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';

type BrandingResult = { branding: Branding; confirmed: boolean };

type Operation = 'load' | 'verify' | 'save';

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

const readError = 'Impossible de charger l’apparence de l’espace. Réessayez dans quelques instants.';
const saveError = 'Impossible de confirmer l’enregistrement. Vérifiez l’apparence avant de réessayer.';
const confirmation = 'L’apparence affichée est confirmée.';

async function readSaved(action: string, csrf: string): Promise<BrandingResult> {
  const response = await post(`${action}/verify`, new URLSearchParams({ csrf }), readError);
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
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const initial = useRef<Promise<BrandingResult> | null>(null);
  const errorSummary = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    // Reuse the same read when React replays the mount effect in development.
    const result = initial.current ??= readSaved(action, csrf);
    let active = true;
    void result.then((value) => {
      if (active) {
        setSaved(value);
        if (verifying && value.confirmed) setFeedback(confirmation);
      }
    }, (failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : readError);
    }).finally(() => {
      if (active) setPending(null);
    });
    return () => { active = false; };
  }, [action, csrf, verifying]);

  useEffect(() => {
    if (error) errorSummary.current?.focus();
  }, [error]);

  async function verify() {
    if (pending) return;
    setPending('verify');
    setError('');
    setFeedback('');
    try {
      const value = await readSaved(action, csrf);
      setSaved(value);
      setRevision((previous) => previous + 1);
      if (value.confirmed) setFeedback(confirmation);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : readError);
    } finally {
      setPending(null);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const body = new URLSearchParams({
      csrf,
      name: String(fields.get('name') ?? ''),
      logoUrl: String(fields.get('logoUrl') ?? ''),
      color: String(fields.get('color') ?? ''),
    });
    setPending('save');
    setError('');
    setFeedback('');
    try {
      await post(action, body, saveError);
      window.location.assign(back);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : saveError);
      setPending(null);
    }
  }

  return (
    <>
      <div className="branding-feedback" role="status">
        {pending === 'load' ? 'Chargement de l’apparence…' : pending === 'verify' ? 'Vérification de l’apparence…' : feedback}
        {saved && !saved.confirmed && !pending && !feedback &&
          'La dernière modification n’est pas confirmée. L’aperçu montre les valeurs renvoyées par l’espace.'}
      </div>
      {error && <p ref={errorSummary} className="branding-feedback" role="alert" tabIndex={-1}>{error}</p>}
      {saved && (
        <div className="branding-editor">
          <form className="gaia-form" action={action} method="post" onSubmit={save} aria-labelledby="branding-edit-title" key={revision}>
            <h2 id="branding-edit-title">Réglages de l’espace</h2>
            <p className="branding-note">Ces réglages s’appliquent uniquement à l’espace « {slug} ». L’aperçu ne change pas tant que les modifications ne sont pas enregistrées.</p>
            <input type="hidden" name="csrf" value={csrf} />
            <fieldset disabled={Boolean(pending)}>
              <legend className="sr-only">Nom, logo et couleur</legend>
              <div className="text-field">
                <label className="label" htmlFor="branding-name">Nom affiché</label>
                <input className="input" id="branding-name" name="name" defaultValue={saved.branding.name} required maxLength={100} />
              </div>
              <div className="text-field">
                <label className="label" htmlFor="branding-logo">Adresse du logo <span className="branding-note">(facultatif)</span></label>
                <input className="input" id="branding-logo" name="logoUrl" defaultValue={saved.branding.logoUrl} maxLength={2048}
                  inputMode="url" spellCheck={false} autoCapitalize="none" autoCorrect="off" aria-describedby="branding-logo-help" />
                <p id="branding-logo-help" className="description">Une URL HTTPS ou un chemin dans l’espace, comme /logo.svg.</p>
              </div>
              <div className="text-field">
                <label className="label" htmlFor="branding-color">Couleur des actions</label>
                <input className="input" id="branding-color" name="color" defaultValue={saved.branding.color} required maxLength={7}
                  pattern="#[a-fA-F0-9]{6}" spellCheck={false} autoCapitalize="none" autoCorrect="off" aria-describedby="branding-color-help" />
                <p id="branding-color-help" className="description">Au format #RRGGBB, par exemple #263E6C.</p>
              </div>
              <div className="provider-form-actions">
                <SubmitButton pending={pending === 'save'} label="Enregistrer l’apparence" pendingLabel="Enregistrement…" />
              </div>
            </fieldset>
          </form>
          <BrandingPreview branding={saved.branding} />
        </div>
      )}
      <div className="branding-verify">
        <button type="button" className="provider-control provider-control-outline" aria-disabled={Boolean(pending)} onClick={verify}>
          {saved ? 'Vérifier l’apparence' : 'Recharger l’apparence'}
        </button>
        {saved && <p className="branding-note">La vérification recharge les valeurs enregistrées sans les modifier.</p>}
      </div>
    </>
  );
}
