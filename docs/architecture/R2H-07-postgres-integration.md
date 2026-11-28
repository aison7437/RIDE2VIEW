# R2H-07 — PostgreSQL Integration Validation

**Status:** Disposable PostgreSQL CI integration harness added  
**Database:** CI-only PostgreSQL 17.4 service  
**Production database:** Not provisioned  
**Production access:** Disabled

## Purpose

R2H-07 begins validating the actual SQL and transaction semantics that unit tests cannot establish. CI creates an ephemeral PostgreSQL database, applies the R2H-04 consent migration and R2H-06 audit migration, and exercises the audit repository through the real PostgreSQL driver.

## CI integration scenarios

1. Apply migrations `001_consent.sql` and `002_audit.sql` to an empty database.
2. Append twelve audit events concurrently to one subject stream.
3. Assert unique, contiguous stream versions and correct previous-hash linkage.
4. Assert the repository, not the caller, assigns the persisted event timestamp.
5. Claim outbox rows using the repository's leased worker operation.
6. Reject acknowledgement by a worker that did not claim the row.
7. Inject an outbox insert failure and assert the event and stream-head update roll back atomically.
8. Append again after rollback and assert the stream sequence has no gap.
9. Assert one outbox record exists for every committed audit event.

The integration test refuses to run destructive schema reset unless `R2H_TEST_DATABASE_URL` is explicitly set. CI points it only at a disposable PostgreSQL service.

## Security note

The integration test uses a database superuser to apply migrations and inject a failure trigger. It does not prove runtime-role least privilege. A later role test must create dedicated migration, runtime, worker and auditor roles and assert:
- runtime cannot UPDATE, DELETE or TRUNCATE audit events;
- worker can claim/acknowledge outbox rows but cannot alter audit evidence;
- auditor is read-only;
- runtime and worker cannot own schema objects or grant themselves privileges.

## Remaining R2H-07 work

- Add PostgreSQL integration coverage for consent grant/revoke, idempotency conflicts, exact-scope lookup and concurrent revocation.
- Test pool interruption, transaction rollback, retry behavior and database failover.
- Add migration checksums and an explicit migration ledger before production migrations.
- Add least-privilege role provisioning and permission tests.
- Add chain verification and independent anchor reconciliation.
- Select a production PostgreSQL provider only after assessing hosting region, data-processing terms, encryption, backup retention, restore guarantees and operational ownership.

## Non-goals

This work does not provision a production database, select a vendor, add clinical endpoints, create health records, wire the gate into the HTTP server or enable clinical AI. The marketplace SQLite store remains separate.
