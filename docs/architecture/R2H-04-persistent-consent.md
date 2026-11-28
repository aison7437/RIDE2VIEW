# R2H-04 — Persistent Consent Authority

**Status:** Initial implementation on feature branch; database not provisioned  
**Data:** Synthetic identifiers and test fixtures only  
**Clinical ingestion:** Disabled

## Scope

Introduce a PostgreSQL-oriented consent repository and isolated schema migration. This milestone does not connect to the marketplace SQLite store, modify platform authentication, add health endpoints, or enable clinical processing.

## Components

- `server/health/consent-repository.js`: injected-pool repository with transactional grant, revoke, and active-scope read operations.
- `server/health/migrations/001_consent.sql`: dedicated PostgreSQL schema for consent streams, immutable grant records, current status, event history and idempotency.
- `tests/ridehealth-consent-repository.test.js`: validation and event-hash primitive tests.

## Data model

- **consent_streams** serializes version assignment for a subject/recipient/purpose tuple and retains the latest event hash.
- **consent_grants** stores the original scope, purpose, recipient, notice version, lawful-basis code and validity window.
- **consent_status** stores current active/revoked state separately from the grant record.
- **consent_events** records grant/revocation history with monotonic stream versions and a SHA-256 hash chain.
- **consent_idempotency** prevents replay of the same grant request with changed parameters.

Grant and revoke operations execute in database transactions. Revocation locks the current status row. Protected operations use `withActiveConsent`, which obtains a shared row lock and executes a bounded protected read inside the same transaction. A revocation attempting to update that row must serialize behind the protected operation.

The protected callback must not stream a response. It must materialize a bounded result and complete the transaction before returning. Long-running jobs must re-check consent immediately before release/export. This narrows the race window; it cannot retract bytes already delivered to a client.

## Security boundaries

- The repository requires a dedicated PostgreSQL-compatible pool injected by its caller.
- No pool is created from platform database credentials.
- No existing `server/store.js` SQLite tables are modified.
- Consent data must not be copied into marketplace profiles, general logs or analytics.
- Runtime database role must not own the schema. Apply explicit grants and deny UPDATE/DELETE/TRUNCATE on event history.
- Hash chaining makes unauthorized alteration detectable only if verification and external anchoring are implemented. A database owner who can rewrite all rows and hashes could otherwise defeat a purely local chain. Add periodic external hash anchoring or a separately controlled audit sink before claiming strong tamper evidence.

## Important limitations

1. No PostgreSQL driver is added because the repository currently declares no PostgreSQL dependency and no approved database/hosting configuration has been selected.
2. The migration has not been applied to a live database.
3. The repository has not been connected to the existing authorization evaluator.
4. Authentication, actor identity, lawful-basis assessment and notice presentation remain responsibilities of future trusted server adapters.
5. No audit export, consent notification, scheduled expiry worker, retention workflow, or data-subject rights workflow is included.
6. The consent repository tests have not been executed in CI or locally in this change set.

## Next gates

- Select and provision the dedicated health PostgreSQL environment.
- Add and pin a reviewed PostgreSQL driver and connection policy.
- Implement migration runner, runtime/migration roles, KMS and backup configuration.
- Connect trusted identity and lawful-basis adapters.
- Integrate repository checks into the policy enforcement point before protected data access.
- Add PostgreSQL integration tests for idempotency races, concurrent grant/revoke, expiry, lock ordering, rollback, and event-chain verification.
- Add audit-event durability and external anchoring.
- Obtain privacy, security and clinical governance approvals before production processing.
