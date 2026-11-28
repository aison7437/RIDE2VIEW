# R2H-02 — Health Data Governance Architecture

**Status:** Proposed architecture; review required  
**Branch:** `feature/r2h-02-health-governance`  
**Clinical data status:** Ingestion disabled  
**Scope:** Governance specification only. This document does not authorize production clinical processing.

## 1. Purpose

Establish enforceable boundaries for health information before Ride2Health accepts, stores, shares, or analyzes real medical information. Ride2Health is a separately governed product domain within the Ride2View ecosystem. It is launched from the authenticated customer Profile, but is not a marketplace feature and must not expose clinical information to Ride2View, Ride2Go, commerce, advertising, or unrelated operations.

## 2. Architectural decisions

1. **Independent health service boundary.** Health APIs, authorization, consent, audit, and clinical data access are owned by the Ride2Health domain.
2. **Dedicated PostgreSQL target.** The intended production topology uses a dedicated health database, separate database identity and credentials, independent backups, encryption-key scope, network policy, and migration lifecycle. Existing repository persistence is not silently repurposed as clinical storage.
3. **Shared authentication, separate authorization.** Platform authentication may establish a verified platform identity and session. It does not grant health-resource permissions.
4. **Fail closed.** If identity, policy, consent, care relationship, source trust, or policy dependencies cannot be evaluated, access is denied.
5. **No health-data propagation.** Health data and health-derived inferences must not flow into property ranking, driver dispatch, advertising, general analytics, or marketplace personalization.
6. **No clinical ingestion in this milestone.** Use synthetic fixtures only. No patient uploads, lab connections, clinical records, diagnoses, prescriptions, or production provider integrations.
7. **Interoperability by design.** Model future exchange using appropriate HL7 FHIR resources and profiles, with explicit mapping and provenance. Do not claim FHIR conformance until validated against selected implementation guides and test suites.

## 3. Trust domains

| Domain | Responsibility | Explicit non-responsibility |
|---|---|---|
| Platform Core | Authentication, account identity, sessions, navigation | Clinical authorization |
| Ride2View | Listings, agents, viewings, property transactions | Health record access |
| Ride2Go | Drivers, dispatch, journeys, fares | Health record access |
| Ride2Health | Health consent, health authorization, health records, clinical audit, health AI | Property or mobility decisions |
| External providers | Source clinical information and professional services | General platform administration |

A principal authenticated by Platform Core must be re-authorized by Ride2Health for every protected health operation. Do not accept a role claim from the browser as an authorization decision.

## 4. Data roles and accountability

Determine controller, joint-controller, processor, recipient, and custodian roles from actual purposes, contracts, and operating arrangements before launch. Do not label the patient as the absolute legal owner of every clinical record or assume the platform is merely a processor. Maintain a processing-activity register and data-flow inventory.

The individual is the data subject and must be supported in exercising applicable rights. Health information is sensitive personal data. Apply purpose limitation, data minimization, accuracy, storage limitation, security, transparency, and accountability.

## 5. Classification

| Class | Description | Examples | Baseline handling |
|---|---|---|---|
| H0 | Platform identity references | Opaque platform subject ID | Keep minimum reference in health domain |
| H1 | Wellness and health preferences | Goals, preferences | Restricted health access |
| H2 | Personal health information | Allergies, medication history, patient-reported history | Highly restricted |
| H3 | Clinical source records | Lab reports, clinician notes, diagnoses | Highly restricted; provenance required |
| H4 | Derived health information | AI summaries, risk explanations, care suggestions | Highly restricted; label as derived and non-authoritative |

Classification does not replace field-level policy. Do not place health details in general profile fields, application logs, URLs, push notifications, support tickets, or analytics events.

## 6. Lawful basis and consent

Consent is not a universal substitute for identifying and documenting the lawful basis for each processing purpose. Before enabling a purpose, document the applicable legal basis, any additional conditions for sensitive/health data, controller responsibilities, recipient, retention, cross-border implications, and user-facing notice.

Where consent is relied upon, it must be specific, informed, freely given, demonstrable, granular, versioned, and withdrawable. Separate permissions by purpose and recipient. A general terms-of-service acceptance is not clinical-data consent.

Consent evidence must include:
- Subject and authenticated actor references.
- Exact purpose and resource scope.
- Recipient or service identity.
- Notice and policy versions presented.
- Grant action, timestamp, channel, and evidence reference.
- Expiry where applicable, withdrawal timestamp, and status history.
- Language/format of the notice where needed to demonstrate informed choice.

Withdrawal blocks future processing that depends on that consent, including queued work and cached grants. It does not automatically erase records that must be retained under another lawful basis or legal obligation. Record that distinction and communicate it to the data subject.

## 7. Authorization model

Use RBAC for baseline role capabilities and ABAC for contextual decisions. Every decision must evaluate:
- Authenticated actor and assurance level.
- Target subject and resource ownership.
- Requested action.
- Purpose of use.
- Active lawful basis and, where relied upon, valid consent.
- Recipient and organization scope.
- Verified professional status and active care relationship where relevant.
- Resource classification and jurisdiction.
- Session risk, credential status, and policy version.

The policy decision point returns a decision and obligations. A policy enforcement point must enforce it immediately before data retrieval or mutation. Never rely on UI visibility, route guards, or client-side role checks.

Required defaults:
- Deny on missing, stale, conflicting, or unavailable policy inputs.
- No wildcard access to a subject's entire record by default.
- No privilege inheritance from Ride2View/Ride2Go administrators.
- No clinician access based only on professional role or registration.
- No caregiver access without a separately established authority and scope.
- No emergency/break-glass access until a separate legal, clinical, and operational design is approved.

## 8. Data architecture

Target bounded components:
- Health API / service gateway.
- Health identity mapping.
- Consent and lawful-basis registry.
- Authorization policy decision and enforcement points.
- Clinical record service.
- Private encrypted document storage.
- Clinical audit service.
- Key-management integration.
- Health AI orchestration with purpose-specific data minimization.

Use a dedicated PostgreSQL deployment/database and distinct service credentials. Apply least-privilege grants, private networking, encryption in transit and at rest, managed key lifecycle, tested backup/restore, and database-level isolation such as Row-Level Security where it strengthens—not replaces—application authorization.

Keep clinical payloads out of audit events. Store only the minimum identifiers and metadata required for accountability. Keep object storage private; use short-lived, narrowly scoped retrieval grants rather than public URLs.

## 9. Provenance and AI-derived content

For every health record, distinguish patient-reported, device-generated, provider-authored, imported, and AI-generated information. Preserve source, author/organization where known, timestamps, import method, verification state, transformations, and correction history.

AI output must be stored separately from source clinical evidence. Label it as AI-generated, retain model and policy versions, source references, generation timestamp, uncertainty/limitations, and review status. Do not present AI output as a diagnosis, prescription, or clinician decision. Do not use identifiable health data to train models or improve unrelated products without a separately reviewed lawful basis, safeguards, and transparent controls.

## 10. Audit, retention, and rights

Record sensitive reads, writes, exports, shares, denials, consent changes, privileged operations, and policy changes. Audit records should be append-only or tamper-evident, time-synchronized, access-controlled, monitored, and retained according to a documented schedule. Do not log clinical values or document contents.

Define operational workflows for access, correction, portability/export, objection, restriction, withdrawal, erasure, retention exceptions, legal holds, and complaints. Retention schedules must be purpose- and record-specific and approved by Kenyan privacy/health counsel. Deletion must cover replicas, derived data, caches, and downstream recipients where legally required, with documented exceptions.

## 11. Interoperability

Adopt a versioned internal canonical model with explicit FHIR mappings. Candidate resources include Patient, Observation, Condition, AllergyIntolerance, MedicationStatement/MedicationRequest (only where clinically and legally appropriate), Encounter, Practitioner, Organization, Provenance, Consent, and DocumentReference. Select FHIR version and national/provider implementation guides only after integration requirements are confirmed. Validate terminology, units, identifiers, profiles, and provenance; do not infer clinical equivalence from similar field names.

## 12. Operational and security requirements

- Separate secrets, database roles, keys, backups, and network policies from marketplace workloads.
- MFA and just-in-time approval for privileged operators.
- No standing administrator access to clinical payloads.
- Break-glass is disabled until separately approved.
- Rate limits and abuse monitoring on sensitive endpoints.
- No health details in telemetry, traces, crash reports, or third-party analytics.
- Document incident response, breach assessment, notification decision-making, and recovery.
- Threat-model all data flows, integrations, AI tools, and export paths.
- Complete DPIA and applicable ODPC registration/consultation requirements before production processing.

## 13. Release gates

No production health-data ingestion until all gates pass:
1. Controller/processor and lawful-basis assessment approved.
2. DPIA and data-flow inventory approved.
3. Consent and authorization policies reviewed.
4. Independent health data store and key management deployed.
5. Security tests cover cross-subject, cross-role, cross-tenant, revoked-consent, stale-token, export, and privileged-access cases.
6. Audit integrity and monitoring verified.
7. Backup, restore, retention, deletion, and incident-response procedures tested.
8. Clinical safety and professional oversight model approved for each clinical feature.
9. External integration agreements and transfer safeguards approved where applicable.
10. No unresolved critical or high-severity security findings.

## 14. Out of scope

This document does not authorize clinical-data collection, provider onboarding, telemedicine, diagnosis, prescribing, medication ordering, automated triage, clinical decision support, production AI processing, or cross-border transfer. Those require separate specifications and approvals.

## 15. Open decisions requiring accountable review

- Legal entity/entities acting as controller, joint controller, and processor for each purpose.
- Exact lawful basis and additional health-data conditions per processing activity.
- Record-specific retention schedules and legal holds.
- Data residency and cross-border transfer architecture.
- Professional verification sources and re-verification cadence.
- Care relationship creation, expiry, and dispute process.
- Guardian/minor/capacity workflows.
- Clinical safety classification and human escalation.
- FHIR version and Kenya/provider implementation profiles.
- Hosting provider, KMS, backup region, and incident response obligations.

**Approval:** Product, engineering/security, Kenyan data-protection counsel, and qualified healthcare regulatory/clinical governance reviewers must sign off before production clinical processing.
