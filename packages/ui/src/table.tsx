"use client";

import { Table } from "@heroui/react";
import type { ComponentProps, ReactNode } from "react";
import { TextActionButton } from "./controls";

export function GaiaTable({ heading, className, stackAt = "36rem", children }: {
  heading: string;
  className?: string;
  stackAt?: "36rem" | "46rem";
  children: ReactNode;
}) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer className={`gaia-table-scroll${stackAt === "46rem" ? " gaia-table-scroll--wide" : ""}`}
        role="region" aria-labelledby={heading} tabIndex={0}>
        <Table.Content className={`gaia-table${className ? ` ${className}` : ""}`} aria-labelledby={heading}>
          {children}
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

export function GaiaTableAction({ className, onFocus, ...props }: ComponentProps<typeof TextActionButton>) {
  return <TextActionButton {...props} className={`gaia-table-action${className ? ` ${className}` : ""}`}
    onFocus={event => {
      // Keep the grid row from swallowing focus intended for its action.
      event.stopPropagation();
      onFocus?.(event);
    }} />;
}
