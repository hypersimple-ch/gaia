import { dateInList } from '@gaia/provisioning/format';
import { requireProviderSession } from '../../lib/session';
import { feedbackPageLabel, silentSpacesSentence } from '../../src/feedback';
import { workspaceSheetHref } from '../../src/workspace-sheet';
import { consoleTabTitle } from '../../src/page-title';
import { ProviderConsole } from '../provider-console';
import { FeedbackList } from './feedback-list';
import './avis.css';

export const metadata = { title: consoleTabTitle('Avis') };

// The avis d’utilisateur of every espace (ticket #240), read from the espaces themselves at each display:
// the console keeps none, and logs neither their text nor an address.
export default async function FeedbackPage() {
  const { auth, runtime } = await requireProviderSession();
  const { feedback, silent } = await runtime.workspaces.readFeedback();
  const now = new Date();

  return (
    <ProviderConsole
      title="Avis"
      titleInfo={<p>Messages envoyés depuis «&nbsp;Donner votre avis&nbsp;», du plus récent au plus ancien. Les dates sont à l’heure suisse.</p>}
      titleInfoLabel="Informations sur Avis"
      csrf={auth.session.csrf}
      email={auth.email}
      section="avis"
    >
      <FeedbackList
        silentSpaces={silentSpacesSentence(silent.map(({ name }) => name))}
        feedback={feedback.map(({ id, slug, workspace, createdAt, email, page, message }) => ({
          // An identifier is only unique within its espace.
          id: `${slug}:${id}`, workspace, email, message, createdAt,
          // Written here, once, so that the server and the browser never disagree on a date.
          date: dateInList(createdAt, now),
          page: feedbackPageLabel(page),
          href: workspaceSheetHref(slug, 'capabilities'),
        }))}
      />
    </ProviderConsole>
  );
}
