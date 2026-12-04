"use client";

import { ActionButton, GaiaModal, Pictogram } from "@gaia/ui";
import { Checkbox, Input, Label, TextField } from "react-aria-components";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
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

const invalidEmail = "Saisissez une adresse e-mail valide.";
const uncertainAction = "L’action n’a pas été confirmée. Vérifiez la liste avant de réessayer.";
const missingTarget = "Cette invitation ou ce membre n’est plus dans la liste.";
const selectedLink = "Le lien est sélectionné. Copiez-le avec le raccourci de votre appareil.";

function Feedback({ id, message, reserve, error = false, field = false }: {
  id?: string;
  message?: string;
  reserve: readonly string[];
  error?: boolean;
  field?: boolean;
}) {
  const className = field || !error ? "secondary" : "notice";
  return (
    <div className="tenant-admin-dialog-feedback">
      {reserve.map(sample => <p className={className} data-error={error || undefined} key={sample} aria-hidden="true">{sample}</p>)}
      <div id={id} role={field ? "alert" : "status"}>
        {message && <p className={className} data-error={error || undefined}>{message}</p>}
      </div>
    </div>
  );
}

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

export function UserActionDialog({ action, currentEmail, onClose, onChanged, onRefresh, onAccessLost }: {
  action: UserAction;
  currentEmail: string;
  onClose: () => void;
  onChanged: (message: string) => void;
  onRefresh: () => void;
  onAccessLost: (status: 401 | 403) => void;
}) {
  const id = useId();
  const request = useRef<AbortController | null>(null);
  const active = useRef(false);
  const link = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; email?: boolean }>();
  const [handoff, setHandoff] = useState<(InvitationLink & { email: string })>();
  const [copyStatus, setCopyStatus] = useState("");
  const content = text[action.kind];
  const target = action.kind === "create" ? undefined : action.target;
  const editRights = action.kind === "create" || action.kind === "member-rights" || action.kind === "invitation-rights";
  const lastAdmin = action.kind === "member-rights" && action.lastAdmin;

  useEffect(() => {
    active.current = true;
    function stop() {
      active.current = false;
      request.current?.abort();
    }
    function pageHide() {
      stop();
      // Remove the link before the document can be frozen into history.
      flushSync(onClose);
    }
    window.addEventListener("pagehide", pageHide);
    return () => {
      stop();
      window.removeEventListener("pagehide", pageHide);
    };
  }, [onClose]);

  useEffect(() => {
    if (handoff) heading.current?.focus();
  }, [handoff]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || !active.current) return;
    const fields = new FormData(event.currentTarget);
    const update = operation(action, fields);
    if (!update) {
      onClose();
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
      if (response.status === 401 || response.status === 403) {
        onAccessLost(response.status);
        onClose();
        return;
      }
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        const code = payload?.error;
        if (controller.signal.aborted) return;
        const emailError = action.kind === "create" && (code === "invitation_pending" || code === "member_exists" || code === "invalid_request");
        setError({
          email: emailError,
          message: (code && errors[code]) || (emailError ? invalidEmail
            : response.status === 404 ? missingTarget : uncertainAction),
        });
        if (response.status === 404 || code === "last_admin") onRefresh();
        return;
      }
      if (action.kind === "create" || action.kind === "resend") {
        const data: InvitationLink = await response.json();
        if (controller.signal.aborted) return;
        setHandoff({ ...data, email: target?.email ?? String(fields.get("email")).trim() });
      } else {
        if (action.kind === "member-rights" && action.target.email === currentEmail && body?.role === "member") {
          window.location.replace("/");
          return;
        }
        onClose();
      }
      onChanged(content.success);
    } catch {
      if (!controller.signal.aborted) setError({ message: uncertainAction });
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
      if (active.current) setCopyStatus("Lien copié.");
    } catch {
      if (!active.current) return;
      input.focus();
      input.select();
      setCopyStatus(selectedLink);
    }
  }

  return (
    <GaiaModal
      className="tenant-admin-dialog"
      title={handoff ? content.success : content.title}
      subject={handoff?.email ?? target?.email}
      description={handoff ? undefined : content.description}
      headingRef={heading}
      closeLabel={handoff ? "Fermer" : action.kind === "cancel" ? "Conserver l’invitation" : "Annuler"}
      cancelAutoFocus={!editRights && !handoff}
      isPending={busy}
      onClose={() => { if (!request.current) onClose(); }}
      actions={handoff
        ? <ActionButton type="button" className="gaia-modal-button gaia-modal-button--primary" onPress={copyLink}>
          <Pictogram name="copier" /> Copier le lien
        </ActionButton>
        : <ActionButton type="submit" form={id} className="gaia-modal-button gaia-modal-button--primary"
          isPending={busy} pendingLabel="En cours…">{content.submit}</ActionButton>}
    >
      {handoff ? (
        <div className="gaia-form">
          <p>Copiez le lien et transmettez-le en privé à cette adresse. Aucun e-mail n’est envoyé automatiquement. Le lien est à usage unique et valable jusqu’au <AdminDate value={handoff.expiresAt} />.</p>
          <TextField className="gaia-text-field" isReadOnly value={handoff.invitationUrl}>
            <Label className="gaia-label">Lien d’invitation</Label>
            <Input className="gaia-input" ref={link} autoComplete="off" spellCheck={false} />
          </TextField>
          <Feedback message={copyStatus} reserve={[selectedLink]} />
        </div>
      ) : (
        <form id={id} className="gaia-form" onSubmit={submit}>
          {action.kind === "create" && (
            <TextField className="gaia-text-field" name="email" type="email" isRequired isReadOnly={busy} isInvalid={!!error?.email} autoFocus
              validationBehavior="native" onChange={() => { if (error?.email) setError(undefined); }}>
              <Label className="gaia-label">Adresse e-mail</Label>
              <Input className="gaia-input" autoComplete="off" maxLength={254} spellCheck={false} autoCapitalize="none"
                aria-describedby={error?.email ? `${id}-email-error` : undefined}
                onInvalid={event => {
                  event.preventDefault();
                  const { validity } = event.currentTarget;
                  event.currentTarget.focus();
                  if (validity.typeMismatch || validity.valueMissing) {
                    setError({ message: invalidEmail, email: true });
                  }
                }} />
              <Feedback field id={`${id}-email-error`} message={error?.email ? error.message : undefined}
                reserve={[invalidEmail, errors.invitation_pending!, errors.member_exists!]} />
            </TextField>
          )}
          {editRights && <fieldset className="tenant-admin-options" disabled={busy}>
            <legend>Droits</legend>
            <div className="gaia-checkbox-option">
              <Checkbox className="gaia-checkbox" name="administrator" defaultSelected={target?.role === "admin"} isDisabled={busy || lastAdmin}
                autoFocus={action.kind !== "create" && !lastAdmin} aria-describedby={`${id}-administrator-description`}>
                <span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span>
                Administrateur
              </Checkbox>
              <p id={`${id}-administrator-description`} className="gaia-checkbox-description secondary">{lastAdmin ? "C’est le dernier administrateur. Nommez d’abord une autre personne administrateur pour retirer ce droit."
                : "Peut gérer les invitations et les droits d’accès."}</p>
            </div>
            <div className="gaia-checkbox-option">
              <Checkbox className="gaia-checkbox" name="designer" defaultSelected={target?.designer} isDisabled={busy} autoFocus={lastAdmin}
                aria-describedby={`${id}-designer-description`}>
                <span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span>
                Designer
              </Checkbox>
              <p id={`${id}-designer-description`} className="gaia-checkbox-description secondary">Peut modifier la charte et les modèles de documents.</p>
            </div>
          </fieldset>}
          <Feedback error message={!error?.email ? error?.message : undefined}
            reserve={action.kind === "member-rights" ? [uncertainAction, missingTarget, errors.last_admin!] : [uncertainAction, missingTarget]} />
        </form>
      )}
    </GaiaModal>
  );
}
