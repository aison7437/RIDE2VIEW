'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeGrantInput,
  makeEventHash,
  createConsentRepository
} = require('../server/health/consent-repository');

const valid = () => ({
  subjectId: 'subject-001',
  recipientId: 'r2h-ai-assistant',
  purpose: 'AI_ASSISTANCE',
  resourceTypes: ['Observation', 'Condition'],
  actions: ['read', 'create_derived'],
  validFrom: new Date('2026-11-28T00:00:00.000Z'),
  expiresAt: new Date('2026-12-28T00:00:00.000Z'),
  grantedBy: 'subject-001',
  noticeVersion: 'health-ai-notice-v1',
  lawfulBasisCode: 'CONSENT',
  idempotencyKey: 'grant-request-0001'
});

test('normalizes a valid narrow consent grant', () => {
  const grant = normalizeGrantInput(valid());
  assert.equal(grant.subjectId, 'subject-001');
  assert.deepEqual(grant.resourceTypes, ['Observation', 'Condition']);
  assert.equal(grant.expiresAt, '2026-12-28T00:00:00.000Z');
});

test('rejects unsupported purposes, resources, actions and duplicate scopes', () => {
  const purpose = valid(); purpose.purpose = 'MARKETING';
  assert.throws(() => normalizeGrantInput(purpose), /purpose/);
  const resource = valid(); resource.resourceTypes = ['Observation', 'Everything'];
  assert.throws(() => normalizeGrantInput(resource), /resourceTypes/);
  const action = valid(); action.actions = ['read', 'read'];
  assert.throws(() => normalizeGrantInput(action), /actions/);
});

test('rejects invalid validity windows and missing notice evidence', () => {
  const dates = valid(); dates.expiresAt = new Date('2026-11-27T00:00:00.000Z');
  assert.throws(() => normalizeGrantInput(dates), /expiresAt/);
  const notice = valid(); notice.noticeVersion = '';
  assert.throws(() => normalizeGrantInput(notice), /noticeVersion/);
});

test('event hash is deterministic and changes when event content or predecessor changes', () => {
  const event = { scopeId: 'scope-1', version: 1, eventType: 'GRANTED', actorId: 'subject-001' };
  const first = makeEventHash('', event);
  assert.equal(first, makeEventHash('', event));
  assert.notEqual(first, makeEventHash('previous-hash', event));
  assert.notEqual(first, makeEventHash('', { ...event, eventType: 'REVOKED' }));
});

test('repository refuses to initialize without an injected PostgreSQL-compatible pool', () => {
  assert.throws(() => createConsentRepository(null), /PostgreSQL-compatible pool/);
});
