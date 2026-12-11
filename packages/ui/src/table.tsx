"use client";

import { Table } from "react-aria-components";
import type { ComponentProps, ReactNode } from "react";
import { ActionButton } from "./controls";

export function GaiaTable({ heading, className, stackAt = "36rem", children }: {
  heading: string;
  className?: string;
  stackAt?: "36rem" | "46rem";
  children: ReactNode;
}) {
  return (
    <div className={`gaia-table-scroll${stackAt === "46rem" ? " gaia-table-scroll--wide" : ""}`}
      role="region" aria-labelledby={heading} tabIndex={0}>
      <Table className={`gaia-table${className ? ` ${className}` : ""}`} aria-labelledby={heading}>
        {children}
      </Table>
    </div>
  );
}

export function GaiaTableAction({ onFocus, className, type = "button", ...props }: Omit<ComponentProps<typeof ActionButton>, "size" | "variant">) {
  return <ActionButton {...props} type={type} size="md" variant="ghost"
    className={typeof className === "function"
      ? state => `gaia-table-action ${className(state) ?? ""}`
      : `gaia-table-action${className ? ` ${className}` : ""}`}
    onFocus={event => {
      // Keep the grid row from swallowing focus intended for its action.
      event.stopPropagation();
      onFocus?.(event);
    }} />;
}
