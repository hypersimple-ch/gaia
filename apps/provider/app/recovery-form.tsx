'use client';

import { ActionButton, FieldFeedback, Input, Label, TextField } from '@gaia/ui';
import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

const RecoverySubmission = createContext<{ active: string | null; begin: (id: string) => boolean } | null>(null);

export function RecoveryFormGroup({ children }: { children: ReactNode }) {
  const submitting = useRef<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      submitting.current = null;
      setActive(null);
    }
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, []);
  function begin(id: string) {
    if (submitting.current !== null) return false;
    submitting.current = id;
    setActive(id);
    return true;
  }
  return <RecoverySubmission.Provider value={{ active, begin }}>{children}</RecoverySubmission.Provider>;
}

export function RecoveryForm({ slug, id, label, resettable, children }: { slug: string; id: string; label: string; resettable: boolean; children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const submission = useContext(RecoverySubmission)!;
  useEffect(() => {
    const clear = () => form.current?.reset();
    window.addEventListener('pagehide', clear);
    return () => window.removeEventListener('pagehide', clear);
  }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    if (!submission.begin(id)) event.preventDefault();
  }
  return (
    <form ref={form} className="gaia-form sheet-recovery-form" action={`/api/workspaces/${encodeURIComponent(slug)}/recovery`} method="post" autoComplete="off" aria-label={label} onSubmit={submit}>
      {children}
      <div className="sheet-recovery-controls">
        <ActionButton type="submit" variant="primary" isPending={submission.active === id} isDisabled={submission.active !== null && submission.active !== id} pendingLabel="Reprise en cours…">{label}</ActionButton>
        {resettable && <ActionButton type="reset" variant="secondary" isDisabled={submission.active !== null}>Annuler</ActionButton>}
      </div>
    </form>
  );
}

export function RecoveryInput({ name, label, type, help, invalidMessage, initialError }: { name: string; label: string; type: 'url' | 'password'; help?: string; invalidMessage: string; initialError?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(initialError);
  useEffect(() => {
    const form = ref.current?.form;
    const reset = () => setError(undefined);
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, []);
  return <TextField className="gaia-text-field" name={name} type={type} isRequired validationBehavior="aria" isInvalid={Boolean(error)}>
    <Label className="gaia-label">{label}</Label>
    <Input ref={ref} className="gaia-input" required maxLength={512}
      onInvalid={event => {
        event.preventDefault();
        setError(invalidMessage);
        if (event.currentTarget.form?.querySelector('input:invalid') === event.currentTarget) event.currentTarget.focus();
      }}
      onInput={event => {
        if (error) setError(event.currentTarget.validity.valid ? undefined : invalidMessage);
      }} />
    <FieldFeedback reserveLine description={help} error={error} />
  </TextField>;
}
