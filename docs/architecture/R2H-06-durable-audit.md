# R2H-06 — Durable Health Audit Infrastructure

**Status:** PostgreSQL-oriented repository and migration prototype  
**Data:** Synthetic metadata only  
**Production access:** Disabled

## Design

- Audit events are append-only rows in a dedicated Ride2Health PostgreSQL database.
- Each subject receives a pseudonymous audit stream. Actor, subject and resource references are HMAC-SHA-256 pseudonyms using an independent secret of at least 256 bits.
- Each event is hash-linked to the preceding event in its stream.
- Event append, stream-head update and outbox insertion happen in one PostgreSQL transaction.
- The outbox worker claims rows using `FOR UPDATE SKIP LOCKED`, a lease and attempt counter; acknowledgement is restricted to the claiming worker.
- Outbox delivery is at-least-once. Consumers must be idempotent using event_id. The outbox is for downstream evidence replication/alerting, not the primary audit record.

## Data minimization

The accepted event schema is allowlisted. It rejects arbitrary fields, clinical payloads and free-text reasons. The event contains actor/subject pseudonyms, resource type and a keyed pseudonym of a pre-hashed resource reference, action, purpose, decision, stable reason code, policy version, request ID and timestamp.

HMAC pseudonymization is reversible only by parties holding the secret and remains personal data. Store and rotate the key using a managed secret/KMS process; retain key-version metadata and a controlled re-key plan before production. Do not reuse application auth secrets or encryption keys.

## Integrity model and limits

Hash chaining detects accidental corruption and many unauthorized row edits when the trusted chain head is independently retained. It is **not** sufficient against a privileged database owner who can rewrite all events and recompute the chain. Production requires:
- independent periodic anchoring of stream heads to a separate security account or write-once store;
- strict separation of migration owner, runtime writer, outbox worker and auditor roles;
- no runtime UPDATE/DELETE/TRUNCATE privilege on audit_events;
- monitoring for gaps, sequence discontinuities and failed anchor jobs;
- encrypted backups, restore drills and key recovery procedures.

## Operational semantics

- Audit append must succeed before the protected operation is released.
- Event and outbox row are committed atomically.
- Outbox delivery is at-least-once, not exactly-once.
- A worker crash after downstream delivery but before acknowledgement can cause a repeat; downstream handlers must deduplicate by event_id.
- Outbox payload contains only event ID, type, stream version and event hash; downstream consumers fetch authorized metadata through a restricted interface.
- Never include raw clinical payloads or arbitrary exception messages in audit or outbox records.

## Current integration gap

The R2H-05 gate currently calls an injected `writeAudit(event)` function. This repository can be supplied as that adapter, but no runtime wiring or PostgreSQL pool exists yet. The gate currently sends raw actor and subject identifiers; the repository pseudonymizes them before persistence. The key must be independent and securely provisioned.

## Required validation before integration

1. Run migration on an isolated PostgreSQL instance and validate constraints and grants.
2. Integration-test concurrent appends to the same subject stream and independent streams.
3. Verify rollback if any of event insert, stream update or outbox insert fails.
4. Verify hash-chain recomputation and independent anchor comparison.
5. Verify outbox lease expiry, worker crash, retries and idempotent consumers.
6. Verify runtime role cannot update/delete/truncate audit_events or alter schema.
7. Test backup restoration and HMAC key recovery/rotation.
8. Wire repository to R2H-05 gate and run HTTP-level adversarial tests.

No live clinical records, production keys, database provisioning, or production configuration are included.
