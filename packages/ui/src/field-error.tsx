"use client";

import {
  FieldErrorContext, InputContext, Provider, TextAreaContext, TextContext, TextField as AriaTextField,
  type TextFieldProps,
} from "react-aria-components";
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";

/** Inside a group of fields in error (GaiaFieldGroup), the id of the sentence under the group. */
export const FieldGroupErrorContext = createContext<string | undefined>(undefined);

/**
 * Inside a React Aria field, the id of its message under the field (FieldFeedback) while the field is in
 * error, for its `aria-errormessage`; without a message of its own, the one under its group of fields in error
 * (GaiaFieldGroup). React Aria links its own message by `aria-describedby` only, so a screen reader reads it as a
 * description, not as the error of the field. Undefined while the field is valid or shows no message: React Aria
 * gives the id only once the message is rendered.
 */
export function useErrorMessageId(): string | undefined {
  const validation = useContext(FieldErrorContext);
  // Read without useSlottedContext, which throws on a context without that slot: React Aria renders the
  // children of a Select a second time, hidden, to build its collection, outside the Select's own contexts,
  // where a Dialog's text context has a description slot only.
  const text = useContext(TextContext) as { slots?: Record<string, { id?: string } | undefined> } | null;
  const group = useContext(FieldGroupErrorContext);
  return validation?.isInvalid ? text?.slots?.errorMessage?.id ?? group : undefined;
}

/** React Aria's TextField, whose input or text area in error points to its message by `aria-errormessage`. */
export function TextField({ children, ...props }: TextFieldProps) {
  return (
    <AriaTextField {...props}>
      {(values) => <ErrorMessageOfTextField>{typeof children === "function" ? children(values) : children}</ErrorMessageOfTextField>}
    </AriaTextField>
  );
}

function ErrorMessageOfTextField({ children }: { children: ReactNode }) {
  const errorMessage = useErrorMessageId();
  const input = useContext(InputContext);
  const textArea = useContext(TextAreaContext);
  return (
    <Provider values={[
      [InputContext, { ...input, "aria-errormessage": errorMessage }],
      [TextAreaContext, { ...textArea, "aria-errormessage": errorMessage }],
    ]}>
      {children}
    </Provider>
  );
}

/**
 * For an element of a React Aria field that takes no `aria-errormessage` from its props (a date segment, the
 * button of a drop-down list): a ref that gives it, while the field is in error, `aria-errormessage` toward the
 * message under the field, and `aria-invalid` if React Aria did not set it. React leaves both alone, since
 * React Aria filters them out of the element's props.
 */
export function useErrorMessageRef<T extends Element>() {
  const ref = useRef<T>(null);
  const errorMessage = useErrorMessageId();
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !errorMessage) return;
    const marked = !element.hasAttribute("aria-invalid");
    element.setAttribute("aria-errormessage", errorMessage);
    if (marked) element.setAttribute("aria-invalid", "true");
    return () => {
      element.removeAttribute("aria-errormessage");
      if (marked) element.removeAttribute("aria-invalid");
    };
  }, [errorMessage]);
  return ref;
}
