// The tabs of the administration and the one an address shows: shared with « Donner votre avis », which joins
// the page the person is on.
export const adminTabs = [
  { id: "users", label: "Utilisateurs", href: "/administration" },
  { id: "credits", label: "Crédits", href: "/administration?onglet=credits" },
  { id: "journal", label: "Journal", href: "/administration?onglet=journal" },
] as const;

export function activeAdminTab(params: { getAll(name: string): string[] }) {
  const requested = params.getAll("onglet");
  return (requested.length === 1 && adminTabs.find(tab => tab.id === requested[0])) || adminTabs[0];
}
