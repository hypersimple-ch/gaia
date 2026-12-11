'use client';

import { ActionButton, Pictogram } from '@gaia/ui';
import { useEffect, useState } from 'react';

function initialsOf(email: string): string {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  const clean = local.replace(/[^a-zA-Z0-9]/g, '');
  return (clean.slice(0, 2) || 'GA').toUpperCase();
}

export function ProviderSidebar({ csrf, email, home, section }: {
  csrf: string;
  email?: string;
  home?: boolean;
  section?: 'service-ia';
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <aside className="provider-sidebar" data-open={open ? 'true' : undefined}>
      <div className="provider-sidebar-bar">
        <a className="provider-brand" href="/" aria-label="Gaia — Console fournisseur">
          <img src="/gaia.svg" alt="" />
          <span>Console fournisseur</span>
        </a>
        <ActionButton
          type="button"
          size="sm"
          variant="secondary"
          className="provider-menu-toggle"
          aria-expanded={open}
          aria-controls="provider-sidebar-drawer"
          onPress={() => setOpen((current) => !current)}
        >
          {open ? 'Fermer' : 'Menu'}
        </ActionButton>
      </div>
      <div id="provider-sidebar-drawer" className="provider-sidebar-drawer" data-open={open ? 'true' : undefined}>
        <nav className="provider-nav" aria-label="Console fournisseur">
          <a
            className="gaia-sidebar-item"
            href="/"
            data-current={!section ? 'true' : undefined}
            aria-current={home ? 'page' : !section ? 'true' : undefined}
            onClick={() => setOpen(false)}
          >
            <Pictogram name="admin" />
            <span>Espaces</span>
          </a>
          <a
            className="gaia-sidebar-item"
            href="/service-ia"
            data-current={section === 'service-ia' ? 'true' : undefined}
            aria-current={section === 'service-ia' ? 'page' : undefined}
            onClick={() => setOpen(false)}
          >
            <Pictogram name="cle" />
            <span>Service IA</span>
          </a>
        </nav>
        <div className="provider-sidebar-footer">
          {email && (
            <div className="provider-operator">
              <span className="provider-operator-initials" aria-hidden="true">{initialsOf(email)}</span>
              <div className="provider-operator-meta">
                <span className="provider-operator-email" title={email}>{email}</span>
                <span className="provider-operator-role">Super administrateur</span>
              </div>
            </div>
          )}
          <form className="provider-logout" action="/api/logout" method="post">
            <input type="hidden" name="csrf" value={csrf} />
            <ActionButton type="submit" size="sm" variant="secondary">Se déconnecter</ActionButton>
          </form>
        </div>
      </div>
    </aside>
  );
}
