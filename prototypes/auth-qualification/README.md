# Throwaway authentication qualification

Decision prototype for [#26](https://github.com/hypersimple-ch/hyperdesk/issues/26), not a production implementation or an offline simulator. Real Node/Hono applications, Better Auth public APIs, and **three separate PostgreSQL databases**. Nothing here is integrated into the product. Runtime findings belong in `EVIDENCE.md`, owned by the qualification runner; this README asserts implementation intent, not passing proof.

## Run

Requires Node 24, npm, and three disposable PostgreSQL databases on loopback. The runner provisions PostgreSQL separately; the prototype does not create databases, deploy services, or access cloud credentials.

```sh
cd prototypes/auth-qualification
npm ci --ignore-scripts
AUTH_QUALIFICATION_ENV=/absolute/path/outside/the/worktree/qualification.env npm start
```

One Node process hosts three separately configured Hono/Better Auth applications, each bound to `127.0.0.1`. This can exercise application/database/cookie separation only: it does **not** qualify independent OS-process isolation, independent deploy/restart behavior, or the production Next.js/backend process arrangement.

| Surface | Browser origin | Database variable | Cookie prefix |
|---|---|---|---|
| Provider | http://localhost:4310 | `DATABASE_PROVIDER_URL` | `qualification-provider` |
| Company A | http://localhost:4311 | `DATABASE_A_URL` | `qualification-a` |
| Company B | http://localhost:4312 | `DATABASE_B_URL` | `qualification-b` |

Use **localhost** in the browser, not 127.0.0.1, because registered callback origins are exact. All databases must be distinct, already exist, and belong exclusively to this throwaway experiment. Startup uses a direct `pg.Pool` through Better Auth's supported PostgreSQL adapter and programmatic `getMigrations(options).runMigrations()` from the public **`better-auth/db/migration`** export, then installs `schema.sql` independently in A and B. No ORM schema or CLI migration dependency is added.

The external environment file must contain:

```dotenv
DATABASE_PROVIDER_URL=postgres://qualification@127.0.0.1:54391/provider
DATABASE_A_URL=postgres://qualification@127.0.0.1:54391/company_a
DATABASE_B_URL=postgres://qualification@127.0.0.1:54391/company_b
AUTH_SECRET_PROVIDER=<distinct-random-secret-at-least-32-characters>
AUTH_SECRET_A=<distinct-random-secret-at-least-32-characters>
AUTH_SECRET_B=<distinct-random-secret-at-least-32-characters>
QUAL_PROVIDER_PASSWORD=<synthetic-password-at-least-12-characters>
QUAL_OWNER_PASSWORD=<synthetic-password-at-least-12-characters>
# Optional: absent credentials disable real Google flows, never simulate them.
GOOGLE_LOGIN_CLIENT_ID=<standard-login-client-id>
GOOGLE_LOGIN_CLIENT_SECRET=<standard-login-client-secret>
GOOGLE_TOOLS_CLIENT_ID=<separate-AI-marked-tools-client-id>
GOOGLE_TOOLS_CLIENT_SECRET=<separate-tools-client-secret>
# Default false independently in each company. Email/password remains available.
QUAL_GOOGLE_LOGIN_A=true
QUAL_GOOGLE_LOGIN_B=true
# Only this scope mode is accepted in this experiment.
QUAL_GOOGLE_TOOLS_SCOPES=identity
```

Keep that file private (0600 in a 0700 directory). `launch.mjs` rejects paths inside the worktree and makes the external file authoritative over inherited credential variables. It never prints secrets. Secrets are not stored in a repository `.env` file. Do not paste them into commands, issues, or evidence. Changing synthetic passwords in the environment does not reset already-provisioned database users: recreate only the disposable databases to start over.

Seed identities:

- Provider actor: `provider.actor@qualification.invalid` / `QUAL_PROVIDER_PASSWORD`.
- A owner: `owner.a@qualification.invalid` / `QUAL_OWNER_PASSWORD`.
- B owner: `owner.b@qualification.invalid` / `QUAL_OWNER_PASSWORD`.

The first owner is seeded only when the company has no membership history. Departing the seeded owner does not recreate that identity or bypass invitations on a later process restart.

All are synthetic local email/password identities. Provider console has **no Google login**. Additional company identities are created only through nominal invitations. A Google invitation requires a real authorized Google test account and its exact email.

## Exact OAuth callbacks

Two Google web clients in the **same Google project**, per the revised qualification decision:

| Client | Redirect URIs |
|---|---|
| Standard LOGIN | `http://localhost:4311/api/auth/callback/google`, `http://localhost:4312/api/auth/callback/google` |
| Separate AI-marked TOOLS | `http://localhost:4311/tools/callback/google`, `http://localhost:4312/tools/callback/google` |

Provider OIDC clients are created through `auth.api.adminCreateOAuthClient` on each throwaway launch, with their generated secrets held only in process memory. Exact callbacks: `http://localhost:4311/api/auth/callback/provider` and `http://localhost:4312/api/auth/callback/provider`. Old client records accumulate across restarts; old local Google login identities do not change. Fresh OIDC openings use only the current process's clients. No deterministic client IDs, browser-supplied shared keys, or hand-written delegation protocol are used.

That API requires a real provider session even for server-side calls. Startup signs in the synthetic provider administrator through `signInEmail`, carries its returned signed cookie only in internal request headers to create the two clients, then signs that bootstrap session out. `clientPrivileges` restricts registration to that synthetic provider administrator. Clients are explicitly `application_type=web`; the public `allowInsecureRedirectUri` option permits only the two exact local callback URLs above. Native-client variable-port redirect matching is not used.

## Interfaces and security seams under qualification

### Nominal invitations

- `POST /invitations`: active local administrator only; fields `email`, `method=password|google`, `role=member|admin`. A transaction serializes same-email requests, invalidates the previous pending invitation, and creates one invitation expiring after 14 days. Existing active members cannot be re-invited. After permanent departure, a new nominal invitation to the original email is allowed; acceptance creates a fresh identity without restoring the departed identity's personal data.
- `POST /invitations/cancel`: active local administrator only; field `invitationId`. Atomically invalidates only a local, unaccepted, unexpired, not-already-invalidated invitation and records `invitation.cancelled` with its ID, never its bearer token. Accepted, expired, already-cancelled and foreign-instance IDs are refused. The synthetic mailbox entry remains so the runner can open it and observe that cancellation prevents acceptance.
- `GET /mailbox`, `POST /mailbox/open/:id`: explicitly **synthetic local delivery harness**, not proof of actual email delivery or mailbox ownership. It gives possession of a delivered invitation through an HttpOnly cookie without displaying its bearer token. Old mailbox entries remain available to exercise resend invalidation. Mailbox contents are process-local; resend after restart.
- `GET /invite`, `POST /invite/password`: server derives the exact email from the eligible cookie, never a browser email field. Password is not rendered or logged.
- `POST /invite/google`: starts the real Google flow. At callback, Better Auth validates its state/PKCE/ID token. The server requires Google's verified `email_verified`, exact invited email, and the still-valid invitation cookie. `requestSignUp` is **not** the security gate.
- Better Auth's public `user.validateUserInfo` and `databaseHooks.user.create.before` mint a short-lived server provisioning authorization. A PostgreSQL `AFTER INSERT` trigger consumes that authorization and atomically accepts the invitation **in the user INSERT's transaction**, also inserting membership. Failed user insertion rolls back acceptance; concurrent callbacks cannot both accept. The SQL trigger complements public hooks without a custom Better Auth database adapter.
- The first email/password session is created inside the same Better Auth transaction as the user. The session hook therefore admits only the exact newly minted invited user ID held in request-local server context, rather than expecting a separate pool connection to see the uncommitted membership. Normal returning logins still require a committed active membership; transaction rollback also rolls back the invitation and initial session.
- Explicit/implicit login linking is disabled. Public signup/link/unlink endpoints are closed. Same-email Google login cannot merge with a password identity. Tool authorization never changes the password/Google login method.

### Provider OIDC → locally authorized Admin session

- `POST /impersonation/open`, field `target`: validates an active local member and creates a five-minute, browser-cookie-bound, one-use opening.
- Official `genericOAuth` uses discovery, mandatory ID-token verification, PKCE, nonce, `prompt=login`, and `max_age=0` against the real provider OAuth Provider plugin.
- Provider `/login` accepts credentials and round-trips the **complete signed URL query string as the POST field `oauth_query`** through Better Auth's official provider hooks. The provider login/consent URLs carry OAuth fields and their signature directly; they do not contain a nested `oauth_query` URL parameter. Both forms preserve the full query. This does not implement a home-grown reauthentication assertion or call `oauth2Continue` with an unsupported empty body.
- In installed Better Auth **1.7.23**, `generic-oauth/index.mjs` verifies the ID token against discovery/JWKS and expected nonce before invoking the public `getUserInfo(tokens)` callback (lines 286–294). That callback reads the **already-verified** ID-token claims and makes `iss`, `sub`, and `auth_time` available to `validateUserInfo`. This ordering is a pinned-version dependency to requalify on upgrades, not a claim that arbitrary JWT decoding verifies identity.
- OAuth Provider **1.7.23** deliberately omits standard email/profile claims from its ID token (`ID_TOKEN_SCOPE_CLAIM_GUARDS` in `createIdToken`); it supplies them through the standard `/api/auth/oauth2/userinfo` endpoint according to granted scopes. The callback fetches that fixed local endpoint using the issued access token, requires UserInfo `sub` to equal the already-verified ID-token `sub`, and obtains email/name/verification there. Issuer and authentication freshness remain from the verified ID token, never browser claims or an email-based identity merge.
- The server requires expected issuer `http://localhost:4310/api/auth`, a local `(issuer, sub)` allowlist entry, numeric sane `auth_time` no earlier than opening creation, and a current opening cookie. OIDC `auth_time` has one-second resolution; comparison uses opening time floored to seconds, while the provider's signed-query freshness logic independently requires a newly created credential session. Verified subject/time are persisted on that opening.
- The local backing actor is **not a company member**. Its restricted Better Auth `provider-actor` role grants only `impersonate` and `impersonate-admins`; it grants no local business rights and no general Admin management rights. The transient OIDC cookie cannot access company members, jobs, tools, or administrator actions. No public get-session endpoint exposes its token or raw session.
- `GET /impersonation/complete` verifies the fresh local actor session and verified opening proof, consumes the opening once, then privately calls official `auth.api.impersonateUser` for the locally selected target. All direct public `/admin/*` routes are blocked. Tenant administrators are ordinary Better Auth `user` identities whose business role is local membership; all members, including tenant administrators, can be represented.
- The resulting official session's `impersonatedBy` is required and checked against the real actor. Local audit/job records preserve actor and effective user. Business authorization reads **only the represented member's local role**, never a union with provider privileges.
- The intermediate actor session is deleted after the switch. Exit uses local logout, not restoration of an administrator identity. Every new opening requires credential login again.
- Absolute expiry is separately stored in `qualification_delegation`, capped at 30 minutes from opening creation. It is checked on every business operation and cannot slide with Better Auth's rolling session updates. The UI displays that independent cap.
- `POST /sessions/revoke`, field `sessionId`, and `POST /actors/toggle` are local-administrator controls. Removing local provider authorization invalidates delegated operations even if their Better Auth session cookie remains.

### Separate optional Google account identity

The extra dependency **`google-auth-library@11.3.4` was explicitly approved** for a tool-only grant table. Better Auth account linking was deliberately not used: an additional linked OAuth account would also be a potential login identity, conflicting with the no-later-login-linking contract.

- `POST /tools/connect`: real member session only; fresh server state, browser cookie binding, PKCE verifier, and nonce. The callback URI is exact per instance. No browser user ID is accepted.
- `GET /tools/callback/google`: consumes state once, requiring the original member and session; official `OAuth2Client.getToken` exchanges the code, `verifyIdToken` verifies Google issuer/signature/audience/expiry, and the server compares nonce and verified stable subject. Local session/membership are rechecked after the network exchange.
- Google-login members must use the identical stable Google `sub` stored on their **login** account. Password members may choose a different individual Google identity. No email-based merging occurs.
- Grants are encrypted at rest with AES-256-GCM using an instance-specific derived key, and stored in `qualification_tool_grant`, not Better Auth `account`. Tokens/passwords are never rendered. Provider impersonation cannot consent on behalf of the represented member.
- `POST /tools/disconnect` deletes only that user's local grant and pending tool flows. Login account and Google-side grants remain intact. It never calls `unlinkSocial`.
- `POST /tools/revoke-google` requires exact form confirmation `REVOKE PROJECT GRANTS`. It locally disconnects, then uses Google's official library to revoke the refresh/access token. A failed network revoke is recorded as **not proven**. A successful response does not prove other instances have actually observed invalidation: reauthorization behavior must be exercised separately. Project-wide impact on both clients/other instances is the accepted boundary, never independent company revocation.

**Identité du compte outils — autorisation Workspace non exercée.** Only `openid email profile` are requested. There is no Drive API activation, `drive.file` consent, file operation, or Google MCP call in this prototype. Neither Workspace permissions nor end-to-end tool execution are qualified by recording an identity grant. Declining identity consent is recorded without invalidating Hyperdesk login.

### Local policy / delayed action

- `POST /members/role`: `target`, `role`; `POST /members/depart`: `target`, `confirmationEmail` (must match that member's exact email, case-insensitively). The form warns about immediate access removal, personal-data deletion and non-restoration, and external effects not being undone. Both operations require a represented local administrator and serialize changes under a database lock. The last active administrator cannot depart or be demoted. Departure deletes sessions, login accounts/credentials, tool grants and pending tool flows; anonymizes the old profile and invitation email records; closes pending provider openings; and removes personal account/email details from synthetic audit entries. A minimal historical user ID, departed membership and operation provenance remain, not a reusable login. The original email can then receive a new invitation creating a **new user ID**, new credentials and empty tool grants; no old jobs/profile/connections are restored. This prototype has no product document store, retention scheduler or enterprise publications, so it does not qualify those deletion/retention contracts.
- `POST /jobs/start`: captures current session, effective user, real actor and provider subject on the server, waits eight seconds, then rechecks session expiry/revocation, member departure, actor allowlist and absolute delegation expiry before committing a **synthetic** action. Commit is serialized with session deletion. This is actor propagation across a delayed job boundary, not a real Google tool call. Runs are not durable across process restarts.
- `POST /scenario/expire-current`: only the current delegated session; sets the **real database timestamps** for session/delegation to now. This is a shortened expiry scenario, not evidence of waiting 30 minutes or a fake clock.
- `POST /scenario/invitation-expire`: local administrator; field `invitationId`; sets a pending invitation's real database expiry to now. Initial 14-day values remain inspectable in the state panel.
- Business requests re-derive identity from the local server session. Another user's or instance's browser IDs cannot choose a tool owner or job actor. Member/session management IDs are accepted only after local administrator authorization and local database lookup.
- Provider impersonation and delegated-operation audit rows remain in the scratch database for the qualification runner, not the tenant event list. The UI lists only the current member's non-provider events and never grants a tenant administrator access to other members' private activity. The visible identity/session controls are explicitly a qualification state inspector, not a product client journal.
- Mutating browser actions require exact same-origin `Origin`. Provider token exchange is the only Origin exception, because it is an authenticated server-to-server OAuth request. Host/origin and cookie prefixes are fixed; cookies are not port-scoped, so unique prefixes are necessary.

## Manual sequence for the runner

1. Sign in as A owner, inspect safe identity and session IDs. Create one password invite, resend it, open the old mailbox entry and observe refusal. Accept newest once; repeat acceptance, then try expiry and concurrent acceptance.
2. Attempt signup/direct Admin/link endpoints; they must return 403. Try last-admin departure and demotion; both must be rejected. Create a second administrator before departure scenarios. Try a wrong nominative email confirmation, then confirm the correct email, verify old credentials/session/grants fail, re-invite the original email, and inspect that acceptance creates a new user ID with no restored personal state.
3. Open provider impersonation of a local member. Enter the real synthetic provider password. Inspect effective role versus actor. Represent a tenant administrator too. Attempt complete/replayed callback with the old actor cookie but without new credentials.
4. Start a delayed job. From a separate owner session revoke the delegated session, toggle actor authorization, or use the explicit expiry control. Refresh after eight seconds; inspect rejection/audit. Repeat a normal job to observe preserved actor on commit.
5. Repeat across B using IDs from A; account records, sessions and grants must remain local. Exercise a normal user's unauthorized admin attempt too.
6. With authorized real Google test users, accept a nominal Google invite; no invitation, wrong email, reused invitation, invalid OAuth state and callback replay must fail. Refuse optional account-identity consent: Hyperdesk login stays usable.
7. Record tool-account identity for a password member using a different Google address, and for a Google-login member using the exact same Google subject. Mismatch must not replace an existing grant or login identity. Disconnect locally; verify login remains. Explicit project-wide revocation is a separate real Google action, with cross-instance follow-through still to observe.

No automated tests are included or claimed. The implementation worker installed pinned public packages and later ran one explicitly authorized local startup smoke, without Google calls; startup observations and proof gaps belong in the parent runner's `EVIDENCE.md`. No tests/build/lint or Google OAuth proof are claimed here. The parent runner owns supervised runtime verification and credentials.

## Primary contracts / evidence

- [Authentication and provider session](https://github.com/hypersimple-ch/hyperdesk/issues/16#issuecomment-6863950722)
- [Google journeys](https://github.com/hypersimple-ch/hyperdesk/issues/16#issuecomment-6864130269)
- [No later login linking](https://github.com/hypersimple-ch/hyperdesk/issues/16#issuecomment-6864164057)
- [Separate Node/Hono backend](https://github.com/hypersimple-ch/hyperdesk/issues/16#issuecomment-6864390951)
- [Project-wide Google revocation boundary](https://github.com/hypersimple-ch/hyperdesk/issues/26#issuecomment-6866094720)
- [Google token revocation](https://developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke)
- [Official Google authentication library](https://github.com/googleapis/google-auth-library-nodejs)
- [Better Auth generic OAuth](https://www.better-auth.com/docs/plugins/generic-oauth), [Admin](https://www.better-auth.com/docs/plugins/admin), [OAuth Provider](https://www.better-auth.com/docs/plugins/oauth-provider)

Two-client and identity-only scope changes are user decisions during this qualification, superseding the older single-client/Workspace-scope proposal; the runner records those decisions and observations on the issue. This prototype does not resolve the architecture decision by itself.
