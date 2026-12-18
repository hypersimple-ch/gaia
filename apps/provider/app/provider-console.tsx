import { GaiaInfoButton } from '@gaia/ui';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { sidebarPreference } from '../lib/sidebar-preference';
import { ProviderSidebar, type ProviderSection } from './provider-sidebar';
import './provider-console.css';

export async function ProviderConsole({ title, titleInfo, titleInfoLabel, csrf, email, home, section, topbarAction, children }: {
  title: string;
  titleInfo?: ReactNode;
  titleInfoLabel?: string;
  csrf: string;
  email: string;
  home?: boolean;
  section?: ProviderSection;
  topbarAction?: ReactNode;
  children: ReactNode;
}) {
  // The bar arrives folded into its rail for a browser that kept it so (lib/sidebar-preference).
  const sidebarCollapsed = sidebarPreference.collapsedIn((await headers()).get('cookie'));
  return (
    <div className="gaia-screen provider-console">
      <a className="provider-skip" href="#main-title">Aller au contenu</a>
      <ProviderSidebar csrf={csrf} email={email} home={home} section={section} defaultCollapsed={sidebarCollapsed} />
      <main className="provider-main">
        <header className="provider-topbar">
          <div className="provider-topbar-heading">
            <h1 id="main-title" tabIndex={-1}>{title}</h1>
            {titleInfo && (
              <GaiaInfoButton label={titleInfoLabel ?? `Informations sur ${title}`}>
                {titleInfo}
              </GaiaInfoButton>
            )}
          </div>
          {topbarAction && <div className="provider-topbar-actions">{topbarAction}</div>}
        </header>
        <div className="provider-content">{children}</div>
      </main>
    </div>
  );
}
