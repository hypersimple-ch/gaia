"use client";

import { Button, Description, FieldError, Input, Label, Spinner, TextField, type ButtonProps } from "@heroui/react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Pictogram } from "./notice";

function FieldFeedback({ description, error }: { description?: string; error?: string }) {
  return (
    <div className="gaia-field-feedback">
      {error ? <FieldError><span role="alert">{error}</span></FieldError>
        : description && <Description>{description}</Description>}
    </div>
  );
}

export function EmailField({ type = "email", defaultValue, autoFocus, placeholder, error, onChange }: {
  type?: "email" | "text";
  defaultValue?: string;
  autoFocus?: boolean;
  placeholder?: string;
  error?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <TextField
      name="email"
      type={type}
      isRequired
      defaultValue={defaultValue}
      autoFocus={autoFocus}
      validationBehavior="aria"
      isInvalid={Boolean(error)}
      onChange={onChange}
    >
      <Label>Adresse e-mail</Label>
      <Input
        id="email"
        autoComplete="username"
        inputMode="email"
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        enterKeyHint="next"
        placeholder={placeholder}
      />
      <FieldFeedback error={error} />
    </TextField>
  );
}

export function ReadOnlyEmail({ type = "email", email, onModify, pending }: {
  type?: "email" | "text";
  email: string;
  onModify?: () => void;
  pending?: boolean;
}) {
  return (
    <TextField name="email" type={type} isReadOnly>
      <Label>Adresse e-mail</Label>
      <div className={onModify ? "email-with-modifier" : "locked-email"}>
        <Input id="email" value={email} autoComplete="username" tabIndex={-1} title={email} />
        {onModify ? (
          <TextActionButton className="modify-email" isDisabled={pending} onPress={onModify}>
            Modifier
          </TextActionButton>
        ) : <Pictogram name="cadenas" className="auth-pictogram" />}
      </div>
    </TextField>
  );
}

export function IconOnlyButton({ className, onPressStart, onPressEnd, ...props }: ButtonProps) {
  return (
    <Button
      {...props}
      className={typeof className === "function"
        ? (state) => `icon-only-button ${className(state) ?? ""}`
        : `icon-only-button${className ? ` ${className}` : ""}`}
      onPressStart={(event) => {
        if (event.pointerType === "touch") event.target.setAttribute("data-touch-press", "");
        onPressStart?.(event);
      }}
      onPressEnd={(event) => {
        event.target.removeAttribute("data-touch-press");
        onPressEnd?.(event);
      }}
    />
  );
}

export function PasswordField({
  name, label, autoComplete, autoFocus, description, error, pending, onChange,
  minLength, maxLength, enterKeyHint = "done",
}: {
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
  description?: string;
  error?: string;
  pending?: boolean;
  minLength?: number;
  maxLength?: number;
  enterKeyHint?: "next" | "done";
  onChange?: () => void;
}) {
  const [visible, setVisible] = useState(false);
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
          enterKeyHint={enterKeyHint}
          minLength={minLength}
          maxLength={maxLength}
        />
        <IconOnlyButton
          type="button"
          variant="ghost"
          className="password-toggle"
          aria-label={`Afficher : ${label.toLowerCase()}`}
          aria-controls={name}
          aria-pressed={visible}
          onPress={() => setVisible((value) => !value)}
        >
          <Pictogram name="oeil" className="auth-pictogram">
            {visible && <path d="m3 3 18 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
          </Pictogram>
        </IconOnlyButton>
      </div>
      {(autoComplete === "new-password" || description || error) && <FieldFeedback description={description} error={error} />}
    </TextField>
  );
}

export function ActionButton({ children, className, isPending, pendingLabel, ...props }: Omit<ButtonProps, "children"> & {
  children: ReactNode;
  pendingLabel?: string;
}) {
  return (
    <Button
      variant="ghost"
      {...props}
      className={typeof className === "function"
        ? state => `gaia-action-button ${className(state) ?? ""}`
        : `gaia-action-button${className ? ` ${className}` : ""}`}
      isPending={isPending}
    >
      {isPending === undefined && !pendingLabel ? children : (
        <span className="gaia-action-content">
          <span className="gaia-action-label" aria-hidden={Boolean(isPending && pendingLabel) || undefined}>{children}</span>
          {pendingLabel && <span className="gaia-action-label" aria-hidden={!isPending || undefined}>{pendingLabel}</span>}
          <span className="gaia-action-progress" aria-hidden="true">
            {isPending && <Spinner size="sm" color="current" />}
          </span>
        </span>
      )}
    </Button>
  );
}

export function TextActionButton({ className, ...props }: Omit<ComponentProps<typeof ActionButton>, "className" | "type" | "variant"> & {
  className?: string;
}) {
  return (
    <ActionButton
      {...props}
      type="button"
      className={className ? `gaia-text-action ${className}` : "gaia-text-action"}
    />
  );
}

export function SubmitButton({ pending, label, pendingLabel }: {
  pending?: boolean;
  label: string;
  pendingLabel?: string;
}) {
  return (
    <ActionButton type="submit" variant="primary" className="primary-action" isPending={pending} pendingLabel={pendingLabel}>
      {label}
    </ActionButton>
  );
}
