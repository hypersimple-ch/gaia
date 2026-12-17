'use client';

import { ActionButton, ActionToast, GaiaModal, Notice, RefreshButton } from '@gaia/ui';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { GoogleLoginSetting } from '../../../../src/workspaces';

export function GoogleLoginEditor({ slug, name, csrf, initialSetting, brokerConfigured }: {
  slug: string; name: string; csrf: string; initialSetting?: GoogleLoginSetting; brokerConfigured: boolean;
}) {
  const router = useRouter();
  const [setting, setSetting] = useState(initialSetting);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [hasRead, setHasRead] = useState(!!initialSetting);
  const [lastRead, setLastRead] = useState(initialSetting);
  const [refreshing, startTransition] = useTransition();
  if (initialSetting !== lastRead) {
    setLastRead(initialSetting);
    setSetting(initialSetting);
    if (initialSetting) {
      setHasRead(true);
      setError(undefined);
    }
  }

  function refresh() {
    if (refreshing || pending) return;
    startTransition(() => router.refresh());
  }

  async function change(google: boolean) {
    if (!setting || pending || refreshing || (google && !brokerConfigured)) return;
    setPending(true);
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
      setSetting(undefined);
      setHasRead(true);
      setError('Impossible de confirmer la modification. Actualisez la page avant de réessayer.');
    } finally {
      setPending(false);
      setConfirmDisable(false);
    }
  }

  return <section className="gaia-form provider-prose" aria-label="Réglage de la connexion Google">
    {setting ? (
      <p aria-live="polite">Connexion Google : <strong>{setting.google ? brokerConfigured ? 'Activée' : 'Indisponible' : 'Désactivée'}</strong></p>
    ) : (
      <Notice error>Connexion Google : <strong>État indisponible</strong></Notice>
    )}
    {!brokerConfigured && <p className="provider-muted">La connexion Google n’est pas configurée chez le fournisseur.</p>}
    {setting ? <div className="provider-form-actions">
      <ActionButton variant="primary" isPending={pending && !confirmDisable} isDisabled={refreshing || (!setting.google && !brokerConfigured)}
        onPress={() => setting.google ? setConfirmDisable(true) : void change(true)}>
        {setting.google ? 'Désactiver la connexion Google' : 'Activer la connexion Google'}
      </ActionButton>
      <RefreshButton aria-label="Actualiser la connexion Google" isDisabled={pending} isPending={refreshing} onPress={refresh} />
    </div> : <div className="provider-form-actions">
      {hasRead ? <RefreshButton aria-label="Actualiser la connexion Google" isPending={refreshing} onPress={refresh} />
        : <ActionButton isPending={refreshing} onPress={refresh}>Réessayer</ActionButton>}
    </div>}
    <ActionToast title={error} error onDismiss={() => setError(undefined)} />
    <GaiaModal isOpen={confirmDisable} title="Désactiver la connexion Google ?" subject={name}
      description="Les membres qui se connectent exclusivement avec Google ne pourront plus se reconnecter tant que cette méthode sera désactivée. Les sessions déjà ouvertes restent actives."
      onClose={() => setConfirmDisable(false)} isPending={pending}
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: () => setConfirmDisable(false) },
        { id: 'disable', label: 'Désactiver', variant: 'destructive', isPending: pending, pendingLabel: 'Désactivation…', onPress: () => void change(false) },
      ]}>{null}</GaiaModal>
  </section>;
}
