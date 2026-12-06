'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

export function RecoveryForm({ slug, label, children }: { slug: string; label: string; children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const clear = () => form.current?.reset();
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      submitting.current = false;
      setPending(false);
    }
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    if (submitting.current) { event.preventDefault(); return; }
    submitting.current = true;
    setPending(true);
  }
  return (
    <form ref={form} className="gaia-form sheet-recovery-form" action={`/api/workspaces/${encodeURIComponent(slug)}/recovery`} method="post" autoComplete="off" onSubmit={submit}>
      {children}
      <button className="provider-control" type="submit" aria-disabled={pending || undefined}>{pending ? 'Reprise en cours…' : label}</button>
    </form>
  );
}
