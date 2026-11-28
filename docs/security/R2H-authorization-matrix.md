# R2H Authorization Matrix

**Status:** Proposed policy baseline; not yet implemented  
**Data mode:** Synthetic test fixtures only

## 1. Core rules

- Authentication is not authorization.
- Platform roles are not sufficient to grant health access.
- Every request is scoped to a subject, resource, action, purpose, recipient, and jurisdiction.
- Deny by default, including when policy or consent services are unavailable.
- A professional account does not imply a patient relationship.
- No health-derived information is available to marketplace ranking, advertising, dispatch, or general support tooling.

## 2. Role definitions

| Principal | Baseline capability |
|---|---|
| Subject/customer | Manage own health profile and own authorized records |
| Patient-authorized representative | Only explicitly delegated scope, subject to legal authority checks |
| Verified clinician | Only assigned patient/care relationship scope and permitted purpose |
| Provider organization staff | Administrative metadata only unless separately authorized |
| Ride2Health AI service | Only minimum authorized data required for the declared AI task |
| Health security operator | Security metadata; clinical payload access denied by default |
| Platform administrator | Platform account and infrastructure metadata; no clinical payload |
| Property agent / driver / merchant | No health-domain permissions |
| External integration | Narrow service identity, explicit purpose, resource and field scope |

## 3. Action matrix

Legend: **Own** = subject's own records; **Scoped** = only active, authorized relationship and resources; **No** = denied; **Meta** = minimal non-clinical metadata only.

| Principal | Read | Create | Amend | Export/share | Consent administration |
|---|---|---|---|---|---|
| Subject/customer | Own | Own submissions | Corrections through provenance-preserving workflow | Own, subject to policy | Own grants/withdrawals |
| Authorized representative | Scoped | Scoped if delegated | No by default | Scoped if explicitly delegated | Only delegated legal authority |
| Verified clinician | Scoped | Scoped clinical entries | Amend own entries via versioned correction | Only if separately permitted | No |
| Provider organization staff | Meta | Meta | Meta | No clinical export | No |
| Ride2Health AI | Minimum authorized subset | Derived output in separate namespace | No source-record amendment | No | No |
| Health security operator | Meta | Security events | No clinical changes | No clinical export | No |
| Platform administrator | No | No | No | No | No |
| Property agent/driver/merchant | No | No | No | No | No |
| External integration | Explicit field/resource scope | Explicit endpoint scope | No by default | Explicit contract scope | No |

## 4. Mandatory policy inputs

Every decision must include:
- Actor identity and authentication assurance.
- Actor status and role.
- Subject identity.
- Resource ID, type, classification, and owner.
- Requested action.
- Declared purpose and allowed-purpose mapping.
- Recipient/service identity.
- Consent status and exact scope where consent is the basis.
- Other applicable lawful basis and conditions, where relevant.
- Care relationship status and scope for clinician access.
- Professional credential status and expiry.
- Organization/tenant boundary.
- Data residency/transfer constraints.
- Session risk and policy version.

## 5. Care relationship requirements

A clinician relationship is a separate, auditable object with subject, practitioner, organization, purpose, scope, start/end, status, evidence, and creator. It must be verified and revocable/expirable. Do not infer a relationship from a clinician's search, patient invitation alone, or an organization membership.

Caregiver/guardian relationships require distinct legal authority and scope. Minor, guardianship, capacity, and emergency-access workflows remain blocked until separate policy approval.

## 6. Consent enforcement

Where consent is the relied-upon basis:
- Match exact subject, purpose, resource class, recipient, action, and validity window.
- Check current status at enforcement time.
- Revocation invalidates future requests and queued work.
- Do not allow stale cache or long-lived bearer tokens to bypass withdrawal.
- Keep consent evidence immutable/versioned; represent withdrawal as a new event.
- Do not erase records solely because consent is withdrawn where another lawful retention obligation applies; apply the documented legal decision.

## 7. Decision outcomes

Use stable machine-readable codes:
- ALLOW
- IDENTITY_UNVERIFIED
- ACTOR_DISABLED
- ROLE_DENIED
- SUBJECT_MISMATCH
- CONSENT_REQUIRED
- CONSENT_REVOKED
- LAWFUL_BASIS_MISSING
- PURPOSE_MISMATCH
- RECIPIENT_MISMATCH
- CARE_RELATIONSHIP_REQUIRED
- CARE_RELATIONSHIP_EXPIRED
- PROFESSIONAL_CREDENTIAL_INVALID
- RESOURCE_OUT_OF_SCOPE
- JURISDICTION_BLOCKED
- SESSION_RISK_BLOCKED
- POLICY_UNAVAILABLE

Do not reveal another subject's existence through error messages. Return a privacy-preserving response while recording a detailed internal denial event.

## 8. Enforcement sequence

1. Authenticate the actor.
2. Resolve actor and subject references server-side.
3. Load resource metadata without exposing payload.
4. Resolve purpose and recipient.
5. Validate role, organization, care relationship, credentials, and jurisdiction.
6. Resolve lawful basis and consent where applicable.
7. Evaluate ABAC policy.
8. Enforce obligations (redaction, field limits, no-export, step-up auth).
9. Retrieve or mutate data only after allow.
10. Emit audit event with correlation ID and policy version.
11. Re-check authorization for long-running jobs and before release/export.

## 9. Non-negotiable invariants

- Client-provided subject IDs are never trusted without ownership/relationship validation.
- A platform administrator cannot grant themselves clinical access.
- Service-to-service calls use distinct service identities and scoped credentials.
- No broad wildcard permission.
- No authorization bypass for internal AI tools.
- Policy outage means deny.
- Every successful sensitive operation has a corresponding audit event.
- Authorization is tested against direct API calls, not just UI navigation.
