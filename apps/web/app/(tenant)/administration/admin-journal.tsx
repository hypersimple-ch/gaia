"use client";

import { ActionToast } from "@gaia/ui";
import { Table } from "@heroui/react";
import { AdminDate, AdminLoadError, AdminRefresh, AdminSkeleton, AdminTable, adminRefreshError, useAdminData, useCompactAdminTable } from "./admin-data";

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
  const { data, reveal, loading, status, reload } = useAdminData<{ events: AdminEvent[] }>("journal");
  const compactTable = useCompactAdminTable();
  const refreshFailed = data !== undefined && status !== undefined;
  return (
    <section className="tenant-admin-section">
      <div className="tenant-admin-section-head">
        <div>
          <h2 id="admin-journal-heading">Journal des changements</h2>
          <p className="secondary">Changements administratifs des 90 derniers jours. Les dates sont affichées à l’heure suisse.</p>
        </div>
        {data && <AdminRefresh retry={reload} loading={loading} failed={refreshFailed} />}
      </div>
      {!data ? (status !== undefined ? <AdminLoadError status={status} retry={reload} loading={loading} />
        : <AdminSkeleton section="journal" />)
        : !data.events.length ? <p className={`secondary${reveal ? " tenant-admin-reveal" : ""}`}>Aucun changement administratif n’a encore été enregistré.</p>
        : (
          <div className={reveal ? "tenant-admin-reveal" : undefined}>
          <AdminTable heading="admin-journal-heading" className="tenant-admin-journal">
            <Table.Header>
              <Table.Column>Date</Table.Column><Table.Column>Par</Table.Column>
              <Table.Column isRowHeader>Changement</Table.Column>{!compactTable && <Table.Column>Adresse concernée</Table.Column>}
            </Table.Header>
            <Table.Body>
              {data.events.map(event => (
                <Table.Row key={event.id} id={event.id}>
                  <Table.Cell><AdminDate value={event.occurredAt} journal /></Table.Cell>
                  <Table.Cell data-label="Par">{event.actorEmail}</Table.Cell>
                  <Table.Cell>
                    {actions[event.action]}
                    {compactTable && <span className="tenant-admin-cell-detail">{event.targetEmail}</span>}
                    {event.reason && <span className="tenant-admin-journal-reason">Motif : {event.reason}</span>}
                  </Table.Cell>
                  {!compactTable && <Table.Cell data-label="Adresse concernée">{event.targetEmail}</Table.Cell>}
                </Table.Row>
              ))}
            </Table.Body>
          </AdminTable>
          </div>
        )}
      <ActionToast message={!loading && refreshFailed ? adminRefreshError : undefined} error />
    </section>
  );
}
