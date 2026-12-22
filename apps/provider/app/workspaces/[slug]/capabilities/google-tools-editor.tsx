'use client';

import {
  GOOGLE_TOOL_CAPABILITIES,
  GOOGLE_TOOL_CAPABILITY_LABELS,
  type GoogleToolCapability,
} from '@gaia/provisioning/google-tools';
import { ActionButton, ActionToast, GaiaModal, GaiaModalPresence, GaiaSwitch, Notice, restoreTriggerFocus } from '@gaia/ui';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { GoogleToolsSetting } from '../../../../src/workspaces';
import { sessionExpiredPath } from '../../../../src/sign-in-path';

export function GoogleToolsEditor({ slug, name, csrf, initialSetting, brokerConfigured }: {
  slug: string;
  name: string;
  csrf: string;
  initialSetting?: GoogleToolsSetting;
  brokerConfigured: boolean;
}) {
  const router = useRouter();
  const [setting, setSetting] = useState(initialSetting);
  const [pendingCap, setPendingCap] = useState<GoogleToolCapability | null>(null);
  const [confirmDisable, setConfirmDisable] = useState<GoogleToolCapability | null>(null);
  const [error, setError] = useState<string>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [retried, setRetried] = useState(false);
  const [lastRead, setLastRead] = useState(initialSetting);
  const [refreshing, startTransition] = useTransition();
  const switchRefs = useRef<Partial<Record<GoogleToolCapability, HTMLInputElement | null>>>({});

  if (initialSetting !== lastRead) {
    setLastRead(initialSetting);
    setSetting(initialSetting);
    if (initialSetting) {
      setUnconfirmed(false);
      setError(undefined);
    }
  }

  function refresh() {
    if (refreshing || pendingCap) return;
    startTransition(() => router.refresh());
  }

  function closeDisableDialog() {
    if (pendingCap) return;
    const cap = confirmDisable;
    setConfirmDisable(null);
    if (cap) restoreTriggerFocus(switchRefs.current[cap] ?? null);
  }

  async function applyChange(capability: GoogleToolCapability, enabled: boolean, fromModal = false) {
    if (!setting || pendingCap || refreshing || (enabled && !brokerConfigured)) return;
    setPendingCap(capability);
    setError(undefined);
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/google-tools`, {
        method: 'POST',
        body: new URLSearchParams({
          csrf,
          capability,
          enabled: String(enabled),
          revision: String(setting.revision),
        }),
      });
      if (response.status === 401) { window.location.assign(sessionExpiredPath); return; }
      if (!response.ok) throw new Error('Modification non confirmée.');
      const applied: GoogleToolsSetting = await response.json();
      if (applied.capabilities[capability] !== enabled || applied.revision !== setting.revision + 1) {
        throw new Error('Modification non confirmée.');
      }
      setSetting(applied);
      if (fromModal) {
        setConfirmDisable(null);
        restoreTriggerFocus(switchRefs.current[capability] ?? null);
      }
    } catch {
      setSetting(undefined);
      setUnconfirmed(true);
      setConfirmDisable(null);
      setError('Impossible de confirmer la modification. Actualisez la page avant de réessayer.');
    } finally {
      setPendingCap(null);
    }
  }

  return (
    <section className="gaia-form provider-prose" aria-label="Réglages des outils métier Google">
      {!brokerConfigured && (
        <p className="provider-muted">Les outils Google ne sont pas configurés chez le fournisseur.</p>
      )}
      {setting ? (
        <div className="gaia-form">
          {GOOGLE_TOOL_CAPABILITIES.map((capability, index) => {
            const active = setting.capabilities[capability];
            const isThisPending = pendingCap === capability;
            const otherPending = pendingCap !== null && !isThisPending;
            const disabledForActivation = !active && !brokerConfigured;
            return (
              <GaiaSwitch
                key={capability}
                inputRef={(node) => { switchRefs.current[capability] = node; }}
                autoFocus={retried && index === 0}
                isSelected={active}
                isPending={isThisPending}
                isDisabled={disabledForActivation}
                isReadOnly={otherPending || refreshing}
                onChange={(nextEnabled) => {
                  if (pendingCap || refreshing) return;
                  if (nextEnabled) {
                    void applyChange(capability, true);
                  } else {
                    switchRefs.current[capability]?.focus({ preventScroll: true });
                    setConfirmDisable(capability);
                  }
                }}
              >
                {GOOGLE_TOOL_CAPABILITY_LABELS[capability]}
              </GaiaSwitch>
            );
          })}
        </div>
      ) : (
        <>
          <Notice error>Outils métier Google&nbsp;: <strong>État indisponible</strong></Notice>
          <div className="provider-form-actions">
            <ActionButton
              autoFocus={unconfirmed}
              isPending={refreshing}
              onPress={() => { setRetried(true); refresh(); }}
            >
              Réessayer
            </ActionButton>
          </div>
        </>
      )}
      <ActionToast title={error} error onDismiss={() => setError(undefined)} />
      <GaiaModalPresence value={confirmDisable}>{(confirmDisable) => (
        <GaiaModal
          title={`Désactiver ${GOOGLE_TOOL_CAPABILITY_LABELS[confirmDisable]}\u00a0?`}
          subject={name}
          description="Les opérations en cours pour cette capacité sont arrêtées au plus tôt. Les données existantes ne sont pas effacées et la capacité ne reprendra pas automatiquement."
          onClose={closeDisableDialog}
          isPending={pendingCap === confirmDisable}
          actions={[
            { id: 'cancel', label: 'Annuler', variant: 'secondary', autoFocus: true, onPress: closeDisableDialog },
            {
              id: 'disable',
              label: 'Désactiver',
              variant: 'destructive',
              isPending: pendingCap === confirmDisable,
              pendingLabel: 'Désactivation…',
              onPress: () => void applyChange(confirmDisable, false, true),
            },
          ]}
        >
          {null}
        </GaiaModal>
      )}</GaiaModalPresence>
    </section>
  );
}
