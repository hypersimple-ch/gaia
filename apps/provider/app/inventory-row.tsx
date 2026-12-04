'use client';

import { Cell, Row } from 'react-aria-components';
import type { ReactNode } from 'react';

// The collection nodes are client-side; the provider keeps rendering the row content,
// which reads server-only inventory state.
export function InventoryRow({ slug, name, space, status, actions }: {
  slug: string;
  name: string;
  space: ReactNode;
  status: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Row id={slug} textValue={name}>
      <Cell>{space}</Cell>
      <Cell data-label="Suivi">{status}</Cell>
      <Cell>{actions}</Cell>
    </Row>
  );
}
