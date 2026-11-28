'use strict';

const POLICY_VERSION = 'r2h-authz-prototype-1.0.0';

const DENY = Object.freeze({
  POLICY_UNAVAILABLE: 'POLICY_UNAVAILABLE',
  IDENTITY_UNVERIFIED: 'IDENTITY_UNVERIFIED',
  ACTOR_DISABLED: 'ACTOR_DISABLED',
  ROLE_DENIED: 'ROLE_DENIED',
  SUBJECT_MISMATCH: 'SUBJECT_MISMATCH',
  RESOURCE_OUT_OF_SCOPE: 'RESOURCE_OUT_OF_SCOPE',
  PURPOSE_MISMATCH: 'PURPOSE_MISMATCH',
  LAWFUL_BASIS_MISSING: 'LAWFUL_BASIS_MISSING',
  CONSENT_REQUIRED: 'CONSENT_REQUIRED',
  CONSENT_REVOKED: 'CONSENT_REVOKED',
  CONSENT_SCOPE_MISMATCH: 'CONSENT_SCOPE_MISMATCH',
  CARE_RELATIONSHIP_REQUIRED: 'CARE_RELATIONSHIP_REQUIRED',
  CARE_RELATIONSHIP_EXPIRED: 'CARE_RELATIONSHIP_EXPIRED',
  PROFESSIONAL_CREDENTIAL_INVALID: 'PROFESSIONAL_CREDENTIAL_INVALID',
  RECIPIENT_MISMATCH: 'RECIPIENT_MISMATCH',
  ACTION_DENIED: 'ACTION_DENIED',
  INVALID_CONTEXT: 'INVALID_CONTEXT'
});

const SUBJECT_ACTIONS = new Set(['read', 'create', 'request_correction', 'export']);
const CLINICIAN_ACTIONS = new Set(['read', 'create', 'request_correction']);
const AI_ACTIONS = new Set(['read', 'create_derived']);
const ALLOWED_HEALTH_ROLES = new Set(['subject', 'authorized_representative', 'verified_clinician', 'health_ai']);

function deny(code) {
  return Object.freeze({
    allowed: false,
    code,
    policyVersion: POLICY_VERSION,
    obligations: Object.freeze([])
  });
}

function allow(obligations = []) {
  return Object.freeze({
    allowed: true,
    code: 'ALLOW',
    policyVersion: POLICY_VERSION,
    obligations: Object.freeze([...obligations])
  });
}

function validTime(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function scopeContains(list, value) {
  return Array.isArray(list) && list.includes(value);
}

/**
 * Pure authorization decision prototype.
 *
 * IMPORTANT:
 * - actor/identity facts must come from trusted server-side resolution.
 * - this function does not authenticate users, persist consent, verify licences,
 *   fetch records, or write audit events.
 * - callers must enforce the returned decision before touching protected data.
 */
function evaluateHealthAccess(input, nowMs = Date.now()) {
  if (!input || typeof input !== 'object' || !Number.isFinite(nowMs)) {
    return deny(DENY.INVALID_CONTEXT);
  }

  const {
    policyAvailable,
    identityVerified,
    actor,
    subjectId,
    resource,
    action,
    purpose,
    recipientId,
    lawfulBasis,
    consent,
    careRelationship,
    professionalCredential
  } = input;

  if (policyAvailable !== true) return deny(DENY.POLICY_UNAVAILABLE);
  if (identityVerified !== true || !actor || typeof actor.id !== 'string' || !actor.id) {
    return deny(DENY.IDENTITY_UNVERIFIED);
  }
  if (actor.status !== 'ACTIVE') return deny(DENY.ACTOR_DISABLED);

  if (
    typeof subjectId !== 'string' || !subjectId ||
    !resource || typeof resource.id !== 'string' || !resource.id ||
    resource.subjectId !== subjectId ||
    typeof resource.type !== 'string' || !resource.type ||
    typeof action !== 'string' || !action ||
    typeof purpose !== 'string' || !purpose ||
    typeof recipientId !== 'string' || !recipientId
  ) return deny(DENY.INVALID_CONTEXT);

  if (!ALLOWED_HEALTH_ROLES.has(actor.healthRole)) return deny(DENY.ROLE_DENIED);
  if (!lawfulBasis || lawfulBasis.verified !== true || typeof lawfulBasis.code !== 'string' || !lawfulBasis.code) {
    return deny(DENY.LAWFUL_BASIS_MISSING);
  }
  if (lawfulBasis.purpose !== purpose) return deny(DENY.PURPOSE_MISMATCH);

  if (lawfulBasis.code === 'CONSENT') {
    if (!consent || typeof consent !== 'object') return deny(DENY.CONSENT_REQUIRED);
    if (consent.status === 'REVOKED' || consent.withdrawnAt) return deny(DENY.CONSENT_REVOKED);
    const startsAt = validTime(consent.startsAt);
    const expiresAt = consent.expiresAt == null ? null : validTime(consent.expiresAt);
    if (consent.status !== 'ACTIVE' || consent.subjectId !== subjectId ||
        consent.purpose !== purpose || consent.recipientId !== recipientId ||
        !scopeContains(consent.resourceTypes, resource.type) ||
        !scopeContains(consent.actions, action) ||
        !startsAt || startsAt > nowMs ||
        (consent.expiresAt != null && (!expiresAt || expiresAt <= nowMs)) ||
        !Number.isInteger(consent.version) || consent.version < 1) {
      return deny(DENY.CONSENT_SCOPE_MISMATCH);
    }
  }

  // A platform administrator, driver, agent, merchant or generic service role
  // is never promoted to health access by its platform privileges.
  if (actor.platformRole && ['admin', 'driver', 'agent', 'merchant', 'operations'].includes(actor.platformRole)) {
    return deny(DENY.ROLE_DENIED);
  }

  const isOwnSubject = actor.healthRole === 'subject' && actor.id === subjectId;
  const isClinician = actor.healthRole === 'verified_clinician';
  const isAi = actor.healthRole === 'health_ai';
  const isRepresentative = actor.healthRole === 'authorized_representative';

  if (isOwnSubject) {
    if (!SUBJECT_ACTIONS.has(action)) return deny(DENY.ACTION_DENIED);
    if (recipientId !== actor.id && action !== 'share') return deny(DENY.RECIPIENT_MISMATCH);
    return allow(action === 'export' ? ['AUDIT_EXPORT', 'REDACT_UNAUTHORIZED_FIELDS'] : ['AUDIT_ACCESS']);
  }

  if (isClinician) {
    if (!CLINICIAN_ACTIONS.has(action)) return deny(DENY.ACTION_DENIED);
    if (!professionalCredential || professionalCredential.verified !== true ||
        professionalCredential.status !== 'ACTIVE' ||
        professionalCredential.jurisdiction !== resource.jurisdiction ||
        !validTime(professionalCredential.expiresAt) ||
        validTime(professionalCredential.expiresAt) <= nowMs) {
      return deny(DENY.PROFESSIONAL_CREDENTIAL_INVALID);
    }
    if (!careRelationship || careRelationship.status !== 'ACTIVE' ||
        careRelationship.practitionerId !== actor.id ||
        careRelationship.subjectId !== subjectId) {
      return deny(DENY.CARE_RELATIONSHIP_REQUIRED);
    }
    const startsAt = validTime(careRelationship.startsAt);
    const endsAt = validTime(careRelationship.endsAt);
    if (!startsAt || startsAt > nowMs || (endsAt && endsAt <= nowMs)) {
      return deny(DENY.CARE_RELATIONSHIP_EXPIRED);
    }
    if (!scopeContains(careRelationship.resourceTypes, resource.type) ||
        !scopeContains(careRelationship.actions, action) ||
        !scopeContains(careRelationship.purposes, purpose) ||
        careRelationship.organizationId !== actor.organizationId) {
      return deny(DENY.RESOURCE_OUT_OF_SCOPE);
    }
    if (recipientId !== actor.id) return deny(DENY.RECIPIENT_MISMATCH);
    return allow(['AUDIT_ACCESS', 'MINIMIZE_FIELDS_TO_CARE_SCOPE']);
  }

  if (isAi) {
    if (!AI_ACTIONS.has(action) || purpose !== 'AI_ASSISTANCE') return deny(DENY.ACTION_DENIED);
    if (recipientId !== actor.id || actor.subjectId !== subjectId) return deny(DENY.RESOURCE_OUT_OF_SCOPE);
    if (resource.classification === 'H4' && action === 'read') return deny(DENY.ACTION_DENIED);
    return allow(['AUDIT_AI_ACCESS', 'NO_EXTERNAL_TOOL_EGRESS', 'NO_MODEL_TRAINING', 'LABEL_DERIVED_OUTPUT']);
  }

  if (isRepresentative) {
    // Delegation is deliberately not implemented in this prototype.
    return deny(DENY.ROLE_DENIED);
  }

  return deny(DENY.ROLE_DENIED);
}

module.exports = { POLICY_VERSION, DENY, evaluateHealthAccess };
