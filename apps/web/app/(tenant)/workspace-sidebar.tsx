"use client";

import { Button, GaiaSidebar, Pictogram, type GaiaSidebarCommand } from '@gaia/ui';
import { useId, useRef, useState, type ReactNode } from 'react';
import { rememberSidebarCollapsed } from '../../lib/sidebar-preference';
import { SignOutForm } from './sign-out-form';
import { WorkspaceFeedback, type WorkspaceFeedbackHandle } from './workspace-feedback';
import './workspace-sidebar.css';

export function WorkspaceSidebar({ email, admin, section = 'chat', collectsFeedback, children, creditLabel, defaultCollapsed, railTop }: {
  email: string; admin: boolean; section?: 'chat' | 'administration' | 'reglages';
  children: ReactNode; creditLabel?: string;
  /** The espace collects avis d’utilisateur: « Donner votre avis » shows above the account. */
  collectsFeedback: boolean;
  /** The bar arrives folded into its rail: what the browser kept (lib/sidebar-preference). */
  defaultCollapsed: boolean;
  /** « Rechercher » and « Nouvelle conversation » in the rail: what the page gives the top of the open bar. */
  railTop: readonly GaiaSidebarCommand[];
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const feedback = useRef<WorkspaceFeedbackHandle>(null);
  const initials = email.split('@')[0].split(/[._+-]/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toLocaleUpperCase('fr');
  // The rail shows each command of the foot of the bar under the same conditions, in the same order.
  const railBottom: GaiaSidebarCommand[] = [
    ...(section !== 'chat' ? [{ id: 'workspace', label: 'Espace de travail', icon: 'gauche', href: '/' } as const] : []),
    ...(admin ? [{ id: 'administration', label: 'Administration', icon: 'admin', href: '/administration', current: section === 'administration' } as const] : []),
    { id: 'reglages', label: 'Réglages', icon: 'reglages', href: '/reglages', current: section === 'reglages' },
    ...(collectsFeedback ? [{ id: 'feedback', label: 'Donner votre avis', icon: 'avis', onPress: (trigger: HTMLElement) => feedback.current?.open(trigger) } as const] : []),
  ];
  return <GaiaSidebar
    className="workspace-sidebar"
    label="Navigation principale"
    defaultCollapsed={defaultCollapsed}
    onCollapsedChange={rememberSidebarCollapsed}
    // Its menu shows what the account of the open bar shows on the same page.
    rail={{ top: railTop, bottom: railBottom, account: { initials, address: email, detail: creditLabel, action: <SignOutForm /> } }}
  >
    <div
      className="workspace-sidebar-bar"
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
          {collectsFeedback && <WorkspaceFeedback ref={feedback} section={section} />}
          <details className="workspace-account">
            <summary><span aria-hidden="true" className="workspace-avatar">{initials}</span><span className="workspace-identity"><span>{email}</span>{creditLabel && <small>{creditLabel}</small>}</span><Pictogram name="chevrons" /></summary>
            <SignOutForm />
          </details>
        </div>
      </div>
    </div>
  </GaiaSidebar>;
}
