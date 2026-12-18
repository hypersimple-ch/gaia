import { createSidebarPreference } from "@gaia/ui";

// Whether the sidebar of the application is folded into its rail (#326): kept by the browser in a cookie of
// its own. The console keeps its own, under another name.
export const sidebarPreference = createSidebarPreference("gaia_app_sidebar");
