# V10-C production verification and release evidence

## Purpose

V10-C defines a release-evidence gate for Ride2View. It extends V10-B without replacing its local acceptance suite or treating synthetic provider tests as proof of external payment readiness.

The release decision is evidence-based and tied to one immutable candidate commit and one deployed staging commit.

## Non-negotiable invariants

- Never run this programme against production payment credentials or production customer data.
- Never mark a release GO from unit, browser, or synthetic-adapter tests alone.
- Never record OTPs, passwords, access tokens, API keys, callback secrets, payment credentials, customer PII, or full authorization headers in evidence.
- Do not enable payments, refunds, messaging, or fiscal capabilities until the corresponding provider contract and sandbox evidence have been reviewed.
- Do not deploy a candidate whose deployed SHA differs from the SHA that passed CI and acceptance.
- Do not automatically roll back a production database. Follow the controlled staging restore procedure first.

## Verification layers

| Layer | Required evidence | Pass condition |
|---|---|---|
| Source integrity | Candidate commit SHA, clean working tree, reviewed diff | Candidate SHA is explicit; no uncommitted source changes |
| Static/API | `npm run check`, `npm run check:api` | Both exit successfully |
| Automated regression | `npm test`, `npm run test:agent`, `npm run test:browser` | Every suite exits successfully |
| Integration configuration | `npm run check:integrations` | Configuration is internally valid; this is not a provider connectivity test |
| Staging deployment | HTTPS liveness/readiness probes and anonymous-admin denial | All probes pass against the candidate deployment |
| Payment sandbox | Authenticated provider event, duplicate/replay rejection, lookup/recovery, ledger reconciliation, refund outcome | Provider references and expected/actual outcomes are recorded; no duplicate financial effect |
| Journey operations | Viewing request, agent acceptance, driver rejection/reoffer, driver acceptance, completion, expiry and cancellation | Customer, agent, driver and operations states agree |
| Recovery | Backup integrity check and controlled staging restore/rollback drill | Restored database passes integrity/foreign-key checks and staging smoke probes |
| Release review | Evidence manifest, unresolved defect list, owner sign-off | No unresolved critical/high-severity release blocker |

## Evidence manifest

The release evidence bundle should contain a machine-readable manifest with:

- `candidateSha`: exact Git commit under review
- `stagingSha`: exact commit deployed to staging
- `ciRunUrl` and `ciConclusion`
- `localAcceptanceConclusion` and per-suite outcomes
- `stagingProbeConclusion`, timestamp and sanitized staging origin
- `providerSandboxConclusion` and opaque provider event/reference IDs
- `journeyScenarioOutcomes` for payment, reservation, dispatch, cancellation and refund cases
- `backupRestoreConclusion`, backup timestamp and database integrity result
- `openBlockers` with severity, owner and disposition
- `decision`: `GO` or `NO_GO`

Missing evidence must be represented as `NOT_VERIFIED`, never inferred as PASS. The manifest must not contain secrets or personal data. Store detailed evidence as access-controlled CI artifacts; retain only sanitized metadata in the repository.

## Required negative and recovery cases

1. Duplicate payment callback produces no second ledger posting or fulfilment.
2. Invalid signature and stale/replayed callback are rejected.
3. Provider timeout or ambiguous submission is resolved by idempotent lookup/retry, not a second transfer.
4. Expired reservation cannot be paid or assigned as an active viewing.
5. Driver rejection triggers a bounded replacement offer; no driver is silently marked assigned.
6. Cancellation and refund preserve an auditable state transition and reconcile against the provider.
7. Anonymous users cannot access administrator endpoints.
8. A failed readiness probe blocks release even if liveness succeeds.
9. Backup restore is verified on isolated staging data before any production release decision.

## Current repository baseline and known limitations

The current V10-B acceptance script runs syntax checks, unit/API tests, agent tests and browser suites, then writes a SHA-associated local report. It explicitly records the deployed staging gate as `NOT_VERIFIED` and identifies its payment provider as a synthetic test adapter. The existing staging smoke script performs read-only HTTPS liveness/readiness checks and verifies anonymous administrator denial.

The current GitHub Actions workflow validates the OpenAPI contract and runs the V10-B acceptance gate, then uploads acceptance evidence. This V10-C specification does not duplicate that workflow.

Known operational constraints documented in V10-B remain release blockers until addressed or explicitly accepted for the pilot: the staging gateway is an external integration rather than a direct Safaricom sandbox implementation; SQLite and the in-process rate limiter are only validated for a single application replica; live provider credentials, callback acceptance, external monitoring, backup/restore and deployed-SHA parity require environment-specific proof.

## GO / NO-GO rule

**GO** only when every applicable verification layer has PASS evidence for the same candidate release and staging deployment, all external sandbox and recovery evidence is present, and no critical/high-severity blocker remains.

**NO-GO** when any required item is failed, missing, stale, tied to another SHA, or represented only by synthetic tests. A NO-GO is the safe default when evidence is unavailable.

## Execution order

1. Freeze and identify the candidate SHA.
2. Run the existing CI and V10-B acceptance workflow.
3. Deploy that exact SHA to isolated HTTPS staging.
4. Run read-only staging probes.
5. Execute sandbox payment, replay, recovery, reservation, dispatch, cancellation and refund scenarios.
6. Perform the isolated backup/restore drill.
7. Assemble and review the sanitized evidence manifest.
8. Record GO/NO-GO; production rollout remains a separate, explicitly approved operation.
