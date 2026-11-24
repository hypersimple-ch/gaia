"use client";

import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@gaia/provisioning/password";
import { Button, Description, FieldError, Input, Label, Spinner, TextField } from "@heroui/react";
import { useState, type ReactNode } from "react";

export function Notice({ error, children }: { error?: boolean; children: ReactNode }) {
  return (
    <p className="notice" data-error={error || undefined} role={error ? "alert" : "status"}>
      <span className="notice-icon" aria-hidden="true">{error ? "⚠" : "✓"}</span>
      <span>{children}</span>
    </p>
  );
}

export function PasswordField({
  name, label, autoComplete, description, error, pending, onChange,
}: {
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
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
          minLength={isNewPassword ? PASSWORD_MIN_LENGTH : undefined}
          maxLength={isNewPassword ? PASSWORD_MAX_LENGTH : undefined}
        />
        <Button
          type="button"
          variant="ghost"
          className="password-toggle"
          aria-label={`Afficher : ${label.toLowerCase()}`}
          aria-pressed={visible}
          onPress={() => setVisible((value) => !value)}
        >
          {visible ? "Masquer" : "Afficher"}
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

export function postAuth(path: string, body: Record<string, string> = {}) {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
