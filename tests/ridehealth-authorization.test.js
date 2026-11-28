'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateHealthAccess, DENY, POLICY_VERSION } = require('../server/health/authorization-policy');

const NOW = Date.parse('2026-11-28T12:00:00.000Z');
const base = () => ({
  policyAvailable: true,
  identityVerified: true,
  actor: { id: 'patient-a', status: 'ACTIVE', healthRole: 'subject', platformRole: 'customer' },
  subjectId: 'patient-a',
  resource: { id: 'record-a1', subjectId: 'patient-a', type: 'Observation', classification: 'H3', jurisdiction: 'KE' },
  action: 'read',
  purpose: 'PERSONAL_RECORD_ACCESS',
  recipientId: 'patient-a',
  lawfulBasis: { verified: true, code: 'DATA_SUBJECT_ACCESS', purpose: 'PERSONAL_RECORD_ACCESS' }
});

test('subject can read own scoped record and receives audit obligation', () => {
  const result = evaluateHealthAccess(base(), NOW);
  assert.equal(result.allowed, true);
  assert.equal(result.code, 'ALLOW');
  assert.equal(result.policyVersion, POLICY_VERSION);
  assert.ok(result.obligations.includes('AUDIT_ACCESS'));
});

test('cross-subject request is denied even when resource ID is known', () => {
  const input = base();
  input.subjectId = 'patient-b';
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.INVALID_CONTEXT);
});

test('platform administrator cannot inherit health access', () => {
  const input = base();
  input.actor = { id: 'admin-1', status: 'ACTIVE', healthRole: 'subject', platformRole: 'admin' };
  input.subjectId = 'admin-1';
  input.resource = { ...input.resource, subjectId: 'admin-1' };
  input.recipientId = 'admin-1';
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.ROLE_DENIED);
});

for (const role of ['driver', 'agent', 'merchant', 'operations']) {
  test(role + ' cannot access health records', () => {
    const input = base();
    input.actor = { id: role + '-1', status: 'ACTIVE', healthRole: role, platformRole: role };
    input.recipientId = input.actor.id;
    assert.equal(evaluateHealthAccess(input, NOW).code, DENY.ROLE_DENIED);
  });
}

test('unverified identity and unavailable policy both fail closed', () => {
  const identity = base(); identity.identityVerified = false;
  assert.equal(evaluateHealthAccess(identity, NOW).code, DENY.IDENTITY_UNVERIFIED);
  const policy = base(); policy.policyAvailable = false;
  assert.equal(evaluateHealthAccess(policy, NOW).code, DENY.POLICY_UNAVAILABLE);
});

test('missing or purpose-mismatched lawful basis is denied', () => {
  const missing = base(); missing.lawfulBasis = null;
  assert.equal(evaluateHealthAccess(missing, NOW).code, DENY.LAWFUL_BASIS_MISSING);
  const mismatch = base(); mismatch.lawfulBasis.purpose = 'MARKETING';
  assert.equal(evaluateHealthAccess(mismatch, NOW).code, DENY.PURPOSE_MISMATCH);
});

test('consent-based processing requires an active exact-purpose, recipient, resource and action grant', () => {
  const input = base();
  input.lawfulBasis = { verified: true, code: 'CONSENT', purpose: 'PERSONAL_RECORD_ACCESS' };
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.CONSENT_REQUIRED);
  input.consent = {
    status: 'ACTIVE', subjectId: 'patient-a', purpose: 'PERSONAL_RECORD_ACCESS',
    recipientId: 'patient-a', resourceTypes: ['Observation'], actions: ['read'],
    startsAt: '2026-01-01T00:00:00.000Z', expiresAt: '2027-01-01T00:00:00.000Z', version: 2
  };
  assert.equal(evaluateHealthAccess(input, NOW).allowed, true);
  input.consent.status = 'REVOKED'; input.consent.withdrawnAt = '2026-11-28T11:59:00.000Z';
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.CONSENT_REVOKED);
  input.consent.status = 'ACTIVE'; delete input.consent.withdrawnAt;
  input.consent.recipientId = 'another-recipient';
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.CONSENT_SCOPE_MISMATCH);
});

test('clinician needs verified current credential and an active scoped care relationship', () => {
  const input = base();
  input.actor = { id: 'clinician-1', status: 'ACTIVE', healthRole: 'verified_clinician', platformRole: 'clinician', organizationId: 'clinic-1' };
  input.subjectId = 'patient-a';
  input.recipientId = 'clinician-1';
  input.professionalCredential = { verified: true, status: 'ACTIVE', jurisdiction: 'KE', expiresAt: '2027-01-01T00:00:00.000Z' };
  input.careRelationship = {
    practitionerId: 'clinician-1', subjectId: 'patient-a', organizationId: 'clinic-1',
    status: 'ACTIVE', startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2026-12-31T00:00:00.000Z',
    resourceTypes: ['Observation'], actions: ['read'], purposes: ['PERSONAL_RECORD_ACCESS']
  };
  assert.equal(evaluateHealthAccess(input, NOW).allowed, true);
  input.careRelationship.subjectId = 'patient-b';
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.CARE_RELATIONSHIP_REQUIRED);
});

test('expired clinician credential and out-of-scope resource are denied', () => {
  const input = base();
  input.actor = { id: 'clinician-1', status: 'ACTIVE', healthRole: 'verified_clinician', platformRole: 'clinician', organizationId: 'clinic-1' };
  input.recipientId = 'clinician-1';
  input.professionalCredential = { verified: true, status: 'ACTIVE', jurisdiction: 'KE', expiresAt: '2026-01-01T00:00:00.000Z' };
  input.careRelationship = {
    practitionerId: 'clinician-1', subjectId: 'patient-a', organizationId: 'clinic-1',
    status: 'ACTIVE', startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2027-01-01T00:00:00.000Z',
    resourceTypes: ['Observation'], actions: ['read'], purposes: ['PERSONAL_RECORD_ACCESS']
  };
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.PROFESSIONAL_CREDENTIAL_INVALID);
  input.professionalCredential.expiresAt = '2027-01-01T00:00:00.000Z';
  input.careRelationship.resourceTypes = ['Condition'];
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.RESOURCE_OUT_OF_SCOPE);
});

test('AI service is restricted to authorized AI purpose and cannot export or read derived H4 output', () => {
  const input = base();
  input.actor = { id: 'r2h-ai-1', status: 'ACTIVE', healthRole: 'health_ai', platformRole: 'service', subjectId: 'patient-a' };
  input.recipientId = 'r2h-ai-1';
  input.purpose = 'AI_ASSISTANCE';
  input.lawfulBasis.purpose = 'AI_ASSISTANCE';
  assert.equal(evaluateHealthAccess(input, NOW).allowed, true);
  input.action = 'export';
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.ACTION_DENIED);
  input.action = 'read'; input.resource.classification = 'H4';
  assert.equal(evaluateHealthAccess(input, NOW).code, DENY.ACTION_DENIED);
});

test('disabled actors, malformed contexts and unsupported representative access are denied', () => {
  const disabled = base(); disabled.actor.status = 'DISABLED';
  assert.equal(evaluateHealthAccess(disabled, NOW).code, DENY.ACTOR_DISABLED);
  assert.equal(evaluateHealthAccess(null, NOW).code, DENY.INVALID_CONTEXT);
  const rep = base();
  rep.actor = { id: 'rep-1', status: 'ACTIVE', healthRole: 'authorized_representative', platformRole: 'customer' };
  rep.recipientId = 'rep-1';
  assert.equal(evaluateHealthAccess(rep, NOW).code, DENY.ROLE_DENIED);
});
