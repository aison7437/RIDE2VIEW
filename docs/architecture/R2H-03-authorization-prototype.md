# R2H-03 — Authorization Policy Prototype

**Status:** Prototype implementation; not production authorization  
**Branch:** `feature/r2h-03-authz-prototype`  
**Data:** Synthetic test fixtures only

## Objective

Implement a pure, deterministic policy evaluator that makes the health-domain deny-by-default rules executable and unit-testable without modifying existing Ride2View authentication, marketplace routes, database migrations, or production request handling.

## Files

- `server/health/authorization-policy.js`: pure policy evaluator and stable denial codes.
- `tests/ridehealth-authorization.test.js`: Node test-runner coverage for subject, platform role, clinician, AI, policy outage, and malformed context cases.

## Decision inputs

The evaluator expects trusted server-resolved facts:
- Policy service availability.
- Verified identity state.
- Active actor and health-specific role.
- Subject and resource ownership.
- Resource type/classification/jurisdiction.
- Action, purpose, and recipient.
- Verified lawful-basis decision.
- For clinicians, current verified professional credential and active care relationship.

The evaluator does not resolve these facts itself. A future API enforcement layer must obtain them from authoritative stores, never from browser-supplied role claims or request JSON.

## Implemented prototype rules

- Deny if policy evaluation is unavailable or identity is unverified.
- Deny disabled actors and generic platform roles.
- Deny mismatched subject/resource ownership.
- Require a verified lawful basis matching the requested purpose.
- Restrict subject actions to own records and defined operations.
- Require clinician credential validity, matching jurisdiction, active care relationship, organization match, and exact resource/action/purpose scope.
- Restrict AI to an AI-assistance purpose, subject-specific context, and narrow actions.
- Deny representative access until delegated-authority workflows are specified.

## Important limitation

This is not yet a complete authorization system. It has no persistent consent registry, no real consent grant/revocation API, no authentication integration, no database enforcement, no audit writer, no service-to-service credentials, no API middleware, no clinical record store, and no FHIR implementation. The evaluator returns audit obligations; it does not itself write audit events.

The prototype now evaluates an explicit consent object when the supplied lawful basis is CONSENT, including subject, purpose, recipient, resource type, action, validity window, status and version. However, the consent object is caller-supplied test context, not loaded from a persisted authoritative registry. A subsequent iteration must implement persisted, versioned consent decisions and race-safe revocation before any third-party or AI processing is enabled. The current tests validate policy branches only, not a deployed security boundary.

## Required next steps before production

1. Replace caller-assembled facts with trusted server-side adapters.
2. Implement persisted purpose-specific consent and lawful-basis records.
3. Add transactional revocation/version checks and re-check long-running work before result release.
4. Add immutable/tamper-evident audit events and prove successful reads cannot occur without durable audit.
5. Implement PEP middleware before data retrieval and mutation.
6. Add separate health database credentials, migrations, network policy and KMS integration.
7. Add API-level adversarial tests, including direct HTTP calls, BOLA, cross-tenant access, replay, concurrency and outage.
8. Obtain legal, security, and clinical governance approvals before clinical processing.

## Run locally

Requires Node.js 24 or newer:

```bash
node --test tests/ridehealth-authorization.test.js
```

No real health data or external provider credentials are required.
