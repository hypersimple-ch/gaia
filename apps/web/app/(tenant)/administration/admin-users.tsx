"use client";

import { ActionButton, ActionToast, Pictogram, restoreTriggerFocus } from "@gaia/ui";
import { Table } from "@heroui/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AdminDate, AdminLoadError, AdminRefresh, AdminTable, adminRefreshError, useAdminData, useCompactAdminTable, type Invitation, type Member, type Rights } from "./admin-data";
import { UserActionDialog, type UserAction } from "./user-action-dialog";

function RightsBadges({ role, designer }: Rights) {
  return <div className="tenant-admin-rights">
    {role === "admin" ? <span className="tenant-admin-badge">Administrateur</span> : <span>Membre</span>}
    {designer && <span className="tenant-admin-badge">Designer</span>}
  </div>;
}

export function AdminUsers({ currentEmail }: { currentEmail: string }) {
  const { data, status, loading, reload, denyAccess } = useAdminData<{ members: Member[]; invitations: Invitation[] }>("users");
  const compactTable = useCompactAdminTable();
  const [action, setAction] = useState<UserAction>();
  const [notice, setNotice] = useState<string>();
  const [refreshDismissed, setRefreshDismissed] = useState(false);
  const inviteButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreToInvite = useRef(false);
  const now = Date.now();
  const pendingCount = data?.invitations.filter(invitation => Date.parse(invitation.expiresAt) > now).length ?? 0;
  const adminCount = data?.members.filter(member => member.role === "admin").length ?? 0;
  const refreshFailed = data !== undefined && status !== undefined;
  const refreshFeedback = !refreshDismissed && refreshFailed
    ? (notice ? `${notice} ${adminRefreshError}` : adminRefreshError)
    : undefined;

  const close = useCallback(() => {
    const source = trigger.current;
    setAction(undefined);
    // HeroUI can return focus to the grid row instead of the action that opened the dialog.
    requestAnimationFrame(() => {
      restoreTriggerFocus(restoreToInvite.current || !source?.isConnected ? inviteButton.current : source);
      restoreToInvite.current = false;
    });
  }, []);

  useEffect(() => {
    const source = trigger.current;
    if (!data || action || !source || source.isConnected) return;
    trigger.current = null;
    if (document.activeElement === document.body) inviteButton.current?.focus();
  }, [action, data]);

  function open(element: Element, next: UserAction) {
    if (loading || !(element instanceof HTMLButtonElement)) return;
    trigger.current = element;
    element.focus({ preventScroll: true });
    setNotice(undefined);
    setAction(next);
  }

  function refresh() {
    setRefreshDismissed(false);
    reload();
  }

  function changed(message: string) {
    restoreToInvite.current = action?.kind === "cancel";
    setNotice(message);
    refresh();
  }

  if (!data) {
    return status !== undefined ? <AdminLoadError status={status} retry={reload} loading={loading} />
      : <p className="secondary" role="status">Chargement des membres et des invitations…</p>;
  }

  return (
    <div className="tenant-admin-users">
      <section className="tenant-admin-section">
        <div className="tenant-admin-section-head">
          <div>
            <h2 id="admin-members-heading">Membres</h2>
            <p className="secondary">{data.members.length === 1 ? "1 membre" : `${data.members.length} membres`} · {pendingCount === 1 ? "1 invitation en attente" : `${pendingCount} invitations en attente`}</p>
          </div>
          <div className="tenant-admin-toolbar">
            <AdminRefresh retry={() => { setNotice(undefined); refresh(); }} loading={loading} failed={refreshFailed} />
            <ActionButton type="button" variant="ghost" className="gaia-modal-button gaia-modal-button--primary" aria-haspopup="dialog"
              ref={inviteButton} aria-disabled={loading || undefined} onPress={event => open(event.target, { kind: "create" })}>
              <Pictogram name="plus" /> Inviter une personne
            </ActionButton>
          </div>
        </div>
        {data.members.length ? (
          <AdminTable heading="admin-members-heading" className="tenant-admin-members">
            <Table.Header>
              <Table.Column isRowHeader>Adresse e-mail</Table.Column><Table.Column>Droits</Table.Column><Table.Column>Actions</Table.Column>
            </Table.Header>
            <Table.Body>
              {data.members.map(member => (
                <Table.Row key={member.id} id={member.id}>
                  <Table.Cell><span id={`admin-member-${member.id}`}>{member.email}{member.email === currentEmail && <span className="tenant-admin-you">Vous</span>}</span></Table.Cell>
                  <Table.Cell><RightsBadges {...member} /></Table.Cell>
                  <Table.Cell><ActionButton type="button" variant="ghost" className="tenant-admin-row-action" aria-haspopup="dialog" aria-disabled={loading || undefined}
                    aria-describedby={`admin-member-${member.id}`} onPress={event => open(event.target, {
                      kind: "member-rights", target: member, lastAdmin: member.role === "admin" && adminCount === 1,
                    })}>Modifier les droits</ActionButton></Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </AdminTable>
        ) : <p className="secondary">Aucun membre dans cet espace.</p>}
      </section>
      <section className="tenant-admin-section">
        <div>
          <h2 id="admin-invitations-heading">Invitations</h2>
          {data.invitations.length > 0 && <p className="secondary">Pour corriger une adresse, annulez son invitation puis créez-en une nouvelle.</p>}
        </div>
        {data.invitations.length ? (
          <AdminTable heading="admin-invitations-heading" className={`tenant-admin-invitations${compactTable ? " tenant-admin-invitations--compact" : ""}`}>
            <Table.Header>
              <Table.Column isRowHeader>Adresse e-mail</Table.Column><Table.Column>Droits prévus</Table.Column>
              {!compactTable && <Table.Column>Lien créé le</Table.Column>}<Table.Column>Expiration</Table.Column><Table.Column>Actions</Table.Column>
            </Table.Header>
            <Table.Body>
              {data.invitations.map(invitation => {
                const expired = Date.parse(invitation.expiresAt) <= now;
                const targetId = `admin-invitation-${invitation.id}`;
                return (
                  <Table.Row key={invitation.id} id={invitation.id}>
                    <Table.Cell>
                      <span id={targetId}>{invitation.email}</span>
                      {compactTable && <span className="tenant-admin-cell-detail">Lien créé le : <AdminDate value={invitation.sentAt} /></span>}
                    </Table.Cell>
                    <Table.Cell><RightsBadges {...invitation} /></Table.Cell>
                    {!compactTable && <Table.Cell data-label="Lien créé le"><AdminDate value={invitation.sentAt} /></Table.Cell>}
                    <Table.Cell data-label="Expiration"><AdminDate value={invitation.expiresAt} />{expired && <div className="secondary">Lien expiré</div>}</Table.Cell>
                    <Table.Cell><div className="tenant-admin-row-actions">
                      <ActionButton type="button" variant="ghost" className="tenant-admin-row-action" aria-haspopup="dialog" aria-disabled={loading || undefined}
                        aria-describedby={targetId} onPress={event => open(event.target, { kind: "invitation-rights", target: invitation })}>Modifier les droits</ActionButton>
                      <ActionButton type="button" variant="ghost" className="tenant-admin-row-action" aria-haspopup="dialog" aria-disabled={loading || undefined}
                        aria-describedby={targetId} onPress={event => open(event.target, { kind: "resend", target: invitation })}>Renvoyer</ActionButton>
                      <ActionButton type="button" variant="ghost" className="tenant-admin-row-action" aria-haspopup="dialog" aria-disabled={loading || undefined}
                        aria-describedby={targetId} onPress={event => open(event.target, { kind: "cancel", target: invitation })}>Annuler l’invitation</ActionButton>
                    </div></Table.Cell>
                  </Table.Row>
                );
              })}
            </Table.Body>
          </AdminTable>
        ) : <p className="secondary">Aucune invitation n’attend de réponse.</p>}
      </section>
      <ActionToast message={action || loading ? undefined : refreshFailed ? refreshFeedback : notice}
        error={refreshFailed} href={notice ? "/administration?onglet=journal" : undefined} linkLabel="Voir le journal"
        onDismiss={refreshFailed ? () => setRefreshDismissed(true) : undefined} />
      {action && <UserActionDialog action={action} currentEmail={currentEmail} onChanged={changed} onRefresh={refresh}
        onAccessLost={denyAccess} onClose={close} />}
    </div>
  );
}
