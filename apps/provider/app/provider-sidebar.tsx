'use client';

import { createReturnTrail, focusPageTitle, GaiaAccountLine, GaiaSidebar, Pictogram, useShownAgain, type GaiaAccount, type GaiaSidebarCommand } from '@gaia/ui';
import { useEffect, useRef, useState } from 'react';
import { sidebarPreference } from '../lib/sidebar-preference';
import { consolePageOf, directReturnOf } from '../src/sidebar-return';

// Where one was (#335), kept by the tab of the browser across the pages of the console: each tab its own,
// until it closes. The application keeps its own, under another name.
const trail = createReturnTrail('gaia-provider-return');

function initialsOf(email: string): string {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  const clean = local.replace(/[^a-zA-Z0-9]/g, '');
  return (clean.slice(0, 2) || 'GA').toUpperCase();
}

// The page shown, among the destinations of the sidebar: « Espaces » when none is named (the list and the fiches
// d’espace), none for an address that leads nowhere (`introuvable`).
export type ProviderSection = 'service-ia' | 'avis' | 'introuvable';

export function ProviderSidebar({ csrf, email, home, section, defaultCollapsed }: {
  csrf: string;
  email: string;
  home?: boolean;
  section?: ProviderSection;
  /** The bar arrives folded into its rail: what the browser kept (lib/sidebar-preference). */
  defaultCollapsed: boolean;
}) {
  const logout = useRef<HTMLFormElement>(null);
  // « Se déconnecter » was pressed: the console answers, then the page leaves for the sign-in screen.
  const [leaving, setLeaving] = useState(false);

  // The page shows, or shows again as the browser kept it (the Back button). After a return, the focus goes
  // on its title, without a ring.
  const arrive = () => { if (trail.arrive(consolePageOf(window.location.pathname))) focusPageTitle(document.getElementById('main-title')); };
  useEffect(arrive, []);
  // Shown again from where the browser kept it, the page no longer waits for the way out.
  useShownAgain(() => { arrive(); setLeaving(false); });

  // A page of the bar or of its rail is pressed (src/sidebar-return). Another page: the console notes where one
  // is, and the browser goes on. The page shown, pressed again: back where one was before entering it;
  // reached directly, « Service IA » and « Avis » lead to « Espaces », and nothing happens on « Espaces ».
  // The brand is not a command: it opens « Espaces », as before. Escape leaves no page.
  function follow(link: HTMLAnchorElement, event: { preventDefault: () => void }) {
    const page = link.origin === window.location.origin ? consolePageOf(link.pathname) : undefined;
    if (!page) return;
    if (page !== consolePageOf(window.location.pathname)) {
      trail.enter(page, window.location.pathname + window.location.search);
      return;
    }
    if (link.classList.contains('provider-brand')) return;
    event.preventDefault();
    trail.goBack(page, cameFrom => cameFrom ?? directReturnOf(page), to => window.location.assign(to));
  }

  // The rail shows the three pages of the bar, in its order, with its pictograms and the same page in relief:
  // « Espaces » is the page on the list, and stands above the page on a fiche d’espace.
  const railTop: GaiaSidebarCommand[] = [
    { id: 'espaces', label: 'Espaces', icon: 'admin', href: '/', current: home ? true : !section ? 'section' : false },
    { id: 'service-ia', label: 'Service IA', icon: 'cle', href: '/service-ia', current: section === 'service-ia' },
    { id: 'avis', label: 'Avis', icon: 'avis', href: '/avis', current: section === 'avis' },
  ];
  // The account (#346): the line at the foot of the bar and the initials of the rail show who is signed in and
  // open the same menu, whose only entry is the way out. The console has nothing else to offer there: its
  // account is the one set on the server. « Se déconnecter » sends the form below, with its token, and waits
  // in the menu left open, as in the application (DESIGN.md, « Menu du compte »): « Déconnexion… », with the
  // ring, until the page leaves.
  const account: GaiaAccount = {
    initials: initialsOf(email),
    address: email,
    detail: 'Super administrateur',
    entries: [{
      id: 'sortie', label: 'Se déconnecter', icon: 'sortie', pendingLabel: 'Déconnexion…', pending: leaving,
      onAction: () => { setLeaving(true); logout.current?.requestSubmit(); },
    }],
  };

  // The brand: the logo and « Console fournisseur » at the top of the bar; the logo alone in the band of a phone.
  const brand = (place: 'bar' | 'band') => (
    <a className="provider-brand" href="/" aria-label="Gaia — Console fournisseur">
      <img src="/gaia.svg" alt="" />
      {place === 'bar' && <span>Console fournisseur</span>}
    </a>
  );
  // A page of the bar: in relief when it is the page shown or stands above it (« Espaces », on a fiche d’espace).
  const page = (label: string, icon: 'admin' | 'cle' | 'avis', href: string, current: boolean, shown: boolean) => (
    <a className="gaia-sidebar-item" href={href} data-current={current ? 'true' : undefined} aria-current={shown ? 'page' : current ? 'true' : undefined}>
      <Pictogram name={icon} />
      <span>{label}</span>
    </a>
  );

  return (
    <>
      <GaiaSidebar
        className="provider-sidebar"
        label="Navigation principale"
        // Under 60rem the bar of the console is a drawer behind « Menu » (#348), the logo beside the button:
        // nothing folds there.
        drawer={{ label: 'Menu', band: brand('band') }}
        topBarUnder="60rem"
        defaultCollapsed={defaultCollapsed}
        onCollapsedChange={sidebarPreference.remember}
        keptCollapsed={sidebarPreference.collapsed}
        onFollow={follow}
        rail={{ top: railTop, bottom: [] }}
        account={account}
      >
        <div className="provider-sidebar-open">
          <div className="provider-sidebar-bar">{brand('bar')}</div>
          <nav className="provider-nav" aria-label="Console fournisseur">
            {page('Espaces', 'admin', '/', !section, Boolean(home))}
            {page('Service IA', 'cle', '/service-ia', section === 'service-ia', section === 'service-ia')}
            {page('Avis', 'avis', '/avis', section === 'avis', section === 'avis')}
          </nav>
          {/* The menu of the account opens 8 px above the line of this foot: 17 px above the line of the account. */}
          <div className="provider-sidebar-footer">
            <GaiaAccountLine menuOffset={17} />
          </div>
        </div>
      </GaiaSidebar>
      {/* Out of the bar, which leaves the page for the drawer of a phone and comes back. */}
      <form ref={logout} action="/api/logout" method="post" hidden>
        <input type="hidden" name="csrf" value={csrf} />
      </form>
    </>
  );
}
