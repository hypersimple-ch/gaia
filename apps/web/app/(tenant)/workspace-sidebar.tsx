"use client";

import { Button, Pictogram } from '@gaia/ui';
import { useId, useState, type ReactNode } from 'react';
import { SignOutForm } from './sign-out-form';
import { WorkspaceFeedback } from './workspace-feedback';
import './workspace-sidebar.css';

export function WorkspaceSidebar({ email, admin, administration = false, collectsFeedback, children, creditLabel }: {
  email: string; admin: boolean; administration?: boolean; children: ReactNode; creditLabel?: string;
  /** The espace collects avis d’utilisateur: « Donner votre avis » shows above the account. */
  collectsFeedback: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const initials = email.split('@')[0].split(/[._+-]/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('fr');
  return <aside className="workspace-sidebar" aria-label="Navigation principale">
    <Button className="workspace-navigation-toggle" aria-expanded={open} aria-controls={id} onPress={() => setOpen(!open)}>
      <Pictogram name={open ? 'croix' : 'conv'} /> Navigation
    </Button>
    <div className="workspace-sidebar-body" id={id} data-open={open || undefined}>
      <div className="workspace-destinations" onClick={event => {
        if (event.target instanceof Element && event.target.closest('a[href],button:not([aria-haspopup])')) setOpen(false);
      }}>{children}</div>
      <div className="workspace-account-area">
        {administration && <a className="workspace-nav-link" href="/"><Pictogram name="gauche" /> Espace de travail</a>}
        {admin && <a className="workspace-nav-link" aria-current={administration ? 'page' : undefined} href="/administration"><Pictogram name="admin" />Administration</a>}
        {collectsFeedback && <WorkspaceFeedback administration={administration} />}
        <details className="workspace-account">
          <summary><span aria-hidden="true" className="workspace-avatar">{initials}</span><span className="workspace-identity"><span>{email}</span>{creditLabel && <small>{creditLabel}</small>}</span><Pictogram name="chevrons" /></summary>
          <SignOutForm />
        </details>
      </div>
    </div>
  </aside>;
}
