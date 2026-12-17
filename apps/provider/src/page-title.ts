import { workspaceSectionLabels, type WorkspaceSection } from './workspace-sheet.ts';

// The tab of the browser names the page, then the product (DESIGN.md, « Composants interactifs »).
export function consoleTabTitle(...page: string[]) {
  return [...page, 'Console Gaia'].join(' · ');
}

// A fiche d’espace names the espace, then its tab: « Cabinet des Alpes · Accès · Console Gaia ».
export function workspaceSheetTabTitle(name: string, section: WorkspaceSection) {
  return consoleTabTitle(name, workspaceSectionLabels[section]);
}
