import { ActionButton, GaiaInfoButton, Pictogram } from '@gaia/ui';
import type { ReactNode } from 'react';
import './provider-console.css';

export function ProviderConsole({ title, titleInfo, titleInfoLabel, csrf, home, section, children }: {
  title: string;
  titleInfo?: ReactNode;
  titleInfoLabel?: string;
  csrf: string;
  home?: boolean;
  section?: 'service-ia';
  children: ReactNode;
}) {
  return (
    <div className="gaia-screen provider-console">
      <a className="provider-skip" href="#main-title">Aller au contenu</a>
      <aside className="provider-sidebar">
        <a className="provider-brand" href="/" aria-label="Gaia — Console fournisseur">
          <img src="/gaia.svg" alt="" />
          <span>Console fournisseur</span>
        </a>
        <nav aria-label="Console fournisseur">
          <a className={`provider-control${section ? '' : ' provider-current'}`} href="/" aria-current={home ? 'page' : undefined}>
            <Pictogram name="admin" /> Espaces
          </a>
          <a className={`provider-control${section === 'service-ia' ? ' provider-current' : ''}`} href="/service-ia" aria-current={section === 'service-ia' ? 'page' : undefined}>
            <Pictogram name="conv" /> Service IA
          </a>
        </nav>
        <form className="provider-logout" action="/api/logout" method="post">
          <input type="hidden" name="csrf" value={csrf} />
          <ActionButton type="submit" size="sm">Se déconnecter</ActionButton>
        </form>
      </aside>
      <main className="provider-main">
        <header className="provider-topbar">
          <h1 id="main-title" tabIndex={-1}>{title}</h1>
          {titleInfo && (
            <GaiaInfoButton label={titleInfoLabel ?? `Informations sur ${title}`}>
              {titleInfo}
            </GaiaInfoButton>
          )}
        </header>
        <div className="provider-content">{children}</div>
      </main>
    </div>
  );
}
