import { GaiaScreen } from "@gaia/ui";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { getBranding } from "../../lib/backend";

export default async function TenantLayout({ children }: { children: ReactNode }) {
  await connection();
  return <GaiaScreen branding={{ kind: "enterprise", ...await getBranding() }}>{children}</GaiaScreen>;
}
