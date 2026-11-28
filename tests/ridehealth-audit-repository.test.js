'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeAuditEvent, canonicalJson, createHealthAuditRepository } =
  require('../server/health/audit-repository');

const valid = () => ({
  eventType: 'HEALTH_ACCESS_DECISION',
  actorId: 'actor-1',
  subjectId: 'subject-1',
  resourceType: 'Observation',
  resourceRefHash: 'a'.repeat(64),
  action: 'read',
  purpose: 'PERSONAL_RECORD_ACCESS',
  decision: 'ALLOW',
  reasonCode: 'ALLOW',
  policyVersion: 'r2h-authz-prototype-1.0.0',
  requestId: 'req-1',
  occurredAt: '2026-11-28T12:00:00.000Z'
});

test('normalizes the allowlisted audit event schema', () => {
  const event = normalizeAuditEvent(valid());
  assert.equal(event.eventType, 'HEALTH_ACCESS_DECISION');
  assert.equal(event.decision, 'ALLOW');
  assert.equal(event.resourceRefHash.length, 64);
});

test('rejects clinical payload and unknown fields', () => {
  assert.throws(() => normalizeAuditEvent({ ...valid(), clinicalNotes: 'sensitive text' }), /unsupported audit field/);
  assert.throws(() => normalizeAuditEvent({ ...valid(), rawRecord: { bloodPressure: '120/80' } }), /unsupported audit field/);
});

test('rejects malformed resource hashes, decisions and reason codes', () => {
  assert.throws(() => normalizeAuditEvent({ ...valid(), resourceRefHash: 'record-1' }), /SHA-256/);
  assert.throws(() => normalizeAuditEvent({ ...valid(), decision: 'MAYBE' }), /decision/);
  assert.throws(() => normalizeAuditEvent({ ...valid(), reasonCode: 'contains free text' }), /stable code/);
});

test('canonical JSON sorts object keys and preserves array order', () => {
  assert.equal(canonicalJson({ z: 1, a: { y: 2, x: 3 } }), '{"a":{"x":3,"y":2},"z":1}');
  assert.equal(canonicalJson([2, 1]), '[2,1]');
});

test('repository requires dedicated pool and independent pseudonymization key', () => {
  assert.throws(() => createHealthAuditRepository({}, { pseudonymizationKey: 'x'.repeat(32) }), /PostgreSQL/);
  assert.throws(() => createHealthAuditRepository({ connect() {} }, { pseudonymizationKey: 'short' }), /32 bytes/);
});
