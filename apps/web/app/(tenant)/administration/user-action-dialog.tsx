"use client";

import { Notice, Pictogram } from "@gaia/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { AdminDate, type Invitation, type InvitationLink, type Member, type Rights } from "./admin-data";

export type UserAction =
  | { kind: "create" }
  | { kind: "member-rights"; target: Member; lastAdmin: boolean }
  | { kind: "invitation-rights" | "resend" | "cancel"; target: Invitation };

const text = {
  create: {
    title: "Inviter une personne",
    description: "La personne n’aura accès à l’espace qu’après avoir accepté. Son budget initial sera de zéro crédit.",
    submit: "Créer l’invitation",
    success: "Invitation créée.",
  },
  "member-rights": {
    title: "Modifier les droits",
    description: "Les nouveaux droits s’appliquent dès l’enregistrement.",
    submit: "Enregistrer",
    success: "Droits du membre enregistrés.",
  },
  "invitation-rights": {
    title: "Modifier les droits de l’invitation",
    description: "Ces droits seront accordés à l’acceptation. Le lien ne change pas.",
    submit: "Enregistrer",
    success: "Droits de l’invitation enregistrés.",
  },
  resend: {
    title: "Renvoyer l’invitation ?",
    description: "Un nouveau lien sera créé pour la même adresse, valable 14 jours. L’ancien lien ne fonctionnera plus. Vous devrez transmettre le nouveau lien.",
    submit: "Renvoyer",
    success: "Lien d’invitation renouvelé.",
  },
  cancel: {
    title: "Annuler l’invitation ?",
    description: "Le lien ne fonctionnera plus. Pour corriger l’adresse, créez ensuite une invitation avec la bonne adresse.",
    submit: "Annuler l’invitation",
    success: "Invitation annulée.",
  },
};

const errors: Partial<Record<string, string>> = {
  invitation_pending: "Une invitation est déjà en attente pour cette adresse. Vous pouvez la renvoyer depuis la liste.",
  member_exists: "Cette adresse appartient déjà à un membre de l’espace.",
  last_admin: "Nommez d’abord une autre personne administrateur avant de retirer ce droit.",
};

function operation(action: UserAction, fields: FormData) {
  const rights: Rights = {
    role: (action.kind === "member-rights" && action.lastAdmin) || fields.has("administrator") ? "admin" : "member",
    designer: fields.has("designer"),
  };
  const url = "/api/admin/invitations";
  switch (action.kind) {
    case "create": return { url, method: "POST", body: { ...rights, email: String(fields.get("email")).trim() } };
    case "member-rights":
    case "invitation-rights": {
      const body: Partial<Rights> = {};
      if (rights.role !== action.target.role) body.role = rights.role;
      if (rights.designer !== action.target.designer) body.designer = rights.designer;
      if (body.role === undefined && body.designer === undefined) return;
      const collection = action.kind === "member-rights" ? "/api/admin/members" : url;
      return { url: `${collection}/${encodeURIComponent(action.target.id)}`, method: "PATCH", body };
    }
    case "resend": return { url: `${url}/${encodeURIComponent(action.target.id)}/resend`, method: "POST" };
    case "cancel": return { url: `${url}/${encodeURIComponent(action.target.id)}`, method: "DELETE" };
  }
}

export function UserActionDialog({ action, currentEmail, onClose, onChanged, onRefresh, focusAfterCancel }: {
  action: UserAction;
  currentEmail: string;
  onClose: () => void;
  onChanged: (message: string) => void;
  onRefresh: () => void;
  focusAfterCancel: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const link = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const cancelledInvitation = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; email?: boolean }>();
  const [handoff, setHandoff] = useState<(InvitationLink & { email: string })>();
  const [copyStatus, setCopyStatus] = useState("");
  const content = text[action.kind];
  const target = action.kind === "create" ? undefined : action.target;
  const editRights = action.kind === "create" || action.kind === "member-rights" || action.kind === "invitation-rights";
  const lastAdmin = action.kind === "member-rights" && action.lastAdmin;

  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    function pageHide() {
      request.current?.abort();
      element.close();
    }
    window.addEventListener("pagehide", pageHide);
    return () => {
      request.current?.abort();
      window.removeEventListener("pagehide", pageHide);
    };
  }, []);

  useEffect(() => {
    if (handoff) heading.current?.focus();
  }, [handoff]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const fields = new FormData(event.currentTarget);
    const update = operation(action, fields);
    if (!update) {
      dialog.current?.close();
      return;
    }
    const { url, method, body } = update;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(url, {
        method, cache: "no-store", signal: controller.signal,
        ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        const code = payload?.error;
        if (controller.signal.aborted) return;
        setError({
          email: code === "invitation_pending" || code === "member_exists",
          message: (code && errors[code]) || (response.status === 401 ? "Votre session a expiré. Fermez cette fenêtre pour vous reconnecter."
            : response.status === 403 ? "Vous n’êtes pas autorisé à effectuer cette action."
            : response.status === 404 ? "Cette invitation ou ce membre n’est plus dans la liste."
            : "L’action n’a pas été confirmée. Vérifiez la liste avant de réessayer."),
        });
        if ([401, 403, 404].includes(response.status) || code === "last_admin") onRefresh();
        return;
      }
      if (action.kind === "create" || action.kind === "resend") {
        const data: InvitationLink = await response.json();
        if (controller.signal.aborted) return;
        setHandoff({ ...data, email: target?.email ?? String(fields.get("email")).trim() });
      } else {
        if (controller.signal.aborted) return;
        if (action.kind === "member-rights" && action.target.email === currentEmail && body?.role === "member") {
          window.location.replace("/");
          return;
        }
        cancelledInvitation.current = action.kind === "cancel";
        dialog.current?.close();
      }
      onChanged(content.success);
    } catch {
      if (!controller.signal.aborted) setError({ message: "L’action n’a pas été confirmée. Vérifiez la liste avant de réessayer." });
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }

  async function copyLink() {
    const input = link.current;
    if (!input) return;
    try {
      await navigator.clipboard.writeText(input.value);
      if (dialog.current?.open) setCopyStatus("Lien copié.");
    } catch {
      if (!dialog.current?.open) return;
      input.focus();
      input.select();
      setCopyStatus("Le lien est sélectionné. Copiez-le avec le raccourci de votre appareil.");
    }
  }

  return (
    <dialog ref={dialog} className="gaia-modal tenant-admin-dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}
      onCancel={event => { if (request.current) event.preventDefault(); }} onClose={() => {
        onClose();
        if (cancelledInvitation.current) focusAfterCancel();
      }}>
      <header className="gaia-modal-header">
        <h1 id={`${id}-title`} ref={heading} tabIndex={-1} className="gaia-modal-title">{handoff ? content.success : content.title}</h1>
        {(handoff || target) && <p>{handoff?.email ?? target?.email}</p>}
      </header>
      {handoff ? (
        <div className="gaia-form tenant-admin-dialog-content">
          <p id={`${id}-description`}>Copiez le lien et transmettez-le en privé à cette adresse. Aucun e-mail n’est envoyé automatiquement. Le lien est à usage unique et valable jusqu’au <AdminDate value={handoff.expiresAt} />.</p>
          <div className="text-field">
            <label className="label" htmlFor={`${id}-link`}>Lien d’invitation</label>
            <input className="input" id={`${id}-link`} ref={link} type="text" readOnly value={handoff.invitationUrl} autoComplete="off" spellCheck={false} />
          </div>
          <p className="secondary" role="status">{copyStatus}</p>
          <div className="tenant-admin-dialog-actions">
            <button type="button" className="gaia-modal-button" onClick={() => dialog.current?.close()}>Fermer</button>
            <button type="button" className="gaia-modal-button gaia-modal-button--primary" onClick={copyLink}><Pictogram name="copier" /> Copier le lien</button>
          </div>
        </div>
      ) : (
        <form className="gaia-form tenant-admin-dialog-content" onSubmit={submit}>
          <p id={`${id}-description`}>{content.description}</p>
          {action.kind === "create" && <div className="text-field">
            <label className="label" htmlFor={`${id}-email`}>Adresse e-mail</label>
            <input className="input" id={`${id}-email`} name="email" type="email" autoComplete="off" maxLength={254} required autoFocus
              readOnly={busy} aria-invalid={error?.email || undefined} aria-describedby={error?.email ? `${id}-error` : undefined}
              onChange={() => { if (error?.email) setError(undefined); }} />
          </div>}
          {editRights && <fieldset className="tenant-admin-options" disabled={busy}>
            <legend>Droits</legend>
            <div className="tenant-admin-option">
              <input id={`${id}-admin`} name="administrator" type="checkbox" defaultChecked={target?.role === "admin"}
                disabled={lastAdmin} aria-describedby={`${id}-admin-hint`} />
              <div><label htmlFor={`${id}-admin`}>Administrateur</label>
                <p id={`${id}-admin-hint`} className="secondary">{lastAdmin ? "C’est le dernier administrateur. Nommez d’abord une autre personne administrateur pour retirer ce droit."
                  : "Peut gérer les invitations et les droits d’accès."}</p></div>
            </div>
            <div className="tenant-admin-option">
              <input id={`${id}-designer`} name="designer" type="checkbox" defaultChecked={target?.designer} aria-describedby={`${id}-designer-hint`} />
              <div><label htmlFor={`${id}-designer`}>Designer</label>
                <p id={`${id}-designer-hint`} className="secondary">Peut modifier la charte et les modèles de documents.</p></div>
            </div>
          </fieldset>}
          {error && <div id={`${id}-error`}><Notice error>{error.message}</Notice></div>}
          <div className="tenant-admin-dialog-actions">
            <button type="button" className="gaia-modal-button" autoFocus={!editRights} aria-disabled={busy}
              onClick={() => { if (!request.current) dialog.current?.close(); }}>{action.kind === "cancel" ? "Conserver l’invitation" : "Annuler"}</button>
            <button type="submit" className="gaia-modal-button gaia-modal-button--primary" aria-disabled={busy}>
              {busy ? "En cours…" : content.submit}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
