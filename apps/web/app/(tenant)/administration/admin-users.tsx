"use client";

import { Pictogram } from "@gaia/ui";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { AdminDate, AdminLoadError, useAdminData, type Invitation, type Member, type Rights } from "./admin-data";
import { UserActionDialog, type UserAction } from "./user-action-dialog";

function RightsBadges({ role, designer }: Rights) {
  return <div className="tenant-admin-rights">
    {role === "admin" ? <span className="tenant-admin-badge">Administrateur</span> : <span>Membre</span>}
    {designer && <span className="tenant-admin-badge">Designer</span>}
  </div>;
}

export function AdminUsers({ currentEmail }: { currentEmail: string }) {
  const { data, status, loading, reload } = useAdminData<{ members: Member[]; invitations: Invitation[] }>("users");
  const [action, setAction] = useState<UserAction>();
  const [notice, setNotice] = useState("");
  const [feedbackFocused, setFeedbackFocused] = useState(false);
  const inviteButton = useRef<HTMLButtonElement>(null);
  const now = Date.now();
  const pendingCount = data?.invitations.filter(invitation => Date.parse(invitation.expiresAt) > now).length ?? 0;
  const adminCount = data?.members.filter(member => member.role === "admin").length ?? 0;
  const feedback = !action && status !== 401 && status !== 403 ? notice : "";

  useEffect(() => {
    if (!feedback || feedbackFocused) return;
    const timeout = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timeout);
  }, [feedback, feedbackFocused]);

  function open(event: MouseEvent<HTMLButtonElement>, next: UserAction) {
    if (loading) return;
    event.currentTarget.focus({ preventScroll: true });
    setNotice("");
    setAction(next);
  }

  function changed(message: string) {
    setNotice(message);
    reload();
  }

  return (
    <div className="tenant-admin-users">
      {status !== undefined && <AdminLoadError status={status} retry={reload} />}
      {!data ? loading && <p className="secondary" role="status">Chargement des membres et des invitations…</p> : (
        <>
          <section className="tenant-admin-section">
            <div className="tenant-admin-section-head">
              <div>
                <h2 id="admin-members-heading">Membres</h2>
                <p className="secondary">{data.members.length === 1 ? "1 membre" : `${data.members.length} membres`} · {pendingCount === 1 ? "1 invitation en attente" : `${pendingCount} invitations en attente`}</p>
              </div>
              <button type="button" className="gaia-modal-button gaia-modal-button--primary" aria-haspopup="dialog"
                ref={inviteButton} aria-disabled={loading} onClick={event => open(event, { kind: "create" })}>
                <Pictogram name="plus" /> Inviter une personne
              </button>
            </div>
            {data.members.length ? (
              <div className="tenant-admin-table-scroll" role="region" aria-labelledby="admin-members-heading" tabIndex={0}>
                <table className="tenant-admin-table tenant-admin-members" role="table" aria-labelledby="admin-members-heading">
                  <thead><tr><th scope="col">Adresse e-mail</th><th scope="col">Droits</th><th scope="col">Actions</th></tr></thead>
                  <tbody role="rowgroup">
                    {data.members.map(member => (
                      <tr key={member.id} role="row">
                        <th scope="row" role="rowheader" id={`admin-member-${member.id}`}>{member.email}{member.email === currentEmail && <span className="tenant-admin-you">Vous</span>}</th>
                        <td role="cell"><RightsBadges {...member} /></td>
                        <td role="cell"><button type="button" className="tenant-admin-row-action" aria-haspopup="dialog" aria-disabled={loading}
                          aria-describedby={`admin-member-${member.id}`} onClick={event => open(event, {
                            kind: "member-rights", target: member, lastAdmin: member.role === "admin" && adminCount === 1,
                          })}>Modifier les droits</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="secondary">Aucun membre dans cet espace.</p>}
          </section>
          <section className="tenant-admin-section">
            <div>
              <h2 id="admin-invitations-heading">Invitations</h2>
              {data.invitations.length > 0 && <p className="secondary">Pour corriger une adresse, annulez son invitation puis créez-en une nouvelle.</p>}
            </div>
            {data.invitations.length ? (
              <div className="tenant-admin-table-scroll" role="region" aria-labelledby="admin-invitations-heading" tabIndex={0}>
                <table className="tenant-admin-table tenant-admin-invitations" role="table" aria-labelledby="admin-invitations-heading">
                  <thead><tr><th scope="col">Adresse e-mail</th><th scope="col">Droits prévus</th><th scope="col" className="tenant-admin-invitation-sent">Lien créé le</th><th scope="col">Expiration</th><th scope="col">Actions</th></tr></thead>
                  <tbody role="rowgroup">
                    {data.invitations.map(invitation => {
                      const expired = Date.parse(invitation.expiresAt) <= now;
                      return (
                        <tr key={invitation.id} role="row">
                          <th scope="row" role="rowheader" id={`admin-invitation-${invitation.id}`}>{invitation.email}</th>
                          <td role="cell"><RightsBadges {...invitation} /></td>
                          <td role="cell" className="tenant-admin-invitation-sent" data-label="Lien créé le"><AdminDate value={invitation.sentAt} /></td>
                          <td role="cell" data-label="Expiration"><AdminDate value={invitation.expiresAt} />{expired && <div className="secondary">Lien expiré</div>}</td>
                          <td role="cell"><div className="tenant-admin-row-actions">
                            <button type="button" className="tenant-admin-row-action" aria-haspopup="dialog" aria-disabled={loading}
                              aria-describedby={`admin-invitation-${invitation.id}`}
                              onClick={event => open(event, { kind: "invitation-rights", target: invitation })}>Modifier les droits</button>
                            <button type="button" className="tenant-admin-row-action" aria-haspopup="dialog" aria-disabled={loading}
                              aria-describedby={`admin-invitation-${invitation.id}`}
                              onClick={event => open(event, { kind: "resend", target: invitation })}>Renvoyer</button>
                            <button type="button" className="tenant-admin-row-action" aria-haspopup="dialog" aria-disabled={loading}
                              aria-describedby={`admin-invitation-${invitation.id}`}
                              onClick={event => open(event, { kind: "cancel", target: invitation })}>Annuler l’invitation</button>
                          </div></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="secondary">Aucune invitation n’attend de réponse.</p>}
          </section>
        </>
      )}
      <div className={feedback ? "tenant-admin-feedback notice" : "tenant-admin-feedback"}>
        <p className="tenant-admin-feedback-status" role="status">
          {feedback && <><Pictogram name="coche" className="auth-pictogram" /><span>{feedback}</span></>}
        </p>
        {feedback && <a href="/administration?onglet=journal"
          onFocus={() => setFeedbackFocused(true)} onBlur={() => setFeedbackFocused(false)}>Voir le journal</a>}
      </div>
      {action && <UserActionDialog action={action} currentEmail={currentEmail} onChanged={changed} onRefresh={reload}
        onClose={() => setAction(undefined)} focusAfterCancel={() => inviteButton.current?.focus({ preventScroll: true })} />}
    </div>
  );
}
