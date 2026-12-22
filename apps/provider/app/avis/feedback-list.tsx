'use client';

import { ActionText, Cell, Column, GaiaEmptyState, GaiaTable, RefreshButton, Row, TableBody, TableHeader } from '@gaia/ui';
import { useRouter } from 'next/navigation';
import { writtenNumber } from '@gaia/provisioning/format';
import { useTransition } from 'react';

type Feedback = { id: string; createdAt: string; date: string; workspace: string; href: string; email: string; page: string; message: string };

// The table of the page « Avis », on the model of the journal of the administration. The message is plain
// text, whole, with its line breaks. `silentSpaces`: the sentence that names the espaces that did not answer.
// While the page is read again, what it showed stays on screen. An espace that did not answer may hold avis:
// the empty state, which says there is none, shows only when every espace answered.
export function FeedbackList({ feedback, silentSpaces }: { feedback: Feedback[]; silentSpaces?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <>
      {silentSpaces && <p className="provider-muted">{silentSpaces}</p>}
      <div className="feedback-list">
        {feedback.length ? (
          <GaiaTable heading="main-title" className="feedback-table" stackAt="46rem">
            <TableHeader>
              <Column>Date</Column>
              <Column isRowHeader>Entreprise</Column>
              <Column>Personne</Column>
              <Column>Page</Column>
              <Column>Message</Column>
            </TableHeader>
            <TableBody>
              {feedback.map(entry => (
                <Row key={entry.id} id={entry.id} textValue={`${entry.workspace}, ${entry.date}`}>
                  <Cell><time dateTime={entry.createdAt}>{entry.date}</time></Cell>
                  <Cell><a className="gaia-table-action" href={entry.href}><ActionText>{entry.workspace}</ActionText></a></Cell>
                  <Cell data-label="Personne">{entry.email}</Cell>
                  <Cell data-label="Page">{entry.page}</Cell>
                  <Cell className="feedback-message">{entry.message}</Cell>
                </Row>
              ))}
            </TableBody>
          </GaiaTable>
        ) : !silentSpaces && (
          <GaiaEmptyState
            title="Aucun avis pour l’instant."
            description="Les avis apparaissent ici dès qu’une personne en envoie depuis un espace où «&nbsp;Recueillir les avis&nbsp;» est allumé."
          />
        )}
        <div className="feedback-follow-up">
          {feedback.length > 0 && <p className="provider-muted" role="status">{feedback.length === 1 ? '1 avis.' : `${writtenNumber(feedback.length)} avis.`}</p>}
          <RefreshButton aria-label="Actualiser les avis" isPending={pending} onPress={() => {
            if (!pending) startTransition(() => router.refresh());
          }} />
        </div>
      </div>
    </>
  );
}
