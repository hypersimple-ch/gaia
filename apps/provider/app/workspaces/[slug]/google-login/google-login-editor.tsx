'use client';

import { ActionButton, GaiaModal, Notice } from '@gaia/ui';
import { useState } from 'react';
import type { GoogleLoginSetting } from '../../../../src/workspaces';

export function GoogleLoginEditor({ slug, name, csrf, initialSetting, brokerConfigured }: {
  slug: string; name: string; csrf: string; initialSetting?: GoogleLoginSetting; brokerConfigured: boolean;
}) {
  const [setting, setSetting] = useState(initialSetting);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function change(google: boolean) {
    if (!setting || pending || (google && !brokerConfigured)) return;
    setPending(true);
    setError('');
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/google-login`, {
        method: 'POST', body: new URLSearchParams({ csrf, google: String(google), revision: String(setting.revision) }),
      });
      if (response.status === 401) { window.location.assign('/connexion'); return; }
      if (!response.ok) throw new Error(await response.text() || 'Modification non confirmée.');
      const applied: GoogleLoginSetting = await response.json();
      if (applied.google !== google || applied.revision !== setting.revision + 1) throw new Error('Modification non confirmée.');
      setSetting(applied);
    } catch {
      setSetting(undefined);
      setError('Impossible de confirmer la modification. Actualisez la page avant de réessayer.');
    } finally {
      setPending(false);
      setConfirmDisable(false);
    }
  }

  return <section className="gaia-form" aria-label="Réglage de la connexion Google">
    <p aria-live="polite">Connexion Google : <strong>{setting ? setting.google ? brokerConfigured ? 'Activée' : 'Indisponible' : 'Désactivée' : 'État indisponible'}</strong></p>
    {!brokerConfigured && <p className="branding-note">La connexion Google n’est pas configurée chez le fournisseur.</p>}
    {error && <Notice error>{error}</Notice>}
    {setting ? <div className="provider-form-actions">
      <ActionButton variant="primary" isPending={pending && !confirmDisable} isDisabled={!setting.google && !brokerConfigured}
        onPress={() => setting.google ? setConfirmDisable(true) : void change(true)}>
        {setting.google ? 'Désactiver la connexion Google' : 'Activer la connexion Google'}
      </ActionButton>
    </div> : <div className="provider-form-actions">
      {!error && <p>Actualisez la page pour réessayer.</p>}
      <ActionButton onPress={() => window.location.reload()}>Actualiser</ActionButton>
    </div>}
    {confirmDisable && <GaiaModal title="Désactiver la connexion Google ?" subject={name}
      description="Les membres qui se connectent exclusivement avec Google ne pourront plus se reconnecter tant que cette méthode sera désactivée. Les sessions déjà ouvertes restent actives."
      onClose={() => setConfirmDisable(false)} isPending={pending}
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => setConfirmDisable(false) },
        { id: 'disable', label: 'Désactiver', variant: 'primary', isPending: pending, pendingLabel: 'Désactivation…', onPress: () => void change(false) },
      ]}>{null}</GaiaModal>}
  </section>;
}
