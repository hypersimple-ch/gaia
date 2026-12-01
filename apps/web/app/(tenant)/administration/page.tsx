import { GaiaPanel, Pictogram } from "@gaia/ui";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getMember } from "../../../lib/backend";
import { AdminCredits } from "./admin-credits";
import { AdminJournal } from "./admin-journal";
import { AdminUsers } from "./admin-users";
import "./administration.css";

export const metadata: Metadata = { title: "Administration" };

export default async function AdministrationPage({ searchParams }: {
  searchParams: Promise<{ onglet?: string | string[] }>;
}) {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/connexion");
  const member = await getMember(cookie);
  if (!member) redirect("/connexion");
  if (member.role !== "admin") redirect("/");

  const tab = (await searchParams).onglet;
  const journal = tab === "journal";
  const credits = tab === "credits";
  return (
    <div className="tenant-admin">
      <a className="tenant-admin-back" href="/"><Pictogram name="gauche" /> Espace de travail</a>
      <GaiaPanel headingId="administration-heading" title="Administration">
        <nav className="tenant-admin-tabs" aria-label="Administration">
          <a href="/administration" aria-current={!journal && !credits ? "page" : undefined}>Utilisateurs</a>
          <a href="/administration?onglet=credits" aria-current={credits ? "page" : undefined}>Crédits</a>
          <a href="/administration?onglet=journal" aria-current={journal ? "page" : undefined}>Journal</a>
        </nav>
        {journal ? <AdminJournal /> : credits ? <AdminCredits /> : <AdminUsers currentEmail={member.email} />}
      </GaiaPanel>
    </div>
  );
}
