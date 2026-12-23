"use client";

import { Button, Checkbox, FieldError, Input, Label, SearchField, SwitchButton, SwitchField, Text, TextArea, Tooltip, type CheckboxProps } from "react-aria-components";
import { Children, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { TextField } from "./field-error";
import { Pictogram } from "./notice";
import { createCopyController, type CopyState } from "./copy-controller";
import { handleSwitchEnterKey } from "./switch-keyboard";
import { TooltipTrigger } from "./tooltip";

type FieldFeedbackProps = {
  description?: ReactNode;
  error?: string;
  messages?: readonly string[];
  reserveLine?: boolean;
};

export function FieldFeedback({ description, error, messages, reserveLine }: FieldFeedbackProps) {
  if (!reserveLine && !description && !error && !messages?.length) return null;
  return (
    <FeedbackLine reserveLine={reserveLine}>
      {messages?.map(message => (
        <span key={message} className="gaia-field-error" aria-hidden="true">{message}</span>
      ))}
      {description && error && <span className="gaia-description" aria-hidden="true">{description}</span>}
      {error ? <FieldError className="gaia-field-error"><span role="alert">{error}</span></FieldError>
        : description && <Text className="gaia-description" slot="description">{description}</Text>}
    </FeedbackLine>
  );
}

/**
 * The line of a message under a field or a group of fields. Reserved, it keeps the height of one line while
 * empty, and grows or shrinks with its message.
 */
export function FeedbackLine({ reserveLine, children }: { reserveLine?: boolean; children: ReactNode }) {
  const container = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = container.current;
    const inner = content.current;
    if (!outer || !inner) return;
    let width = inner.getBoundingClientRect().width;
    outer.style.blockSize = `${inner.offsetHeight}px`;
    const observer = new ResizeObserver(() => {
      const nextWidth = inner.getBoundingClientRect().width;
      // Responsive reflow is not feedback: settle it immediately so only
      // height changes at the current field width animate.
      outer.style.transitionProperty = nextWidth === width ? "" : "none";
      width = nextWidth;
      outer.style.blockSize = `${inner.offsetHeight}px`;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  return reserveLine ? (
    <div className="gaia-field-feedback-reserved" ref={container}>
      <div className="gaia-field-feedback" ref={content}>{children}</div>
    </div>
  ) : <div className="gaia-field-feedback">{children}</div>;
}

export function EmailField({ type = "email", defaultValue, autoFocus, placeholder, invalid, onChange }: {
  type?: "email" | "text";
  defaultValue?: string;
  autoFocus?: boolean;
  placeholder?: string;
  invalid?: boolean;
  onChange?: (value: string) => void;
}) {
  return (
    <TextField
      className="gaia-text-field"
      name="email"
      type={type}
      isRequired
      defaultValue={defaultValue}
      autoFocus={autoFocus}
      validationBehavior="aria"
      isInvalid={invalid}
      onChange={onChange}
    >
      <Label className="gaia-label">Adresse e-mail</Label>
      <Input
        className="gaia-input"
        id="email"
        autoComplete="username"
        inputMode="email"
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        enterKeyHint="next"
        placeholder={placeholder}
      />
      <FieldFeedback reserveLine error={invalid ? "Saisissez une adresse e-mail valide." : undefined} />
    </TextField>
  );
}

/** Read-only text field with an optional trailing action or status indicator inside the control. */
export function ReadOnlyField({
  label,
  value,
  trailing,
  trailingLayout = "overlay",
  borderless = false,
  muted = false,
  name,
  type = "text",
  className,
  controlClassName,
  inputClassName,
  inputRef,
  inputProps,
  feedback,
}: {
  label: ReactNode;
  value: string;
  trailing?: ReactNode;
  trailingLayout?: "overlay" | "inline";
  borderless?: boolean;
  muted?: boolean;
  name?: string;
  type?: ComponentProps<typeof TextField>["type"];
  className?: string;
  controlClassName?: string;
  inputClassName?: string;
  inputRef?: Ref<HTMLInputElement>;
  inputProps?: Omit<ComponentProps<typeof Input>, "className" | "value">;
  feedback?: ReactNode;
}) {
  const hasTrailing = Boolean(trailing);
  const controlClasses = [
    "gaia-readonly-control",
    controlClassName ?? "",
  ].filter(Boolean).join(" ");
  const inputClasses = [
    "gaia-input",
    inputClassName ?? "",
  ].filter(Boolean).join(" ");

  return (
    <TextField
      className={`gaia-text-field${className ? ` ${className}` : ""}`}
      name={name}
      type={type}
      value={value}
      isReadOnly
    >
      <Label className="gaia-label">{label}</Label>
      <div
        className={controlClasses}
        data-layout={trailingLayout}
        data-has-trailing={hasTrailing || undefined}
        data-borderless={borderless || undefined}
        data-muted={muted || undefined}
      >
        <Input
          {...inputProps}
          ref={inputRef}
          className={inputClasses}
        />
        {trailing && <span className="gaia-readonly-trailing">{trailing}</span>}
      </div>
      {feedback}
    </TextField>
  );
}

/** Read-only email field used in sign-in and invitation acceptance flows. */
export function ReadOnlyEmail({ type = "email", email, onModify, pending }: {
  type?: "email" | "text";
  email: string;
  onModify?: () => void;
  pending?: boolean;
}) {
  return (
    <ReadOnlyField
      label="Adresse e-mail"
      name="email"
      type={type}
      value={email}
      muted
      borderless={!onModify}
      trailingLayout={onModify ? "inline" : "overlay"}
      controlClassName={!onModify ? "locked-email" : undefined}
      inputProps={{ id: "email", autoComplete: "username", tabIndex: -1, title: email }}
      trailing={onModify ? (
        <ActionButton type="button" variant="ghost" size="sm" isDisabled={pending} onPress={onModify}>
          Modifier
        </ActionButton>
      ) : <Pictogram name="cadenas" className="auth-pictogram" />}
    />
  );
}

/** Read-only text field with an embedded icon button that copies the value to the clipboard. */
export function CopyableField({
  label,
  value,
  copyLabel = "Copier",
  copiedLabel = "Copié",
  fallbackMessage = "Le texte est sélectionné. Copiez-le avec le raccourci de votre appareil.",
  isDisabled = false,
  className,
  inputProps,
}: {
  label: ReactNode;
  value: string;
  copyLabel?: string;
  copiedLabel?: string;
  fallbackMessage?: string;
  isDisabled?: boolean;
  className?: string;
  inputProps?: Omit<ComponentProps<typeof Input>, "className" | "value">;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<CopyState>({ copied: false, fallback: "", selectRequest: 0 });
  const controllerRef = useRef<ReturnType<typeof createCopyController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createCopyController({
      writeClipboard: text => navigator.clipboard.writeText(text),
      onChange: setState,
    });
  }
  const controller = controllerRef.current;

  useEffect(() => {
    controller.mount();
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    controller.resetForValueChange();
  }, [controller, value]);

  useLayoutEffect(() => {
    if (state.selectRequest === 0) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [state.selectRequest]);

  return (
    <ReadOnlyField
      label={label}
      value={state.copied ? copiedLabel : value}
      className={className}
      inputRef={inputRef}
      inputClassName="gaia-copyable-input"
      inputProps={{
        autoComplete: "off",
        spellCheck: false,
        ...inputProps,
        onFocus: event => {
          controller.clearCopied();
          inputProps?.onFocus?.(event);
        },
        onPointerDown: event => {
          controller.clearCopied();
          inputProps?.onPointerDown?.(event);
        },
      }}
      trailing={(
        <TooltipTrigger>
          <Button
            type="button"
            className="gaia-button gaia-icon-button gaia-copy-button"
            aria-label={copyLabel}
            isDisabled={isDisabled}
            onPress={() => { void controller.copy(value, { isDisabled, fallbackMessage }); }}
          >
            <Pictogram name={state.copied ? "coche" : "copier"} />
          </Button>
          <Tooltip className="gaia-tooltip" offset={6}>
            {copyLabel}
          </Tooltip>
        </TooltipTrigger>
      )}
      feedback={(
        <>
          <span className="gaia-visually-hidden" role="status">{state.copied ? copiedLabel : ""}</span>
          <FieldFeedback reserveLine description={state.fallback || undefined} />
        </>
      )}
    />
  );
}

export function PasswordField({
  name, label, autoComplete, autoFocus, description, error, messages, reserveLine = !messages?.length, pending, onChange,
  minLength, maxLength, placeholder, enterKeyHint = "done",
}: FieldFeedbackProps & {
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
  pending?: boolean;
  minLength?: number;
  maxLength?: number;
  placeholder?: string;
  enterKeyHint?: "next" | "done";
  onChange?: (value: string) => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <TextField
      className="gaia-text-field"
      name={name}
      type={visible ? "text" : "password"}
      isRequired
      autoFocus={autoFocus}
      isReadOnly={pending}
      validationBehavior="aria"
      isInvalid={Boolean(error)}
      onChange={onChange}
    >
      <Label className="gaia-label">{label}</Label>
      <div className="password-entry">
        <Input
          className="gaia-input"
          id={name}
          autoComplete={autoComplete}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint={enterKeyHint}
          minLength={minLength}
          maxLength={maxLength}
          placeholder={placeholder}
        />
        <Button
          type="button"
          className="gaia-button gaia-icon-button password-toggle"
          aria-label={`Afficher\u00a0: ${label.toLowerCase()}`}
          aria-controls={name}
          aria-pressed={visible}
          onPress={() => setVisible((value) => !value)}
        >
          <Pictogram name="oeil" className="auth-pictogram">
            {visible && <path d="m3 3 18 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
          </Pictogram>
        </Button>
      </div>
      <FieldFeedback reserveLine={reserveLine} description={description} error={error} messages={messages} />
    </TextField>
  );
}

/**
 * A field of several lines, with its label (DESIGN.md, field-multiline). Entrée adds a line. While `pending`,
 * the text can be read and selected, not changed.
 */
export function GaiaTextArea({
  name, label, value, onChange, isRequired, autoFocus, pending, maxLength, rows = 5, description, error, reserveLine = true,
  inputRef,
}: Pick<FieldFeedbackProps, "description" | "error" | "reserveLine"> & {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  isRequired?: boolean;
  autoFocus?: boolean;
  pending?: boolean;
  /** The field stops at this length: no counter is shown. */
  maxLength?: number;
  rows?: number;
  /** The field itself, for a screen that puts the focus back in it after an error. */
  inputRef?: Ref<HTMLTextAreaElement>;
}) {
  return (
    <TextField
      className="gaia-text-field"
      name={name}
      value={value}
      onChange={onChange}
      isRequired={isRequired}
      autoFocus={autoFocus}
      isReadOnly={pending}
      validationBehavior="aria"
      isInvalid={Boolean(error)}
    >
      <Label className="gaia-label">{label}</Label>
      <TextArea className="gaia-input" ref={inputRef} rows={rows} maxLength={maxLength} />
      <FieldFeedback reserveLine={reserveLine} description={description} error={error} />
    </TextField>
  );
}

/**
 * An interrupteur, then its label (DESIGN.md, switch). It shows the state it is given. While `isPending`, it
 * stays in that state, keeps the focus and ignores a second press; the Gaia spinner shows after the label, at
 * a place always kept, so that the label never moves.
 */
export function GaiaSwitch({ children, isPending, isReadOnly, onKeyDown, ...props }: Omit<ComponentProps<typeof SwitchField>, "children" | "className"> & {
  children: ReactNode;
  isPending?: boolean;
}) {
  const locked = Boolean(isPending || isReadOnly || props.isDisabled);
  return (
    <SwitchField
      {...props}
      isReadOnly={isPending || isReadOnly}
      className="gaia-switch-field"
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!event.defaultPrevented) handleSwitchEnterKey(event, locked);
      }}
    >
      <SwitchButton className="gaia-switch" data-pending={isPending || undefined}>
        <span className="gaia-switch-indicator" aria-hidden="true"><span className="gaia-switch-thumb" /></span>
        <span className="gaia-switch-label">{children}</span>
        <span className="gaia-switch-progress" aria-hidden="true">{isPending && <GaiaSpinner />}</span>
      </SwitchButton>
    </SwitchField>
  );
}

/** A checkbox of Gaia; with a help, the help follows its label 4 px under it, lined up on its text (DESIGN.md). */
export function GaiaCheckbox({ label, description, ...props }: Omit<CheckboxProps, "children" | "className"> & {
  label: ReactNode;
  description?: ReactNode;
}) {
  const descriptionId = useId();
  const checkbox = (
    <Checkbox {...props} className="gaia-checkbox"
      aria-describedby={[props["aria-describedby"], description && descriptionId].filter(Boolean).join(" ") || undefined}>
      <span className="gaia-checkbox-indicator" aria-hidden="true"><Pictogram name="coche" /></span>
      {label}
    </Checkbox>
  );
  if (!description) return checkbox;
  return (
    <div className="gaia-checkbox-option">
      {checkbox}
      <p id={descriptionId} className="gaia-checkbox-description">{description}</p>
    </div>
  );
}

export function GaiaSpinner({ className }: { className?: string }) {
  return <span className={`gaia-spinner${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}

// The ring and the small arc of Gaia's symbol: the paths of public/icon.svg, moved by (-32, -48) so that its box
// starts at 0 0 and the arc turns about a point every browser reads the same way.
const symbolRing = "M0 80C0 35.82 35.82 0 80 0C88.63 0 96.94 1.37 104.73 3.89L104.72 3.91C106.73 4.57 108.18 6.45 108.18 8.68C108.18 11.45 105.94 13.69 103.17 13.69C101.73 13.69 100.43 13.08 99.52 12.11C85.23 8.49 69.86 10.5 56.77 18.13C39.01 28.49 28.2 47.61 28.47 68.17C28.2 88.73 39.01 107.85 56.77 118.21C74.53 128.57 96.5 128.57 114.26 118.21C124.36 112.31 132.21 103.59 137.06 93.38C137.28 89.86 139.23 86.65 142.31 84.84C145.67 82.84 149.86 82.84 153.22 84.84C156.59 86.83 158.61 90.49 158.49 94.4C158.53 95.7 158.33 96.98 157.93 98.17C149.7 133.6 117.93 160 80 160C35.82 160 0 124.18 0 80Z";
const symbolArc = "M124.68 24.49C124.68 21.56 127.05 19.19 129.98 19.19C131.34 19.19 132.59 19.71 133.53 20.55L133.53 20.55C146.52 32.25 155.65 48.15 158.8 66.1L158.79 66.11C158.87 66.57 158.91 67.05 158.91 67.54C158.91 72.09 155.22 75.78 150.67 75.78C146.12 75.78 142.43 72.09 142.43 67.54C142.43 67.06 142.47 66.59 142.55 66.13C142.24 52.41 137.01 39.44 128.1 29.45C126.1 28.69 124.68 26.75 124.68 24.49Z";

/** Gaia's work indicator: its symbol, flat, whose small arc jumps and falls back while Gaia thinks (DESIGN.md,
 * motion : reflexion). Under reduced motion it stays still and pales (pulsation). Its words say what Gaia does. */
export function GaiaWorkIndicator({ className }: { className?: string }) {
  return (
    <svg className={`gaia-work-indicator${className ? ` ${className}` : ""}`} viewBox="0 0 160 160" aria-hidden="true" focusable="false">
      <path d={symbolRing} />
      <path className="gaia-work-indicator-arc" d={symbolArc} />
    </svg>
  );
}

export function GaiaSkeleton({ className }: { className?: string }) {
  return <span className={`gaia-skeleton${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}

export function GaiaSearchField({
  label, className, placeholder, clearLabel = "Effacer la recherche", inputProps, ...props
}: Omit<ComponentProps<typeof SearchField>, "children" | "className"> & {
  /** May carry words for screen readers only, to tell two fields of the same visible label apart. */
  label: ReactNode;
  className?: string;
  placeholder?: string;
  clearLabel?: string;
  inputProps?: Omit<ComponentProps<typeof Input>, "className" | "placeholder">;
}) {
  return (
    <SearchField {...props} className={`gaia-search-field${className ? ` ${className}` : ""}`}>
      <Label className="gaia-label">{label}</Label>
      <div className="gaia-search-box">
        <Pictogram name="loupe" className="gaia-search-icon" />
        <Input {...inputProps} className="gaia-input gaia-search-input" placeholder={placeholder} />
        <Button className="gaia-button gaia-icon-button gaia-search-clear" aria-label={clearLabel}>
          <Pictogram name="croix" />
        </Button>
      </div>
    </SearchField>
  );
}

export function RefreshButton({ className, isPending, type = "button", ...props }: Omit<ComponentProps<typeof Button>, "children" | "className"> & {
  className?: string;
  "aria-label": string;
}) {
  return (
    <Button {...props} type={type} className={`gaia-button gaia-icon-button gaia-refresh${className ? ` ${className}` : ""}`}
      isPending={isPending}>
      {isPending ? <GaiaSpinner /> : <Pictogram name="refaire" />}
    </Button>
  );
}

type ButtonSize = "sm" | "md" | "lg";

// The words of a label, without what it holds in elements (the rest of its name, hidden for a screen reader).
const wordsOf = (children: ReactNode) =>
  Children.toArray(children).filter(child => typeof child === "string" || typeof child === "number").join("");

/**
 * The text of an underlined action (a ghost button, a link of a table row): it keeps under it the room of its words
 * in Geist 650, so that it thickens under the mouse without anything moving (DESIGN.md, button-tertiary).
 */
export function ActionText({ children }: { children: ReactNode }) {
  return <span className="gaia-action-text" data-text={wordsOf(children)}><span>{children}</span></span>;
}

// The label of an ActionButton or an ActionLink: a ghost one keeps the room of its thicker words.
const labelOf = (children: ReactNode, variant: string) =>
  variant === "ghost" && wordsOf(children) ? <ActionText>{children}</ActionText> : children;

export function ActionButton({
  children, className, isPending, pendingLabel, size = "md", variant = "secondary", fullWidth = false, ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  size?: ButtonSize;
  variant?: "primary" | "secondary" | "ghost" | "destructive";
  fullWidth?: boolean;
  children: ReactNode;
  pendingLabel?: string;
}) {
  return (
    <Button
      {...props}
      data-size={size}
      data-variant={variant}
      data-full-width={fullWidth}
      className={typeof className === "function"
        ? state => `gaia-button gaia-action-button ${className(state) ?? ""}`
        : `gaia-button gaia-action-button${className ? ` ${className}` : ""}`}
      isPending={isPending}
    >
      {isPending === undefined && !pendingLabel ? labelOf(children, variant) : (
        <span className="gaia-action-content">
          <span className="gaia-action-label" aria-hidden={Boolean(isPending && pendingLabel) || undefined}>{labelOf(children, variant)}</span>
          {pendingLabel && <span className="gaia-action-label" aria-hidden={!isPending || undefined}>{labelOf(pendingLabel, variant)}</span>}
          <span className="gaia-action-progress" aria-hidden="true">
            {isPending && <GaiaSpinner />}
          </span>
        </span>
      )}
    </Button>
  );
}

/** Destination link styled identically to ActionButton. */
export function ActionLink({
  children, className, size = "md", variant = "secondary", fullWidth = false, ...props
}: ComponentProps<"a"> & {
  size?: ButtonSize;
  variant?: "primary" | "secondary" | "ghost" | "destructive";
  fullWidth?: boolean;
  children: ReactNode;
}) {
  return (
    <a
      {...props}
      data-size={size}
      data-variant={variant}
      data-full-width={fullWidth}
      className={`gaia-button gaia-action-button${className ? ` ${className}` : ""}`}
    >
      {labelOf(children, variant)}
    </a>
  );
}

export function SubmitButton({ pending, label, pendingLabel, size, fullWidth }: {
  size?: ButtonSize;
  fullWidth?: boolean;
  pending?: boolean;
  label: string;
  pendingLabel?: string;
}) {
  return (
    <ActionButton type="submit" variant="primary" size={size} fullWidth={fullWidth} isPending={pending} pendingLabel={pendingLabel}>
      {label}
    </ActionButton>
  );
}
