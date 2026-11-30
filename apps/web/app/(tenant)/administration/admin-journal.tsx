"use client";

import { AdminDate, AdminLoadError, useAdminData } from "./admin-data";

const actions = {
  invitation_created: "Invitation créée",
  invitation_resent: "Invitation renouvelée",
  invitation_cancelled: "Invitation annulée",
  invitation_rights_changed: "Droits de l’invitation modifiés",
  invitation_accepted: "Invitation acceptée",
  member_rights_changed: "Droits du membre modifiés",
  member_budget_changed: "Budget individuel modifié",
};

type AdminEvent = {
  id: string;
  occurredAt: string;
  actorEmail: string;
  action: keyof typeof actions;
  targetEmail: string;
  reason: string | null;
};

export function AdminJournal() {
  const { data, loading, status, reload } = useAdminData<{ events: AdminEvent[] }>("journal");
  return (
    <section className="tenant-admin-section">
      <div>
        <h2 id="admin-journal-heading">Journal des changements</h2>
        <p className="secondary">Changements administratifs des 90 derniers jours. Les dates sont affichées à l’heure suisse.</p>
      </div>
      {loading ? <p className="secondary" role="status">Chargement du journal…</p>
        : status !== undefined ? <AdminLoadError status={status} retry={reload} />
        : !data?.events.length ? <p className="secondary">Aucun changement administratif n’a encore été enregistré.</p>
        : (
          <div className="tenant-admin-table-scroll" role="region" aria-labelledby="admin-journal-heading" tabIndex={0}>
            <table className="tenant-admin-table tenant-admin-journal" role="table" aria-labelledby="admin-journal-heading">
              <thead>
                <tr><th scope="col">Date</th><th scope="col">Par</th><th scope="col">Changement</th><th scope="col" className="tenant-admin-journal-target">Adresse concernée</th></tr>
              </thead>
              <tbody role="rowgroup">
                {data.events.map(event => (
                  <tr key={event.id} role="row">
                    <td role="cell"><AdminDate value={event.occurredAt} journal /></td>
                    <td role="cell" data-label="Par">{event.actorEmail}</td>
                    <th scope="row" role="rowheader">
                      {actions[event.action]}
                      <span className="tenant-admin-journal-detail">{event.targetEmail}</span>
                      {event.reason && <span className="tenant-admin-journal-reason">Motif : {event.reason}</span>}
                    </th>
                    <td role="cell" className="tenant-admin-journal-target" data-label="Adresse concernée">{event.targetEmail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}
