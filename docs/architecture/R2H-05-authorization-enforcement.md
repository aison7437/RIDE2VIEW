# R2H-05 — Authorization Enforcement Gate

**Status:** Framework-independent gate prototype; not wired to HTTP routes  
**Data:** Synthetic identifiers only  
**Production access:** Disabled

## Why this layer exists

The R2H-03 evaluator is a pure policy decision function. It must not be mistaken for an enforcement point. R2H-05 adds an orchestration boundary that resolves trusted facts, evaluates policy, writes a decision audit event, and invokes the protected operation only after an allow decision.

## Backend compatibility

The current Ride2View backend is a native Node.js HTTP server, not Express. This module is intentionally framework-independent. Future health routes must call the gate directly; they must not implement ad hoc authorization checks or access the health repository first.

## Trusted dependency contracts

- `resolveActor(principal)`: resolve active health identity and health role from a trusted server-side identity registry. Never trust role claims from request JSON, query parameters, headers or platform role alone.
- `resolveResource({resourceId, subjectId})`: load authoritative resource metadata and ownership from the health store. Never accept client-supplied owner, classification or jurisdiction.
- `resolveLawfulBasis({actor, subjectId, resource, action, purpose})`: return an authoritative, verified legal-basis decision for this exact processing operation.
- `consentRepository.withActiveConsent(scope, callback)`: required when lawful basis is consent; current active grant must be checked by the persistent authority.
- `resolveCareRelationship` and `resolveProfessionalCredential`: server-side professional relationship and credential evidence.
- `writeAudit(event)`: durable audit writer. It receives metadata only; no clinical content or raw resource ID.

## Execution contract

1. Require an authenticated platform principal.
2. Resolve active health actor from trusted state.
3. Resolve resource and verify subject ownership/type.
4. Resolve lawful basis and, for consent, acquire active persisted scope.
5. Evaluate R2H-03 policy.
6. Persist the allow/deny decision.
7. Invoke the protected operation only after successful authorization and audit persistence.

The operation callback must use server-resolved resource identifiers, return bounded data, and not stream clinical content or start an untracked background task. Long-running work must re-check authorization immediately before every release/export.

## Fail-closed behavior

Missing identity, resolver/database failure, absent consent authority, policy denial or audit write failure must prevent the protected operation. The gate returns generic errors; callers must not expose internal database or resolver details.

Audit events include actor/subject references, resource type, a SHA-256 hash of the resource identifier, action, purpose, decision, reason code, policy version, request ID and timestamp. They exclude clinical payloads and raw resource IDs. Hashing identifiers is pseudonymization, not anonymization; protect the audit store accordingly.

## Important limitations

- This is not yet integrated into `server/app.js` or any HTTP endpoint.
- There is no trusted health identity registry or resource resolver.
- No durable health audit store exists yet; `writeAudit` is an injected contract.
- R2H-04 consent repository currently needs a follow-up contract correction to return validity metadata to the enforcement gate.
- The gate does not create legal-basis conclusions; the injected service must be reviewed by Kenyan privacy/health counsel.
- No PostgreSQL integration, HTTP tests, or CI execution has been performed.

## Required next work

1. Correct R2H-04 consent return contract and exercise it against PostgreSQL.
2. Implement durable append-only health audit storage and independent integrity anchoring.
3. Implement trusted health actor/resource/lawful-basis adapters.
4. Add health HTTP routes that call this gate before protected reads/writes.
5. Add end-to-end HTTP tests for BOLA, role escalation, consent revocation, stale scope, audit failure, outage and request replay.
6. Keep clinical ingestion and AI assessments disabled until governance approval.
