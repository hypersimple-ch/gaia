"use client";

import { ActionToast, GaiaModal, GaiaTextArea, restoreTriggerFocus } from '@gaia/ui';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react';
import { sessionFetch } from '../../lib/session-fetch';
import { activeAdminTab } from './administration/admin-tabs';

// The page joined to an avis d’utilisateur: a closed list the espace checks. Never the address, a
// conversation or a search. A new page that shows the sidebar adds its value here and in the espace.
const adminPages = { users: 'administration-utilisateurs', credits: 'administration-credits', journal: 'administration-journal' } as const;

const emptyMessage = 'Écrivez votre message avant d’envoyer.';
const notSent = 'Le message n’est pas parti. Votre texte est gardé\u00a0: réessayez.';

/**
 * What opens the fenêtre: « Donner votre avis », an entry of the menu of the account (#345). It gives what
 * opened that menu, the line of the account or the initials of the rail, which takes the focus back when the
 * fenêtre closes.
 */
export type WorkspaceFeedbackHandle = { open: (trigger: HTMLElement) => void };

/** The fenêtre « Votre avis sur Gaia » (#224) and its notification. It has no command of its own: `ref` opens it. */
export function WorkspaceFeedback({ section = 'chat', ref }: {
  section?: 'chat' | 'administration' | 'reglages';
  ref?: Ref<WorkspaceFeedbackHandle>;
}) {
  const id = useId();
  const params = useSearchParams();
  // What opened the menu of the account the fenêtre was asked from: its line, or the initials of the rail.
  const trigger = useRef<HTMLElement | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => () => request.current?.abort(), []);

  function show(from: HTMLElement) {
    trigger.current = from;
    // Pointer activation doesn't focus buttons in every browser: the focus must come back here.
    from.focus({ preventScroll: true });
    setMessage('');
    setError(undefined);
    setSent(false);
    setOpen(true);
  }
  useImperativeHandle(ref, () => ({ open: show }));

  function close() {
    if (request.current) return;
    setOpen(false);
    restoreTriggerFocus(trigger.current);
  }

  function refuse(reason: string) {
    setError(reason);
    field.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // The window that fades out after a sending no longer sends.
    if (request.current || !open) return;
    const text = message.trim();
    if (!text) {
      refuse(emptyMessage);
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(undefined);
    let accepted = false;
    try {
      const page = section === 'administration'
        ? adminPages[activeAdminTab(params).id]
        : section === 'reglages'
          ? 'reglages'
          : 'chat';
      const response = await sessionFetch('/api/feedback', {
        method: 'POST', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, page }),
      });
      accepted = response.ok;
    } catch {
      // An espace that cannot be reached is a message that did not leave.
    }
    if (controller.signal.aborted) return;
    request.current = null;
    setBusy(false);
    if (!accepted) {
      refuse(notSent);
      return;
    }
    setSent(true);
    setOpen(false);
    restoreTriggerFocus(trigger.current);
  }

  return <>
    <GaiaModal title="Votre avis sur Gaia" isOpen={open} isPending={busy} hasUnsavedText={message.trim() !== ''} onClose={close}
      description="Un problème, une idée, une remarque&nbsp;: écrivez-nous. L’équipe Gaia lit chaque message."
      actions={[
        { id: 'cancel', label: 'Annuler', variant: 'secondary', onPress: close },
        { id: 'submit', label: 'Envoyer', variant: 'primary', form: id, isPending: busy, pendingLabel: 'Envoi…' },
      ]}>
      <form id={id} className="gaia-form" noValidate onSubmit={submit}>
        <GaiaTextArea name="message" label="Votre message" isRequired autoFocus inputRef={field} pending={busy} maxLength={4000}
          value={message} error={error}
          onChange={value => {
            setMessage(value);
            // The sentence about an empty field goes as soon as there is a text; the one about a message
            // that did not leave stays until the next sending.
            if (error === emptyMessage && value.trim()) setError(undefined);
          }} />
      </form>
    </GaiaModal>
    <ActionToast title={sent && !open ? 'Merci, votre message est envoyé.' : undefined} onDismiss={() => setSent(false)} />
  </>;
}
