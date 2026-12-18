import { createSidebarPreference } from '@gaia/ui';

// Whether the sidebar of the console is folded into its rail (#326): kept by the browser in a cookie of its
// own. The application keeps its own, under another name: folding one bar never folds the other, even where
// both are served by the same host.
export const sidebarPreference = createSidebarPreference('gaia_provider_sidebar');
