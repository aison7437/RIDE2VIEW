# Multi-role workspace authorization — v1

## Model

A Ride2View account has one identity and may hold several independent workspace grants. `users.role` remains a compatibility/default-workspace field; it is no longer sufficient evidence of elevated access. The authoritative grant state is `user_role_grants`.

Supported grants are `customer`, `agent`, `driver` and `admin`. Agent and driver grants are independently requested, reviewed, suspended and revoked. Every decision is appended to `user_role_grant_events`.

## Request authorization

The session cookie authenticates the identity. An optional `X-R2V-Workspace` request header selects the workspace context. The backend resolves the header against an unexpired `ACTIVE` grant on every request. A header value is a selector, never a credential. Missing or inactive grants fail closed.

Requests without a workspace header retain the account's active legacy role when possible, otherwise the baseline customer workspace. The customer homepage and Ride2Go customer booking route explicitly select the customer workspace.

Pending agent and driver grants receive only a narrow onboarding allowlist: profile completion, document upload/read, evidence submission, the driver verification dashboard and `/api/auth/me`. Operational listings, leads, dispatch, earnings and other elevated APIs remain blocked until grant approval.

## Approval gates

- Agent grant approval requires account verification plus current approved identity and agency evidence.
- Driver grant approval requires account verification plus a current approved driver profile and all required documentary evidence.
- Grant approval does not replace business-domain checks. Listing publication still requires the property supply authority; driver dispatch still requires current driver eligibility and assignment checks.
- Admin grant creation is not self-service. It requires trusted provisioning or an existing administrator grant.

## Web routes

- Customer: `/`
- Agent: `/agent`
- Ride2Go customer booking: `/ride2go` (preserved)
- Ride2Go driver: `/ride2go/driver`
- Admin: `/admin`

The old `/driver` path redirects to the isolated driver workspace.

## Migration and operational cautions

Schema v29 creates role grant and event tables. `initializeRoleGrants` runs after the core `users` table is installed, backfills existing accounts, and installs account-seeding triggers. This ordering is intentional: the migration runner executes before the base `users` table is created on a fresh database.

Before production rollout, take a database backup, rehearse schema v29 on a production-shaped copy, verify the legacy account backfill, and test customer, agent, driver and admin sessions against the actual staging API. Do not treat a frontend preview build as backend authorization evidence.
