-- THROWAWAY qualification schema, installed independently in each company DB.
CREATE TABLE IF NOT EXISTS qualification_invite (
 id text PRIMARY KEY, email text NOT NULL, role text NOT NULL CHECK(role IN ('admin','member')),
 method text NOT NULL CHECK(method IN ('password','google')), token_hash text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL, accepted_at timestamptz, invalidated_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS qualification_one_pending_email ON qualification_invite(lower(email))
 WHERE accepted_at IS NULL AND invalidated_at IS NULL;
CREATE TABLE IF NOT EXISTS qualification_member (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('admin','member')), method text NOT NULL,
 departed_at timestamptz
);
CREATE TABLE IF NOT EXISTS qualification_departure(user_id text PRIMARY KEY, departed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS qualification_actor_allowlist(issuer text NOT NULL, subject text NOT NULL, enabled boolean NOT NULL DEFAULT true, PRIMARY KEY(issuer,subject));
CREATE TABLE IF NOT EXISTS qualification_user_authorization (
 user_id text PRIMARY KEY, kind text NOT NULL, invite_id text, subject text, issuer text,
 role text, method text, expires_at timestamptz NOT NULL DEFAULT now() + interval '2 minutes'
);
CREATE TABLE IF NOT EXISTS qualification_opening (
 id text PRIMARY KEY, cookie_hash text NOT NULL UNIQUE, target_id text NOT NULL REFERENCES "user"(id),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
 used_at timestamptz, actor_subject text, auth_time bigint, authenticated_at timestamptz
);
CREATE TABLE IF NOT EXISTS qualification_delegation (
 session_id text PRIMARY KEY REFERENCES session(id) ON DELETE CASCADE,
 actor_user_id text NOT NULL, actor_subject text NOT NULL, actor_issuer text NOT NULL, target_id text NOT NULL,
 expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE TABLE IF NOT EXISTS qualification_tool_flow (
 state_hash text PRIMARY KEY, user_id text NOT NULL, session_id text NOT NULL,
 cookie_hash text NOT NULL, verifier text NOT NULL, nonce text NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes'
);
CREATE TABLE IF NOT EXISTS qualification_tool_grant (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 subject text NOT NULL, email text NOT NULL, encrypted_tokens text NOT NULL,
 scopes text NOT NULL, connected_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS qualification_job (
 id text PRIMARY KEY, session_id text NOT NULL, user_id text NOT NULL,
 actor_user_id text NOT NULL, actor_subject text, state text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE TABLE IF NOT EXISTS qualification_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
 action text NOT NULL, user_id text, actor_user_id text, actor_subject text, detail text NOT NULL DEFAULT ''
);
CREATE OR REPLACE FUNCTION qualification_guard_user() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a qualification_user_authorization; i qualification_invite;
BEGIN
 DELETE FROM qualification_user_authorization WHERE user_id=NEW.id AND expires_at>now() RETURNING * INTO a;
 IF NOT FOUND THEN RAISE EXCEPTION 'No server verified provisioning authorization'; END IF;
 IF a.kind='invite' THEN
   UPDATE qualification_invite SET accepted_at=now()
   WHERE id=a.invite_id AND lower(email)=lower(NEW.email) AND accepted_at IS NULL
     AND invalidated_at IS NULL AND expires_at>now() RETURNING * INTO i;
   IF NOT FOUND THEN RAISE EXCEPTION 'Invitation already used, invalid, or expired'; END IF;
   INSERT INTO qualification_member(user_id,role,method) VALUES(NEW.id,i.role,i.method);
 ELSIF a.kind='seed' THEN
   INSERT INTO qualification_member(user_id,role,method) VALUES(NEW.id,a.role,a.method);
 ELSIF a.kind='actor' THEN
   IF NOT EXISTS(SELECT 1 FROM qualification_actor_allowlist WHERE issuer=a.issuer AND subject=a.subject AND enabled) THEN
     RAISE EXCEPTION 'Actor not locally allowed';
   END IF;
 ELSE RAISE EXCEPTION 'Unknown provisioning authorization';
 END IF;
 RETURN NEW;
END $$;
-- AFTER is necessary for the membership FK; all work is in the user INSERT's transaction.
DROP TRIGGER IF EXISTS qualification_user_gate ON "user";
CREATE TRIGGER qualification_user_gate AFTER INSERT ON "user" FOR EACH ROW EXECUTE FUNCTION qualification_guard_user();
