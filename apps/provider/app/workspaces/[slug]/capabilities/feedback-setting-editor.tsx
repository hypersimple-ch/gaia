'use client';

import { ActionButton, ActionToast, GaiaSwitch, Notice } from '@gaia/ui';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { FeedbackSetting } from '../../../../src/workspaces';
import { sessionExpiredPath } from '../../../../src/sign-in-path';

// « Recueillir les avis » of an espace (#238). A change leaves at once, without a confirmation dialog; the
// interrupteur only ever shows the state the espace confirmed. Without a state read in the espace, « État
// indisponible » and « Réessayer » take its place; the focus follows what replaces the control it was on.
export function FeedbackSettingEditor({ slug, csrf, initialSetting }: { slug: string; csrf: string; initialSetting?: FeedbackSetting }) {
  const router = useRouter();
  const [setting, setSetting] = useState(initialSetting);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [retried, setRetried] = useState(false);
  const [lastRead, setLastRead] = useState(initialSetting);
  const [refreshing, startTransition] = useTransition();
  if (initialSetting !== lastRead) {
    setLastRead(initialSetting);
    setSetting(initialSetting);
    if (initialSetting) {
      setUnconfirmed(false);
      setError(undefined);
    }
  }

  function refresh() {
    if (refreshing || pending) return;
    startTransition(() => router.refresh());
  }

  async function change(enabled: boolean) {
    if (!setting || pending || refreshing) return;
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/feedback`, {
        method: 'POST', body: new URLSearchParams({ csrf, enabled: String(enabled) }),
      });
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (!response.ok) throw new Error('Modification non confirmée.');
      const applied: FeedbackSetting = await response.json();
      if (applied.enabled !== enabled) throw new Error('Modification non confirmée.');
      setSetting(applied);
    } catch {
      // What the espace holds is no longer known: nothing is shown as its state until it is read again.
      setSetting(undefined);
      setUnconfirmed(true);
      setError('Impossible de confirmer la modification. Actualisez la page avant de réessayer.');
    } finally {
      setPending(false);
    }
  }

  return <section className="gaia-form provider-prose" aria-label="Réglage du recueil des avis">
    {setting ? (
      <GaiaSwitch autoFocus={retried} isSelected={setting.enabled} isPending={pending} onChange={enabled => void change(enabled)}>
        Recueillir les avis
      </GaiaSwitch>
    ) : <>
      <Notice error>Recueillir les avis&nbsp;: <strong>État indisponible</strong></Notice>
      <div className="provider-form-actions">
        <ActionButton autoFocus={unconfirmed} isPending={refreshing} onPress={() => { setRetried(true); refresh(); }}>Réessayer</ActionButton>
      </div>
    </>}
    <ActionToast title={error} error onDismiss={() => setError(undefined)} />
  </section>;
}
