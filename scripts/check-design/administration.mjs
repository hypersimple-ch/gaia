// The administration of the espace d'entreprise as the rendered design check shows it: the answers the browser
// gives in place of its interfaces (/api/admin/…), for what the prepared espace does not give by itself: an
// empty list, a removed access, a lapsed session, an accepted action, a server error. Each is made from what
// the espace answered once prepared (`espace.donnees`, `espace.invitation`: see check-design-screen.mjs), with
// the status and in the shape of the espace's real answer; apps/backend/test/admission.test.mjs compares
// them, but for the server error. Every made-up answer of the administration lives here.
import { answered } from './answers.mjs';

// The members, without any pending invitation (GET /api/admin/users).
export const noInvitation = answered(200, ({ donnees }) => ({ ...donnees.users, invitations: [] }));

// No credit cycle under way (GET /api/admin/credits).
export const noCycle = answered(200, ({ donnees }) => ({ cycle: null, alerts: donnees.credits.alerts }));

// A journal without any change (GET /api/admin/journal).
export const noEvent = answered(200, ({ donnees }) => ({ ...donnees.journal, events: [] }));

// What an administration interface answers someone who is no longer administrateur d'entreprise.
export const forbidden = answered(403, { error: 'forbidden' });

// What an administration interface answers once the session has lapsed: as to someone signed out.
export const sessionExpired = answered(401, { error: 'unauthorized' });

// What an administration interface answers when the espace fails unexpectedly: the text of its server's
// default error handler (Hono's), which no espace gives on demand, so that no test compares it. The page
// reads its status only.
export const serverError = answered(500, 'Internal Server Error');

// An invitation created (POST /api/admin/invitations): the link the espace would give, that of the pending
// invitation.
export const invitationCreated = answered(201, ({ invitation }) => ({ invitationUrl: invitation.url, expiresAt: invitation.expiresAt }));

// The budgets of the current cycle or of the next one, saved (PUT /api/admin/credits/allocations,
// /api/admin/credits/next-allocations): the credits the espace gives back.
export const budgetsSaved = answered(200, ({ donnees }) => donnees.credits);
