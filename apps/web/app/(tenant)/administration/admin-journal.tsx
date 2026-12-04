"use client";

import { ActionToast, GaiaTable } from "@gaia/ui";
import { TableHeader, Column, TableBody, Row, Cell } from "react-aria-components";
import { AdminDate, AdminLoadError, AdminRefresh, AdminSkeleton, adminRefreshError, useAdminData, useCompactAdminTable } from "./admin-data";

const actions = {
  invitation_created: "Invitation créée",
  invitation_resent: "Invitation renouvelée",
  invitation_cancelled: "Invitation annulée",
  invitation_rights_changed: "Droits de l’invitation modifiés",
  invitation_accepted: "Invitation acceptée",
  member_rights_changed: "Droits du membre modifiés",
  member_budget_changed: "Budget individuel modifié",
  credit_envelope_changed: "Enveloppe de crédits ajustée par Gaia",
  next_budget_changed: "Budget du prochain cycle modifié",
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
  const { data, reveal, loading, status, reload } = useAdminData<{ events: AdminEvent[] }>("journal");
  const compactTable = useCompactAdminTable();
  const refreshFailed = data !== undefined && status !== undefined;
  return (
    <section className="tenant-admin-section">
      <div className="tenant-admin-section-head">
        <div>
          <h2 id="admin-journal-heading">Journal des changements</h2>
          <p className="secondary">Changements administratifs des 90 derniers jours. Les dates sont affichées à l’heure suisse. Le journal ne montre aucune conversation ni aucun document.</p>
        </div>
        {data && <AdminRefresh retry={reload} loading={loading} failed={refreshFailed} />}
      </div>
      {!data ? (status !== undefined ? <AdminLoadError status={status} retry={reload} loading={loading} />
        : <AdminSkeleton section="journal" />)
        : !data.events.length ? <p className={`secondary${reveal ? " tenant-admin-reveal" : ""}`}>Aucun changement administratif n’a encore été enregistré.</p>
        : (
          <div className={reveal ? "tenant-admin-reveal" : undefined}>
          <GaiaTable heading="admin-journal-heading" className="tenant-admin-journal">
            <TableHeader>
              <Column>Date</Column><Column>Par</Column>
              <Column isRowHeader>Changement</Column>{!compactTable && <Column>Adresse concernée</Column>}
            </TableHeader>
            <TableBody>
              {data.events.map(event => (
                <Row key={event.id} id={event.id}>
                  <Cell><AdminDate value={event.occurredAt} journal /></Cell>
                  <Cell data-label="Par">{event.actorEmail}</Cell>
                  <Cell>
                    {actions[event.action]}
                    {compactTable && <span className="tenant-admin-cell-detail">{event.targetEmail}</span>}
                    {event.reason && <span className="tenant-admin-journal-reason">Motif : {event.reason}</span>}
                  </Cell>
                  {!compactTable && <Cell data-label="Adresse concernée">{event.targetEmail}</Cell>}
                </Row>
              ))}
            </TableBody>
          </GaiaTable>
          <p className="tenant-admin-journal-summary secondary">
            {data.events.length === 1 ? "1 changement" : `${data.events.length} changements`}. Les plus anciens s’effacent après 90 jours.
          </p>
          </div>
        )}
      <ActionToast {...(!loading && refreshFailed ? adminRefreshError : {})} error />
    </section>
  );
}
