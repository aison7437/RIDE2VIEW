# Ride2Health profile-launched module — V1

## Product decision
Ride2Health AI is a customer-facing module inside Ride2View, not a separate application or a primary service-navigation destination. Customers discover it from their Profile. Opening it launches a dedicated full-page experience while retaining the existing Ride2View session.

## V1 implementation boundary
- Add a Ride2Health entry card to the authenticated customer profile only.
- Add a dedicated `/ride2health` page.
- Verify the existing session through `GET /api/auth/me`; allow only the customer role in this UI route.
- Provide a dedicated visual shell and module landing page.
- Do not create clinical records, diagnoses, prescriptions, health scores, sample biomarkers, or treatment recommendations.
- Clearly identify the page as an early-access foundation until health services are implemented.

## Navigation contract
- Main marketplace navigation remains unchanged.
- Ride2Go remains a separate primary service.
- Ride2Health is reached from `/customer` (Profile).
- The health page returns to `/customer` without requiring a new login.

## Security and data boundaries
This UI entry point is not a substitute for server-side authorization. Before any real health data is stored or exposed, implement:
1. Explicit, purpose-specific health consent and revocation.
2. Health-specific authorization policies and role scopes.
3. Separate health data ownership and API routes.
4. Access audit events, including actor, purpose, resource and timestamp.
5. Encryption, retention, export and deletion controls.
6. Clinical safety review and clinician escalation for regulated workflows.

Property agents, drivers, merchants and unrelated operational roles must not receive health records or health-derived profiling. Do not use health data for property ranking, advertising or unrelated personalization.

## Acceptance criteria
- The customer profile shows Ride2Health without adding it to the global service navigation.
- Non-customer roles do not see the entry card.
- The health route checks the existing authenticated role.
- Signed-out and unauthorized states do not reveal health content.
- The dedicated page contains no fabricated patient data or medical advice.
- Returning to Profile preserves the existing session.
- Existing property, mobility, commerce and authentication flows remain unchanged.

## Not included in V1
Health record persistence, laboratory integrations, clinical agents, disease pathways, risk scoring, appointment booking, family sharing, clinician dashboards, payment plans, provider integrations and production clinical workflows.
