"use client";

import { Notice, Pictogram } from "@gaia/ui";
import { Button } from "react-aria-components";
import { useState } from "react";
import type { CreditAlert } from "../../lib/backend";
import "./credit-notice.css";

type Scope = "company" | "individual";
const cycleDate = new Intl.DateTimeFormat("fr-CH", { dateStyle: "long", timeZone: "UTC" });

export function CreditNotices({ alerts, scope }: { alerts: CreditAlert[]; scope: Scope }) {
  return alerts.map(alert => <CreditNotice key={alert.id} alert={alert} scope={scope} />);
}

function CreditNotice({ alert: { id, startsOn, endsOn }, scope }: { alert: CreditAlert; scope: Scope }) {
  const [dismissed, setDismissed] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function acknowledge() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/credits/alerts/${id}/acknowledge`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });
      if (response.status === 204 || response.status === 404) setDismissed(true);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  if (dismissed) return null;
  return (
    <div className="credit-notice">
      <div className="credit-notice-content">
        <Pictogram name="alerte" className="auth-pictogram" />
        <p role="status">{scope === "company"
          ? "L’entreprise a atteint 80 % de son enveloppe de crédits IA."
          : "Vous avez atteint 80 % de votre budget de crédits IA."}{" "}
          Cycle ouvert le <time dateTime={startsOn}>{cycleDate.format(new Date(startsOn))}</time>,
          fin le <time dateTime={endsOn}>{cycleDate.format(new Date(endsOn))}</time>.</p>
        <Button type="button" className="gaia-modal-button" isPending={pending} onPress={acknowledge}>
          {pending ? "Enregistrement…" : "Marquer comme lue"}
        </Button>
      </div>
      {failed && <Notice error>Impossible de marquer cette alerte comme lue. Réessayez.</Notice>}
    </div>
  );
}
