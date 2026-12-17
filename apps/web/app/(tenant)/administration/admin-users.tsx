"use client";

import { ActionButton, ActionToast, Cell, Column, GaiaModalPresence, GaiaTable, GaiaTableAction, Pictogram, Row, TableBody, TableHeader, restoreTriggerFocus } from "@gaia/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AdminDate, AdminLoadError, AdminRefresh, AdminSkeleton, adminRefreshError, useAdminData, useCompactAdminTable, type Invitation, type Member, type Rights } from "./admin-data";
import { UserActionDialog, type UserAction } from "./user-action-dialog";

function RightsBadges({ role, designer }: Rights) {
  return <div className="tenant-admin-rights">
    {role === "admin" ? <span className="tenant-admin-badge">Administrateur</span> : <span>Membre</span>}
    {designer && <span className="tenant-admin-badge">Designer</span>}
  </div>;
}

export function AdminUsers({ currentEmail }: { currentEmail: string }) {
  const { data, reveal, status, loading, reload, denyAccess } = useAdminData<{ members: Member[]; invitations: Invitation[] }>("users");
  const compactTable = useCompactAdminTable();
  const [action, setAction] = useState<UserAction>();
  const [notice, setNotice] = useState<string>();
  const [refreshDismissed, setRefreshDismissed] = useState(false);
  const inviteButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const now = Date.now();
  const pendingCount = data?.invitations.filter(invitation => Date.parse(invitation.expiresAt) > now).length ?? 0;
  const adminCount = data?.members.filter(member => member.role === "admin").length ?? 0;
  const refreshFailed = data !== undefined && status !== undefined;
  const showRefreshError = !loading && !refreshDismissed && refreshFailed;

  const close = useCallback(() => {
    const source = trigger.current;
    // Close the dialog before restoring focus: it then plays its exit, inert, and its focus scope gives the focus
    // back to the trigger once it has left. A focus already lost (on the page, or on the row of the grid) goes back
    // to the trigger at once.
    flushSync(() => setAction(undefined));
    if (!source?.isConnected || source.ownerDocument.hidden) return;
    const active = source.ownerDocument.activeElement;
    if (active === source.ownerDocument.body || (active?.contains(source) && active.matches('[role="row"], [role="gridcell"]'))) {
      source.focus({ preventScroll: true });
    }
  }, []);

  // A successful refresh can remove the trigger after the dialog has closed.
  useEffect(() => {
    const source = trigger.current;
    if (!data || action || !source || source.isConnected) return;
    trigger.current = null;
    restoreTriggerFocus(inviteButton.current);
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
    setNotice(message);
    refresh();
  }

  if (!data) {
    return (
      <section className="tenant-admin-section">
        <h2>Membres</h2>
        {status !== undefined ? <AdminLoadError status={status} retry={reload} loading={loading} />
          : <AdminSkeleton section="users" />}
      </section>
    );
  }

  return (
    <div className={`tenant-admin-users${reveal ? " tenant-admin-reveal" : ""}`}>
      <section className="tenant-admin-section">
        <div className="tenant-admin-section-head">
          <div>
            <h2 id="admin-members-heading">Membres</h2>
            <p className="secondary">{data.members.length === 1 ? "1 membre" : `${data.members.length} membres`} · {pendingCount === 1 ? "1 invitation en attente" : `${pendingCount} invitations en attente`}</p>
          </div>
          <div className="tenant-admin-toolbar">
            <AdminRefresh retry={refresh} loading={loading} failed={refreshFailed} />
            <ActionButton type="button" variant="primary" size="md" aria-haspopup="dialog"
              ref={inviteButton} aria-disabled={loading || undefined} onPress={event => open(event.target, { kind: "create" })}>
              <Pictogram name="plus" /> Inviter une personne
            </ActionButton>
          </div>
        </div>
        {data.members.length ? (
          <GaiaTable heading="admin-members-heading" className="tenant-admin-members">
            <TableHeader>
              <Column isRowHeader>Adresse e-mail</Column><Column>Droits</Column><Column>Actions</Column>
            </TableHeader>
            <TableBody>
              {data.members.map(member => (
                <Row key={member.id} id={member.id}>
                  <Cell><span id={`admin-member-${member.id}`}>{member.email}{member.email === currentEmail && <span className="tenant-admin-you">Vous</span>}</span></Cell>
                  <Cell><RightsBadges {...member} /></Cell>
                  <Cell><GaiaTableAction aria-haspopup="dialog" aria-disabled={loading || undefined}
                    aria-describedby={`admin-member-${member.id}`} onPress={event => open(event.target, {
                      kind: "member-rights", target: member, lastAdmin: member.role === "admin" && adminCount === 1,
                    })}>Modifier les droits</GaiaTableAction></Cell>
                </Row>
              ))}
            </TableBody>
          </GaiaTable>
        ) : <p className="secondary">Aucun membre dans cet espace.</p>}
      </section>
      <section className="tenant-admin-section">
        <div>
          <h2 id="admin-invitations-heading">Invitations</h2>
          {data.invitations.length > 0 && <p className="secondary">Pour corriger une adresse, annulez son invitation puis créez-en une nouvelle.</p>}
        </div>
        {data.invitations.length ? (
          <GaiaTable heading="admin-invitations-heading" className={`tenant-admin-invitations${compactTable ? " tenant-admin-invitations--compact" : ""}`}>
            <TableHeader>
              <Column isRowHeader>Adresse e-mail</Column><Column>Droits prévus</Column>
              {!compactTable && <Column>Lien créé le</Column>}<Column>Expiration</Column><Column>Actions</Column>
            </TableHeader>
            <TableBody>
              {data.invitations.map(invitation => {
                const expired = Date.parse(invitation.expiresAt) <= now;
                const targetId = `admin-invitation-${invitation.id}`;
                return (
                  <Row key={invitation.id} id={invitation.id}>
                    <Cell>
                      <span id={targetId}>{invitation.email}</span>
                      {compactTable && <span className="tenant-admin-cell-detail">Lien créé le : <AdminDate value={invitation.sentAt} /></span>}
                    </Cell>
                    <Cell><RightsBadges {...invitation} /></Cell>
                    {!compactTable && <Cell data-label="Lien créé le"><AdminDate value={invitation.sentAt} /></Cell>}
                    <Cell data-label="Expiration"><AdminDate value={invitation.expiresAt} />{expired && <div className="secondary">Lien expiré</div>}</Cell>
                    <Cell><div className="tenant-admin-row-actions">
                      <GaiaTableAction aria-haspopup="dialog" aria-disabled={loading || undefined}
                        aria-describedby={targetId} onPress={event => open(event.target, { kind: "invitation-rights", target: invitation })}>Modifier les droits</GaiaTableAction>
                      <GaiaTableAction aria-haspopup="dialog" aria-disabled={loading || undefined}
                        aria-describedby={targetId} onPress={event => open(event.target, { kind: "resend", target: invitation })}>Renvoyer</GaiaTableAction>
                      <GaiaTableAction aria-haspopup="dialog" aria-disabled={loading || undefined}
                        aria-describedby={targetId} onPress={event => open(event.target, { kind: "cancel", target: invitation })}>Annuler l’invitation</GaiaTableAction>
                    </div></Cell>
                  </Row>
                );
              })}
            </TableBody>
          </GaiaTable>
        ) : <p className="secondary">Aucune invitation n’attend de réponse.</p>}
      </section>
      <ActionToast title={action ? undefined : notice ?? (showRefreshError ? adminRefreshError.title : undefined)}
        description={showRefreshError ? (notice ? "Actualisation impossible. " + adminRefreshError.description : adminRefreshError.description) : undefined}
        error={showRefreshError} href={notice ? "/administration?onglet=journal" : undefined} linkLabel="Voir le journal"
        onDismiss={() => {
          setNotice(undefined);
          if (showRefreshError) setRefreshDismissed(true);
        }} />
      <GaiaModalPresence value={action}>
        {(shown) => <UserActionDialog action={shown} currentEmail={currentEmail} onChanged={changed} onRefresh={refresh}
          onAccessLost={denyAccess} onClose={close} />}
      </GaiaModalPresence>
    </div>
  );
}
