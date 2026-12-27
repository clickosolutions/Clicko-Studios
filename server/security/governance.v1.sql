CREATE TABLE identity_state (
 singleton boolean PRIMARY KEY CHECK(singleton), revision bigint NOT NULL DEFAULT 1,
 document jsonb NOT NULL CHECK(document->>'version' = '4')
);
CREATE TABLE identity_workspace (id text PRIMARY KEY);
CREATE TABLE identity_member (
 id text PRIMARY KEY, workspace text NOT NULL REFERENCES identity_workspace,
 UNIQUE(workspace,id)
);
CREATE TABLE identity_account (id text PRIMARY KEY, email text NOT NULL UNIQUE);
CREATE TABLE identity_link (
 account text REFERENCES identity_account, workspace text, member text NOT NULL UNIQUE,
 PRIMARY KEY(account,workspace), FOREIGN KEY(workspace,member) REFERENCES identity_member(workspace,id)
);
CREATE TABLE identity_session (
 digest text PRIMARY KEY, account text NOT NULL, workspace text NOT NULL, expires timestamptz NOT NULL,
 FOREIGN KEY(account,workspace) REFERENCES identity_link
);
CREATE INDEX identity_session_owner ON identity_session(account,workspace);
CREATE INDEX identity_session_expiry ON identity_session(expires);
CREATE TABLE identity_invite (digest text PRIMARY KEY, member text NOT NULL REFERENCES identity_member);
CREATE TABLE identity_action (digest text PRIMARY KEY, account text NOT NULL REFERENCES identity_account, expires timestamptz NOT NULL);
CREATE TABLE identity_mail (
 id uuid PRIMARY KEY, digest text NOT NULL UNIQUE, payload text, provider_id text UNIQUE,
 state text NOT NULL DEFAULT 'queued', attempts integer NOT NULL DEFAULT 0,
 created timestamptz NOT NULL DEFAULT now(), due timestamptz DEFAULT now()
);
CREATE INDEX identity_mail_due ON identity_mail(due) WHERE due IS NOT NULL;

-- Compatibility projection. Rebuild inside the same transaction; readers see only committed versions.
CREATE FUNCTION project_identity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d jsonb := NEW.document;
BEGIN
 DELETE FROM identity_session;
 DELETE FROM identity_link;
 DELETE FROM identity_action;
 DELETE FROM identity_invite;
 DELETE FROM identity_member;
 DELETE FROM identity_workspace;
 DELETE FROM identity_account;
 INSERT INTO identity_workspace SELECT w->>'id' FROM jsonb_array_elements(d->'workspaces') w;
 INSERT INTO identity_member SELECT u->>'id',u->>'workspaceId' FROM jsonb_array_elements(d->'users') u;
 INSERT INTO identity_account SELECT c->>'id',lower(c->>'email') FROM jsonb_array_elements(d->'authCredentials') c;
 INSERT INTO identity_link SELECT c->>'id',m->>'workspaceId',m->>'userId'
 FROM jsonb_array_elements(d->'authCredentials') c, jsonb_array_elements(c->'memberships') m;
 INSERT INTO identity_session SELECT s->>'tokenHash',s->>'credentialId',s->>'workspaceId',(s->>'expiresAt')::timestamptz
 FROM jsonb_array_elements(d->'authSessions') s;
 INSERT INTO identity_action SELECT a->>'tokenHash',a->>'credentialId',(a->>'expiresAt')::timestamptz
 FROM jsonb_array_elements(d->'authActionTokens') a;
 INSERT INTO identity_invite SELECT i->>0,i->>1 FROM jsonb_array_elements(d->'inviteTokens') i;
 UPDATE identity_mail SET state='cancelled',payload=NULL,due=NULL WHERE state='queued'
 AND NOT EXISTS(SELECT FROM identity_action WHERE digest=identity_mail.digest)
 AND NOT EXISTS(SELECT FROM identity_invite WHERE digest='sha256:'||identity_mail.digest);
 RETURN NEW;
END $$;
CREATE TRIGGER project_identity AFTER INSERT OR UPDATE ON identity_state FOR EACH ROW EXECUTE FUNCTION project_identity();
