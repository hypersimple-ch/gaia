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

export function LockedEmail({ email }: { email: string }) {
  return (
    <TextField name="email" type="email" isReadOnly>
      <Label>Adresse e-mail</Label>
      <div className="locked-email">
        <Input id="email" value={email} autoComplete="username" />
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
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
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            {visible ? (
              <path d="M3 3l18 18M10.5 10.5a2 2 0 0 0 3 3M6.1 6.1A13 13 0 0 0 2 12s3.6 6 10 6a10 10 0 0 0 4-.8M10 6.2a10 10 0 0 1 2-.2c6.4 0 10 6 10 6a15 15 0 0 1-2.1 2.7" />
            ) : (
              <>
                <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
                <circle cx="12" cy="12" r="2.5" />
              </>
            )}
          </svg>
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
