-- R2H-06: durable audit evidence in the dedicated Ride2Health PostgreSQL database.
-- Apply with a dedicated migration owner, never the marketplace database.

CREATE TABLE IF NOT EXISTS r2h.audit_streams (
  stream_key char(64) PRIMARY KEY CHECK (stream_key ~ '^[0-9a-f]{64}$'),
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  last_event_hash char(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS r2h.audit_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  stream_key char(64) NOT NULL REFERENCES r2h.audit_streams(stream_key),
  stream_version bigint NOT NULL CHECK (stream_version > 0),
  event_type text NOT NULL,
  actor_ref char(64) NOT NULL CHECK (actor_ref ~ '^[0-9a-f]{64}$'),
  subject_ref char(64) NOT NULL CHECK (subject_ref ~ '^[0-9a-f]{64}$'),
  resource_type text,
  resource_ref char(64) CHECK (resource_ref IS NULL OR resource_ref ~ '^[0-9a-f]{64}$'),
  action text,
  purpose text,
  decision text NOT NULL CHECK (decision IN ('ALLOW','DENY','NOT_APPLICABLE')),
  reason_code text,
  policy_version text,
  request_id text,
  occurred_at timestamptz NOT NULL,
  previous_event_hash char(64),
  event_hash char(64) NOT NULL CHECK (event_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (stream_key, stream_version)
);

CREATE INDEX IF NOT EXISTS audit_events_subject_time
  ON r2h.audit_events(subject_ref, occurred_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_request
  ON r2h.audit_events(request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS audit_events_type_time
  ON r2h.audit_events(event_type, occurred_at DESC);

CREATE TABLE IF NOT EXISTS r2h.audit_outbox (
  outbox_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id bigint NOT NULL UNIQUE REFERENCES r2h.audit_events(event_id),
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  delivery_status text NOT NULL CHECK (delivery_status IN ('PENDING','CLAIMED','DELIVERED','FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  claimed_by text,
  lease_until timestamptz,
  delivered_at timestamptz,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (delivery_status = 'CLAIMED' AND claimed_by IS NOT NULL AND lease_until IS NOT NULL)
    OR delivery_status <> 'CLAIMED'
  ),
  CHECK (
    (delivery_status = 'DELIVERED' AND delivered_at IS NOT NULL)
    OR delivery_status <> 'DELIVERED'
  )
);

CREATE INDEX IF NOT EXISTS audit_outbox_pending
  ON r2h.audit_outbox(outbox_id)
  WHERE delivery_status IN ('PENDING','CLAIMED');

-- Revoke all public access. Runtime roles should receive only INSERT/SELECT on
-- audit_events and narrowly scoped operations on audit_streams/audit_outbox.
REVOKE ALL ON r2h.audit_streams, r2h.audit_events, r2h.audit_outbox FROM PUBLIC;
-- Do not grant UPDATE/DELETE/TRUNCATE on audit_events to runtime or worker roles.
-- Runtime role must not own audit tables. A separate migration owner owns them.
