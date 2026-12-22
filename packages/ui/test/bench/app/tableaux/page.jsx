"use client";

import { Cell, Column, GaiaTable, Row, TableBody, TableHeader } from "../../../../src";

const espaces = [["alpe", "Alpe Conseil", "Prêt"], ["jura", "Jura Horlogerie", "À traiter"], ["leman", "Léman Voile", "Prêt"]];

// A table of @gaia/ui as wide as its page, then the same in a column of 320 px, where it is stacked: each row a
// block, its cells one under the other. On the white of a work area, as in the console and the administration.
export default function Tables() {
  return (
    <main className="gaia-screen" style={{ minHeight: 0, display: "grid", gap: 32, padding: 24, placeItems: "start stretch", background: "var(--surface)" }}>
      {[["large", undefined], ["empilé", 320]].map(([name, width]) => (
        <section key={name} style={{ inlineSize: width }}>
          <h2 id={`tableau-${name}`}>Tableau {name}</h2>
          <GaiaTable heading={`tableau-${name}`}>
            <TableHeader>
              <Column isRowHeader>Entreprise</Column>
              <Column>État</Column>
            </TableHeader>
            <TableBody>
              {espaces.map(([id, name, state]) => (
                <Row key={id} id={id} textValue={name}>
                  <Cell>{name}</Cell>
                  <Cell data-label="État">{state}</Cell>
                </Row>
              ))}
            </TableBody>
          </GaiaTable>
        </section>
      ))}
    </main>
  );
}
