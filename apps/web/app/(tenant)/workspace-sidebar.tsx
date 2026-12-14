"use client";

import { Button, Pictogram } from '@gaia/ui';
import { useId, useRef, useState, type ReactNode } from 'react';
import { SignOutForm } from './sign-out-form';
import { WorkspaceFeedback } from './workspace-feedback';
import './workspace-sidebar.css';

export function WorkspaceSidebar({ email, admin, administration = false, section, collectsFeedback, children, creditLabel }: {
  email: string; admin: boolean; administration?: boolean; section?: 'chat' | 'administration' | 'reglages';
  children: ReactNode; creditLabel?: string;
  /** The espace collects avis d’utilisateur: « Donner votre avis » shows above the account. */
  collectsFeedback: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const currentSection = section ?? (administration ? 'administration' : 'chat');
  const initials = email.split('@')[0].split(/[._+-]/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('fr');
  return <aside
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
        {currentSection !== 'chat' && <a className="workspace-nav-link" href="/"><Pictogram name="gauche" /> Espace de travail</a>}
        {admin && <a className="workspace-nav-link" aria-current={currentSection === 'administration' ? 'page' : undefined} href="/administration"><Pictogram name="admin" />Administration</a>}
        <a className="workspace-nav-link" aria-current={currentSection === 'reglages' ? 'page' : undefined} href="/reglages"><Pictogram name="reglages" />Réglages</a>
        {collectsFeedback && <WorkspaceFeedback section={currentSection} />}
        <details className="workspace-account">
          <summary><span aria-hidden="true" className="workspace-avatar">{initials}</span><span className="workspace-identity"><span>{email}</span>{creditLabel && <small>{creditLabel}</small>}</span><Pictogram name="chevrons" /></summary>
          <SignOutForm />
        </details>
      </div>
    </div>
  </aside>;
}
