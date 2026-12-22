'use client';

import { ActionButton, ActionToast, GaiaModal, Notice } from '@gaia/ui';
import { useEffect, useState } from 'react';
import { settingAfterRead, type GoogleLoginSetting } from '../../../../src/google-login-setting';
import { useAccessRefresh } from './access-refresh';

// The Google login of an espace. The page is read again from the one ⟳ of the tab (#354): none here. Without a
// state read in the espace, after a read that failed or a change that was not confirmed, « État indisponible »
// and « Réessayer » take the place of the button; the focus follows what replaces the control it was on, as in
// the tab Fonctionnalités.
export function GoogleLoginEditor({ slug, name, csrf, initialSetting, brokerConfigured }: {
  slug: string; name: string; csrf: string; initialSetting?: GoogleLoginSetting; brokerConfigured: boolean;
}) {
  const { refreshing, refresh, changing, setChanging } = useAccessRefresh();
  const [setting, setSetting] = useState(initialSetting);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [error, setError] = useState<string>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [retried, setRetried] = useState(false);
  const [lastRead, setLastRead] = useState(initialSetting);
  if (initialSetting !== lastRead) {
    setLastRead(initialSetting);
    // A read older than a change the espace confirmed does not put the old state back.
    setSetting(settingAfterRead(setting, initialSetting));
    if (initialSetting) {
      setUnconfirmed(false);
      setError(undefined);
    }
  }
  // The button back after « Réessayer » has taken the focus: a later read, asked from the ⟳, leaves it where it is.
  useEffect(() => {
    if (retried && setting) setRetried(false);
  }, [retried, setting]);

  async function change(google: boolean) {
    if (!setting || changing || refreshing || (google && !brokerConfigured)) return;
    setChanging(true);
    setError(undefined);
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
      // What the espace holds is no longer known: nothing is shown as its state until it is read again.
      setSetting(undefined);
      setUnconfirmed(true);
      setError('Impossible de confirmer la modification. Actualisez la page avant de réessayer.');
    } finally {
      setChanging(false);
      setConfirmDisable(false);
    }
  }

  return <section className="gaia-form provider-prose" aria-label="Réglage de la connexion Google">
    {setting ? (
      <p aria-live="polite">Connexion Google&nbsp;: <strong>{setting.google ? brokerConfigured ? 'Activée' : 'Indisponible' : 'Désactivée'}</strong></p>
    ) : (
      <Notice error>Connexion Google&nbsp;: <strong>État indisponible</strong></Notice>
    )}
    {!brokerConfigured && <p className="provider-muted">La connexion Google n’est pas configurée chez le fournisseur.</p>}
    <div className="provider-form-actions">
      {setting ? (
        // Enabling is the action of this section; disabling leaves the action of the page to the invitation.
        <ActionButton variant={setting.google ? 'secondary' : 'primary'} autoFocus={retried} isPending={changing && !confirmDisable}
          isDisabled={refreshing || (!setting.google && !brokerConfigured)}
          onPress={() => setting.google ? setConfirmDisable(true) : void change(true)}>
          {setting.google ? 'Désactiver la connexion Google' : 'Activer la connexion Google'}
        </ActionButton>
      ) : (
        <ActionButton autoFocus={unconfirmed} isPending={refreshing} onPress={() => { setRetried(true); refresh(); }}>Réessayer</ActionButton>
      )}
    </div>
    <ActionToast title={error} error onDismiss={() => setError(undefined)} />
    <GaiaModal isOpen={confirmDisable} title="Désactiver la connexion Google&nbsp;?" subject={name}
      description="Les membres qui se connectent exclusivement avec Google ne pourront plus se reconnecter tant que cette méthode sera désactivée. Les sessions déjà ouvertes restent actives."
      onClose={() => setConfirmDisable(false)} isPending={changing}
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => setConfirmDisable(false) },
        { id: 'disable', label: 'Désactiver', variant: 'destructive', isPending: changing, pendingLabel: 'Désactivation…', onPress: () => void change(false) },
      ]}>{null}</GaiaModal>
  </section>;
}
