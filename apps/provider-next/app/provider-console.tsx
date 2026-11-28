import { gaiaNavy } from '@gaia/provisioning/appearance';
import { brandingTheme, Pictogram, SubmitButton } from '@gaia/ui';
import type { ReactNode } from 'react';
import './provider-console.css';

export function ProviderConsole({ title, csrf, home, children }: {
  title: string;
  csrf: string;
  home?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="gaia-screen provider-console" style={brandingTheme(gaiaNavy)}>
      <a className="provider-skip" href="#main-title">Aller au contenu</a>
      <aside className="provider-sidebar">
        <a className="provider-brand" href="/" aria-label="Gaia — Console fournisseur">
          <img src="/gaia.svg" alt="" />
        </a>
        <nav aria-label="Console fournisseur">
          <a className="provider-control provider-current" href="/" aria-current={home ? 'page' : undefined}>
            <Pictogram name="admin" /> Espaces
          </a>
        </nav>
        <form className="provider-logout" action="/api/logout" method="post">
          <input type="hidden" name="csrf" value={csrf} />
          <SubmitButton label="Se déconnecter" />
        </form>
      </aside>
      <main className="provider-main">
        <header className="provider-topbar">
          <h1 id="main-title" tabIndex={-1}>{title}</h1>
        </header>
        <div className="provider-content">{children}</div>
      </main>
    </div>
  );
}
