import { GaiaPanel, Pictogram } from "@gaia/ui";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getMember } from "../../../lib/backend";
import { AdminNavigation } from "./admin-navigation";
import "./administration.css";

export const metadata: Metadata = { title: "Administration" };

export default async function AdministrationPage() {
  const cookie = (await headers()).get("cookie");
  if (!cookie) redirect("/connexion");
  const member = await getMember(cookie);
  if (!member) redirect("/connexion");
  if (member.role !== "admin") redirect("/");

  return (
    <div className="tenant-admin">
      <a className="tenant-admin-back" href="/"><Pictogram name="gauche" /> Espace de travail</a>
      <GaiaPanel headingId="administration-heading" title="Administration">
        <AdminNavigation currentEmail={member.email} />
      </GaiaPanel>
    </div>
  );
}
