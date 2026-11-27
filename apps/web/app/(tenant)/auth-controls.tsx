"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gaia/provisioning/password";
import { Button, Description, FieldError, Input, Label, Spinner, TextField } from "@heroui/react";
import { useState, type ReactNode } from "react";

function Pictogram({ name, className, children }: {
  name: "oeil" | "cadenas" | "alerte" | "coche";
  className?: string;
  children?: ReactNode;
}) {
  return (
    <svg className={`auth-pictogram${className ? ` ${className}` : ""}`} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <use href={`/pictogrammes.svg#${name}`} />
      {children}
    </svg>
  );
}

export function Notice({ error, children }: { error?: boolean; children: ReactNode }) {
  return (
    <p className="notice" data-error={error || undefined} role={error ? "alert" : "status"}>
      <Pictogram name={error ? "alerte" : "coche"} className="notice-icon" />
      <span>{children}</span>
    </p>
  );
}

export function LockedEmail({ email }: { email: string }) {
  return (
    <TextField name="email" type="email" isReadOnly>
      <Label>Adresse e-mail</Label>
      <div className="locked-email">
        <Input id="email" value={email} autoComplete="username" />
        <Pictogram name="cadenas" />
      </div>
    </TextField>
  );
}

export function PasswordField({
  name, label, autoComplete, autoFocus, description, error, pending, onChange,
}: {
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
  description?: string;
  error?: string;
  pending: boolean;
  onChange?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  const isNewPassword = autoComplete === "new-password";
  return (
    <TextField
      name={name}
      type={visible ? "text" : "password"}
      isRequired
      autoFocus={autoFocus}
      isReadOnly={pending}
      isInvalid={Boolean(error)}
      onChange={onChange}
    >
      <Label>{label}</Label>
      <div className="password-entry">
        <Input
          id={name}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint={name === "password" && isNewPassword ? "next" : "done"}
          minLength={isNewPassword ? PASSWORD_MIN_LENGTH : undefined}
          maxLength={isNewPassword ? PASSWORD_MAX_LENGTH : undefined}
        />
        <Button
          type="button"
          variant="ghost"
          className="password-toggle"
          aria-label={`Afficher : ${label.toLowerCase()}`}
          aria-controls={name}
          aria-pressed={visible}
          onPress={() => setVisible((value) => !value)}
        >
          <Pictogram name="oeil">
            {visible && <path d="m3 3 18 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
          </Pictogram>
        </Button>
      </div>
      {description && <Description>{description}</Description>}
      {error && <FieldError><span role="alert">{error}</span></FieldError>}
    </TextField>
  );
}

export function SubmitButton({ pending, label, pendingLabel }: {
  pending: boolean;
  label: string;
  pendingLabel: string;
}) {
  return (
    <Button type="submit" className="primary-action" isPending={pending}>
      {pending && <Spinner aria-hidden="true" size="sm" color="current" />}
      {pending ? pendingLabel : label}
    </Button>
  );
}

export function postAuth(path: string, body: Record<string, string> = {}, signal?: AbortSignal) {
  return fetch(path, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
