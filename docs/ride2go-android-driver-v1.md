# Ride2Go Android Driver V1 — implementation plan and acceptance gates

## Scope

Build an Android-first driver client for both cars and motorcycles. Reuse the existing Ride2View Node API and Ride2Go V3 authorities. Do not fork trip, payment, identity, document-review, dispatch, or audit logic into the mobile client.

The driver workspace is `/ride2go/driver` in the web platform. The Android application is a separate Expo/React Native client in `apps/android`, sharing the same API contracts and server-side authorization.

## Baseline findings

The repository already contains driver/vehicle document onboarding, operations review, online/offline availability, Ride2Go trip requests and quotes, manual payment verification, driver offers, pickup-code start, trip completion, refund records, and shared vehicle/driver conflict checks. The authoritative workflows are described in `docs/driver-onboarding-ride2go-v3.md` and implemented under `server/mobility`.

The existing Next.js `/ride2go` page is a trip-history shell; it explicitly says the new experience is being connected in stages. A native Android client and a fully integrated driver experience have not been verified. The existing driver profile stores make/model/capacity but does not yet establish an explicit car-versus-motorcycle category. Treat that as a schema and validation gap, not as an already-supported feature.

Identity V2 must be reconciled with the operational mobility authorities before the mobile app is allowed to use multi-role memberships. The Identity V2 schema note describes a persistence foundation and says membership rows alone do not grant access. All operational authorization must remain server-side and fail closed.

## Branch and release controls

- Base branch: `feature/identity-v2-role-isolated-workspaces`.
- Implementation branch: `feature/ride2go-android-driver-v1`.
- Never commit to `main`, the preserved P0 security branch, or existing draft PR branches.
- No production deployment, production environment-variable changes, database migration on production data, or merge as part of this work.
- Use Vercel Preview only after a successful branch CI run.
- Staging acceptance remains blocked until the real HTTPS staging API origin is supplied and independently verified.

## Architecture

### Android client

The initial Android client scaffold is committed under `apps/ride2go-android`, using the existing Expo project identity `Ride2View` / `ride2view` and the previously established Expo SDK 57 baseline. It implements OTP sign-in, server-side driver-role gating, onboarding status, availability, offer/trip views, arrival, pickup-code start, completion and external navigation handoff. It does not yet capture/upload documents, run background GPS, provide push notifications, or display earnings. Driver acceptance remains disabled until an immutable gross fare, platform fee and driver-share disclosure is returned by the server. The real Expo project ID and Android application package must be verified before EAS device builds; no duplicate Expo project is to be created.

Use Expo / React Native with Android as the first target. Keep UI state local; keep business state authoritative on the server. Persist only the minimum session material using platform-secure storage. Do not store identity documents, pickup codes, payment references, or long-lived secrets in ordinary AsyncStorage or logs.

Screens:
1. Sign-in and session recovery.
2. Driver onboarding status and private document upload.
3. Vehicle profile: category, make, model, plate, passenger capacity and document status.
4. Availability: online/offline with clear eligibility reason.
5. Incoming offer: pickup, destination, tier, scheduled time, passenger count, quote/driver share disclosure, expiry countdown.
6. Active trip: navigate externally or with an approved map SDK; arrival; private pickup-code entry; start; completion.
7. Earnings and statements: server ledger only; pending, earned, payable and paid amounts distinguished.
8. Safety, incident reporting, support and account/profile settings.

### Vehicle model

Add an explicit `vehicleCategory` enum: `car` or `motorcycle`. It is required on every new or updated driver profile. Existing records require a reviewed migration/backfill; do not silently infer category from make/model. Enforce capacity policy server-side: cars 1–4 passenger seats for this initial service; motorcycles 1 passenger, with rider/helmet and applicable licensing constraints verified operationally. If existing product policy uses a different passenger-count convention, normalize and document it before migration. A motorcycle must never be offered a request whose passenger count or luggage/vehicle constraints exceed its approved profile.

A vehicle category change is a material profile revision: force offline, invalidate driver approval, require fresh operations review, and reject active conflicting assignments before save. Preserve the shared car/vehicle conflict check across property-viewing dispatch and Ride2Go.

### Identity and authorization

- Use the existing authenticated session and server identity.
- A client-selected workspace is navigation only; it is never a grant.
- Resolve permissions from the authenticated principal and approved, unexpired membership/driver evidence on every protected operation.
- Enforce organization scope, resource ownership, role, approval status, evidence expiry, suspension/revocation and active vehicle assignment at the server boundary.
- Keep operations review separate from driver self-service. A driver cannot approve their own identity, vehicle or eligibility evidence.
- Preserve append-only audit events and redact secrets, pickup codes, document bytes and payment credentials from logs.
- Do not let a driver see another driver's offers, trips, documents, earnings or payout data.

### Commercial policy

Use a low introductory platform fee, proposed initial default **8% of the completed customer fare**, configurable by operations through a versioned, immutable policy. This is a proposal for pilot validation, not a published commitment. Require an explicit policy approval before activation.

For every quote/offer, show the driver the expected gross fare, platform fee, estimated driver share and any separately charged payment-provider costs before acceptance. Freeze the applicable policy version on the trip. Do not change the rate retroactively. Do not deduct the fee twice. Keep customer fare, platform revenue, driver payable, refund liability, tax and payment-processing costs as separate ledger concepts.

Driver earnings are not inferred from trip completion alone. Post the driver earning and platform fee through an idempotent, balanced ledger transaction after the existing trip/payment authorities confirm the qualifying state. A payout is a separate operation requiring an actual payment reference and reconciliation; no automated payout is implied by this release.

### API and backend changes

Extend the existing mobility profile schema and validation with `vehicleCategory`, category-specific capacity rules, and explicit revision invalidation. Add contract coverage to OpenAPI 3.1 and the route inventory only if routes change. Prefer reusing existing endpoints:
- `GET/PUT /api/driver/profile`
- `PUT /api/driver/availability`
- `GET /api/mobility/dashboard`
- `POST /api/mobility/documents`
- `POST /api/mobility/checks/driver/submit`
- `POST /api/ride2go/assignments/:id/respond`
- `POST /api/ride2go/trips/:id/arrive|start|complete`

Do not add parallel endpoints for existing operations. New earnings/fee endpoints, if required, must be read-only to drivers and scoped to the authenticated driver; posting remains server-internal or operations-controlled.

## Delivery sequence

### P0 — security and release foundation
1. Reconcile Identity V2 memberships with mobility driver authorization; document exact principal-to-driver mapping.
2. Verify role isolation, organization scope, resource ownership, fail-closed behavior, reviewer separation, expiry and revocation.
3. Fix existing identity test syntax/timeout issues before layering new tests.
4. Establish CI checks and a staging origin; retain current P0 release blockers.

### P1 — car/motorcycle domain support
1. Add `vehicleCategory` migration with explicit legacy handling.
2. Add car/motorcycle capacity validation and document evidence rules.
3. Invalidate approvals on material profile/vehicle edits.
4. Add tests for same-driver and same-plate conflicts across Ride2Go and property viewing dispatch.

### P2 — Android driver MVP
1. Create Expo Android app under `apps/android`.
2. Implement sign-in, onboarding status, profile, document submission, online/offline and offer inbox.
3. Implement offer acceptance/rejection with server version/idempotency semantics.
4. Implement arrival, pickup-code start and completion; never expose pickup code in driver API payloads or logs.
5. Add offline/poor-network states, retry-safe requests and app-resume refresh.

### P3 — low-fee economics
1. Add versioned fee policy, initially proposed at 8%.
2. Add a driver earnings ledger and fee reconciliation with idempotency.
3. Show estimated driver share before offer acceptance.
4. Keep payouts manual until a verified provider integration and reconciliation tests pass.

### P4 — staging pilot
1. Deploy only a Vercel Preview from this feature branch; backend staging must be a real HTTPS API origin.
2. Run local unit/contract/browser suites and the read-only staging smoke script.
3. Run Android emulator/device tests for permissions, app lifecycle, network loss and deep links.
4. Run end-to-end synthetic trips for car and motorcycle fixtures.
5. Pilot only after legal/regulatory review, real document review, payment-provider sandbox evidence, safety procedures and incident-response ownership are approved.

## Executable acceptance commands

From repository root:

```bash
npm ci
npm run check
npm test
npm run check:api
npm run test:agent
npm run test:browser
node --test tests/ride2go-post-trip.test.js
STAGING_URL=https://<verified-staging-origin> node scripts/ride2go-android-acceptance.js
```

Android build/test commands will be added with the Expo app and its pinned SDK/toolchain. Do not invent a successful build result before the project exists and the build runs.

## Acceptance criteria

### Security (all mandatory)
- Anonymous requests to driver profile, availability and Ride2Go trip APIs return 401.
- Customer, agent and driver cannot call operations review or pricing-write operations.
- Driver A cannot read or mutate Driver B profile, evidence, offers, trips, earnings or payout records.
- A driver cannot self-approve, approve another driver, or bypass a pending/rejected/revoked/expired review.
- Expired/revoked licence, insurance, inspection, commercial permit or driver approval prevents going online and accepting a new offer.
- A role switch or modified client payload does not change server permissions.
- Pickup code is visible only to the owning customer and never to drivers, operations responses, audit metadata or logs.
- Cross-service driver and vehicle conflicts prevent concurrent active assignments.

### Vehicle category
- A car profile persists `vehicleCategory=car`; a motorcycle profile persists `vehicleCategory=motorcycle`.
- Missing/unknown categories are rejected for new profiles.
- Motorcycle passenger count above one is rejected; car passenger count above approved capacity is rejected.
- Category change forces offline and requires fresh review.
- Same plate cannot be used for overlapping active assignments even if different driver accounts are attached.

### Trip lifecycle
- A ride request requires idempotency key, valid tier, future schedule with explicit UTC offset and valid passenger count.
- Operations must publish pricing and attach reviewed route evidence before quoting.
- Customer must explicitly accept the frozen quote and cancellation policy.
- Exact payment amount and unique actual reference are required before dispatch.
- Only a verified, eligible driver can receive/accept an offer.
- Offer expiry, stale versions, duplicate submissions and concurrent acceptance are handled without duplicate assignments.
- Trip start requires the customer-only pickup code; five wrong attempts lock it.
- Completion is idempotent and cannot be performed by customer/agent.
- Refund liability and actual refund settlement remain distinct.

### Commercial ledger
- Proposed 8% fee is versioned and frozen on each eligible trip.
- Driver sees gross fare, fee and expected net before accepting.
- Fee is applied exactly once; driver net + platform fee + separately represented charges reconcile to the gross.
- No earning is posted for unpaid, cancelled or unqualified trips.
- Duplicate completion/payment callbacks do not duplicate earnings.
- A payout is not marked paid without an actual provider/reference and reconciliation evidence.

### Android
- Expo SDK 57 dependency compatibility and Android JavaScript bundle pass in CI.
- App builds for Android with pinned Expo SDK and reproducible lockfile.
- Session survives app restart securely and logout invalidates local session.
- Permissions are requested only when needed and denial does not crash the app.
- Background/foreground transitions refresh trip state from the server.
- Network loss never creates a second request or duplicate acceptance.
- Offer expiry is server-authoritative; client countdown is informational.
- No mock driver, mock fare, mock payment or fabricated GPS/ETA appears in release builds.

## Release gate

No merge or production release until P0 security, vehicle category, trip lifecycle, ledger, Android device tests, CI, and genuine staging evidence all pass. A passing local suite does not establish staging or production readiness.
