"use client";

import { Button, Pictogram } from '@gaia/ui';
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SignOutForm } from './sign-out-form';
import { WorkspaceFeedback } from './workspace-feedback';
import './workspace-sidebar.css';

export function WorkspaceSidebar({ email, admin, section = 'chat', collectsFeedback, children, creditLabel }: {
  email: string; admin: boolean; section?: 'chat' | 'administration' | 'reglages';
  children: ReactNode; creditLabel?: string;
  /** The espace collects avis d’utilisateur: « Donner votre avis » shows above the account. */
  collectsFeedback: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  // The brand is laid over the bar (workspace-sidebar.css). With the name under the logo (#235) it has no fixed
  // height: the bar starts under it, at the height measured here.
  useLayoutEffect(() => {
    const aside = sidebar.current;
    const brand = aside?.closest('.gaia-shell')?.querySelector<HTMLElement>(':scope > .gaia-brand');
    if (!aside || !brand) return;
    const observer = new ResizeObserver(() => aside.style.setProperty('--workspace-brand-height', `${brand.offsetHeight}px`));
    observer.observe(brand);
    return () => {
      observer.disconnect();
      aside.style.removeProperty('--workspace-brand-height');
    };
  }, []);
  const initials = email.split('@')[0].split(/[._+-]/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('fr');
  return <aside
    ref={sidebar}
    className="workspace-sidebar"
    aria-label="Navigation principale"
    onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.preventDefault();
        setOpen(false);
        toggleRef.current?.focus();
      }
    }}
  >
    <Button ref={toggleRef} className="workspace-navigation-toggle" aria-expanded={open} aria-controls={id} onPress={() => setOpen(!open)}>
      <Pictogram name={open ? 'croix' : 'conv'} /> Navigation
    </Button>
    <div className="workspace-sidebar-body" id={id} data-open={open || undefined}>
      <div className="workspace-destinations" onClick={event => {
        if (event.target instanceof Element && event.target.closest('a[href],button:not([aria-haspopup])')) setOpen(false);
      }}>{children}</div>
      <div className="workspace-account-area">
        {section !== 'chat' && <a className="workspace-nav-link" href="/"><Pictogram name="gauche" /> Espace de travail</a>}
        {admin && <a className="workspace-nav-link" aria-current={section === 'administration' ? 'page' : undefined} data-sidebar-current={section === 'administration' || undefined} href="/administration"><Pictogram name="admin" />Administration</a>}
        <a className="workspace-nav-link" aria-current={section === 'reglages' ? 'page' : undefined} data-sidebar-current={section === 'reglages' || undefined} href="/reglages"><Pictogram name="reglages" />Réglages</a>
        {collectsFeedback && <WorkspaceFeedback section={section} />}
        <details className="workspace-account">
          <summary><span aria-hidden="true" className="workspace-avatar">{initials}</span><span className="workspace-identity"><span>{email}</span>{creditLabel && <small>{creditLabel}</small>}</span><Pictogram name="chevrons" /></summary>
          <SignOutForm />
        </details>
      </div>
    </div>
  </aside>;
}
