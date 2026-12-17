"use client";

import { Button, focusPageTitle, GaiaSidebar, Pictogram, type GaiaSidebarCommand } from '@gaia/ui';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { whereBack, workspacePageOf } from '../../lib/return-rule';
import { rememberSidebarCollapsed } from '../../lib/sidebar-preference';
import { currentAddress, unsavedText, workspaceTrail } from '../../lib/workspace-return';
import { SignOutForm } from './sign-out-form';
import { WorkspaceFeedback, type WorkspaceFeedbackHandle } from './workspace-feedback';
import './workspace-sidebar.css';

export function WorkspaceSidebar({ email, admin, section = 'chat', collectsFeedback, children, creditLabel, defaultCollapsed, railTop, onEscape }: {
  email: string; admin: boolean; section?: 'chat' | 'administration' | 'reglages';
  children: ReactNode; creditLabel?: string;
  /** The espace collects avis d’utilisateur: « Donner votre avis » shows above the account. */
  collectsFeedback: boolean;
  /** The bar arrives folded into its rail: what the browser kept (lib/sidebar-preference). */
  defaultCollapsed: boolean;
  /** « Rechercher » and « Nouvelle conversation » in the rail: what the page gives the top of the open bar. */
  railTop: readonly GaiaSidebarCommand[];
  /**
   * Escape, once nothing open on the page took it: the chat leads back from what opens for a moment (the search,
   * a new conversation still empty) and says whether it did. A whole page gives nothing: Escape never leaves it.
   */
  onEscape?: () => boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const feedback = useRef<WorkspaceFeedbackHandle>(null);
  const account = useRef<HTMLDetailsElement>(null);

  // The Administration or the Réglages show (the chat says itself when it shows a page). After a return, the
  // focus goes on the title of the page, without a ring.
  useEffect(() => {
    if (section !== 'chat' && workspaceTrail.arrive(section)) focusPageTitle(document.querySelector<HTMLElement>('main h1'));
    // Shown again as the browser kept it (the Back button): where one was is read again for the page shown.
    const shownAgain = (event: PageTransitionEvent) => { if (event.persisted) workspaceTrail.arrive(workspacePageOf(currentAddress())); };
    window.addEventListener('pageshow', shownAgain);
    return () => window.removeEventListener('pageshow', shownAgain);
  }, [section]);

  // A link of the bar or of its rail is pressed (#335, lib/return-rule). Another page a second press leaves:
  // the application notes where one is, and the browser goes on. The page shown, pressed again: back where one
  // was before entering it, whatever the tab opened since; nowhere while a typed text would be lost.
  function follow(link: HTMLAnchorElement, event: { preventDefault: () => void }) {
    const page = link.origin === window.location.origin ? workspacePageOf(link.pathname + link.search) : undefined;
    if (!page) return;
    const here = currentAddress();
    if (page !== workspacePageOf(here)) {
      workspaceTrail.enter(page, here);
      return;
    }
    event.preventDefault();
    // A press again while the page before is on its way does nothing more.
    const back = workspaceTrail.leaving ? undefined : whereBack({ page, cameFrom: workspaceTrail.back(page), unsaved: unsavedText() });
    if (!back) return;
    workspaceTrail.leave(page);
    window.location.assign(back);
  }

  // Escape closes first what is open, and does one thing only (#335): what took it before it reaches the page
  // (a dialog, a menu, a title being renamed), then the commands behind « Navigation » on a phone, then the
  // menu of the account, which gives the focus back to its line; only then does the chat lead back. It never
  // folds the bar.
  const escape = useRef<(event: KeyboardEvent) => void>(undefined);
  escape.current = event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (open) {
      setOpen(false);
      toggleRef.current?.focus();
    } else if (account.current?.open) {
      account.current.open = false;
      account.current.querySelector('summary')?.focus();
    } else if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]') || !onEscape?.()) return;
    event.preventDefault();
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => escape.current?.(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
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
    onFollow={follow}
    // Its menu shows what the account of the open bar shows on the same page.
    rail={{ top: railTop, bottom: railBottom, account: { initials, address: email, detail: creditLabel, action: <SignOutForm /> } }}
  >
    <div className="workspace-sidebar-bar">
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
          <details ref={account} className="workspace-account">
            <summary><span aria-hidden="true" className="workspace-avatar">{initials}</span><span className="workspace-identity"><span>{email}</span>{creditLabel && <small>{creditLabel}</small>}</span><Pictogram name="chevrons" /></summary>
            <SignOutForm />
          </details>
        </div>
      </div>
    </div>
  </GaiaSidebar>;
}
