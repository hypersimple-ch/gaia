'use client';

import { Cell, Row } from '@gaia/ui';
import type { ReactNode } from 'react';


// The collection nodes are client-side; the provider keeps rendering the row content,
// which reads server-only inventory state.
export function InventoryRow({ slug, name, space, origin, status, actions }: {
  slug: string;
  name: string;
  space: ReactNode;
  origin: ReactNode;
  status: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Row id={slug} textValue={name}>
      <Cell>{space}</Cell>
      <Cell data-label="Origine">{origin}</Cell>
      <Cell data-label="État">{status}</Cell>
      <Cell>{actions}</Cell>
    </Row>
  );
}
