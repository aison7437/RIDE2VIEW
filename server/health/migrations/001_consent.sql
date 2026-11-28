-- R2H-04: dedicated Ride2Health PostgreSQL schema.
-- Apply only to a dedicated health database using a migration role.
-- Do not run against the Ride2View marketplace SQLite store.

CREATE SCHEMA IF NOT EXISTS r2h;

CREATE TABLE IF NOT EXISTS r2h.consent_streams (
  subject_id text NOT NULL,
  recipient_id text NOT NULL,
  purpose text NOT NULL,
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  last_event_hash char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subject_id, recipient_id, purpose)
);

CREATE TABLE IF NOT EXISTS r2h.consent_grants (
  id uuid PRIMARY KEY,
  subject_id text NOT NULL,
  recipient_id text NOT NULL,
  purpose text NOT NULL,
  resource_types text[] NOT NULL CHECK (cardinality(resource_types) > 0),
  actions text[] NOT NULL CHECK (cardinality(actions) > 0),
  valid_from timestamptz NOT NULL,
  expires_at timestamptz,
  granted_by text NOT NULL,
  notice_version text NOT NULL,
  lawful_basis_code text NOT NULL,
  stream_version bigint NOT NULL CHECK (stream_version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at IS NULL OR expires_at > valid_from),
  UNIQUE (subject_id, recipient_id, purpose, stream_version)
);

CREATE INDEX IF NOT EXISTS consent_grants_subject_purpose
  ON r2h.consent_grants(subject_id, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS consent_grants_recipient
  ON r2h.consent_grants(recipient_id, purpose);

CREATE TABLE IF NOT EXISTS r2h.consent_status (
  scope_id uuid PRIMARY KEY REFERENCES r2h.consent_grants(id),
  status text NOT NULL CHECK (status IN ('ACTIVE','REVOKED','EXPIRED','SUPERSEDED')),
  status_version bigint NOT NULL CHECK (status_version > 0),
  revoked_at timestamptz,
  revoked_by text,
  revocation_reason text NOT NULL DEFAULT 'USER_WITHDREW' CHECK (revocation_reason IN ('USER_WITHDREW','SCOPE_CHANGED','CREDENTIAL_REVOKED','ADMINISTRATIVE')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'REVOKED' AND revoked_at IS NOT NULL AND revoked_by IS NOT NULL)
    OR status <> 'REVOKED'
  )
);

CREATE INDEX IF NOT EXISTS consent_status_active
  ON r2h.consent_status(status, updated_at);

CREATE TABLE IF NOT EXISTS r2h.consent_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope_id uuid NOT NULL,
  subject_id text NOT NULL,
  recipient_id text NOT NULL,
  purpose text NOT NULL,
  stream_version bigint NOT NULL CHECK (stream_version > 0),
  event_type text NOT NULL CHECK (event_type IN ('GRANTED','REVOKED','EXPIRED','SUPERSEDED')),
  actor_id text NOT NULL,
  occurred_at timestamptz NOT NULL,
  event_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  previous_event_hash char(64),
  event_hash char(64) NOT NULL CHECK (event_hash ~ '^[0-9a-f]{64}$'),
  UNIQUE (subject_id, recipient_id, purpose, stream_version)
);

CREATE INDEX IF NOT EXISTS consent_events_scope
  ON r2h.consent_events(scope_id, stream_version);

CREATE TABLE IF NOT EXISTS r2h.consent_idempotency (
  idempotency_key text PRIMARY KEY,
  request_hash char(64) NOT NULL,
  grant_id uuid NOT NULL REFERENCES r2h.consent_grants(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Default-deny schema access and immutable evidence/grant rows for PUBLIC.
-- The migration role owns these objects. Runtime access must be explicitly granted.
REVOKE ALL ON SCHEMA r2h FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON r2h.consent_grants, r2h.consent_events FROM PUBLIC;
-- Application roles must receive only the minimum required grants.
-- The runtime role must not own these objects.
-- Example hardening to apply after creating dedicated roles:
-- REVOKE UPDATE, DELETE, TRUNCATE ON r2h.consent_events FROM r2h_runtime;
-- GRANT SELECT, INSERT ON r2h.consent_events TO r2h_runtime;
-- REVOKE ALL ON SCHEMA r2h FROM PUBLIC;
-- GRANT USAGE ON SCHEMA r2h TO r2h_runtime;
