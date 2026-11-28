# R2H Threat Model

**Status:** Initial STRIDE threat model; requires review against deployed architecture  
**Environment:** Synthetic-data prototype only  
**Clinical ingestion:** Disabled

## 1. Assets

- Health subject identity mappings.
- Health records and attachments.
- Consent and lawful-basis evidence.
- Professional credentials and care relationships.
- AI-derived health insights and source references.
- Encryption keys, service credentials, and backups.
- Audit events and policy configuration.
- Export packages and third-party integration credentials.

## 2. Trust boundaries

1. Browser/mobile client to platform authentication.
2. Platform identity to Ride2Health authorization.
3. Ride2Health API to policy decision/enforcement services.
4. Health application service to dedicated PostgreSQL.
5. Health service to private object storage/KMS.
6. Health service to AI model/tool providers.
7. Health service to clinicians, laboratories, and other external providers.
8. Audit pipeline to monitoring/retention systems.
9. Health domain to all marketplace domains.

## 3. STRIDE analysis

| Threat | Example | Required control |
|---|---|---|
| Spoofing | Stolen session or forged clinician identity | MFA/step-up, session revocation, professional verification |
| Tampering | Altered record or consent evidence | Versioning, integrity protection, append-only evidence, provenance |
| Repudiation | Actor denies reading/exporting a record | Reliable audit events, synchronized time, correlation IDs |
| Information disclosure | BOLA exposes another patient's record | Object-level authorization, RLS where suitable, negative tests |
| Denial of service | Health API or policy service overwhelmed | Rate limits, quotas, isolation, graceful fail-closed behaviour |
| Elevation of privilege | Marketplace admin obtains clinical access | Separate roles, credentials, keys, approval and monitoring |

## 4. Priority abuse cases

### A. Broken object-level authorization
Attacker changes a record, subject, document, or export identifier. Test every endpoint with cross-subject and cross-tenant IDs. Never trust identifiers supplied by the client.

### B. Consent revocation race
Consent is revoked while a job, session, export, or AI task is running. Re-check at retrieval and release boundaries; cancel queued work; invalidate caches and derived access grants.

### C. Privileged insider
Platform administrator or support operator attempts clinical access. Keep clinical payload access out of default admin roles. Require just-in-time, approved, time-bounded access for exceptional operational needs, with independent audit. No emergency override until separately approved.

### D. AI prompt injection and data exfiltration
A document or imported note contains instructions to reveal other records or invoke tools. Treat all source content as untrusted data; isolate instructions from content; allowlist tools; scope retrieval to the current authorization; prevent cross-subject memory; redact secrets; audit retrieval and output.

### E. Third-party leakage
AI, analytics, crash reporting, email, or notification provider receives health content. Maintain an integration inventory, data-processing terms, field allowlists, transfer assessment, and automated egress tests. Default to no content transmission.

### F. Backup and storage exposure
Public object bucket, over-privileged backup account, leaked signed URL, or unencrypted export. Private storage, short-lived scoped URLs, encryption, separate backup credentials, restore testing, and access monitoring.

### G. Stale token or cache
Revoked user or clinician retains access through a JWT or cached policy. Use short-lived credentials, server-side revocation/version checks, and avoid embedding durable health authorization in long-lived tokens.

## 5. Security controls

- Threat-model and review every new endpoint and integration.
- Server-side RBAC + ABAC and subject/resource authorization.
- Separate service identities, secrets, database roles, and keys.
- Encryption in transit and at rest with managed key rotation.
- MFA for professional and privileged access.
- Secure session lifecycle and credential revocation.
- Private object storage and scoped document access.
- Rate limiting and abuse detection.
- Data minimization and sensitive-field redaction in logs/traces.
- Append-only/tamper-evident audit with restricted readers.
- Dependency scanning, secret scanning, SAST, DAST, and penetration testing.
- Incident response playbooks and breach assessment process.

## 6. Minimum adversarial test suite

- Customer A cannot read, update, export, or infer Customer B's resources.
- Driver, agent, merchant, and ordinary platform admin cannot access health payloads.
- Clinician without a valid care relationship is denied.
- Clinician with expired credentials is denied.
- Consent revoked before request, during job, and before export release is enforced.
- Purpose or recipient mismatch is denied.
- Policy service outage is denied.
- Object-storage URL cannot be reused after expiry or by another subject.
- AI cannot retrieve records outside its task scope.
- Clinical payloads do not appear in application logs, traces, analytics, notifications, or crash reports.
- Audit tampering is detected.
- Backup restore preserves access controls and audit integrity.
- Export includes only permitted resources and is itself audited.

## 7. Release-blocking findings

Any cross-subject access, unauthorized clinical disclosure, privilege escalation, consent-bypass, public clinical object, or unlogged successful sensitive access is critical and blocks release. High-severity findings must also be resolved before production health processing. Risk acceptance requires documented accountable approval and cannot override legal obligations.
