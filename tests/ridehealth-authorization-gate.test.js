'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHealthAuthorizationGate } = require('../server/health/authorization-gate');

function fixture(overrides = {}) {
  const calls = { operation: 0, audit: [], consent: 0 };
  const dependencies = {
    resolveActor: async () => ({
      id: 'subject-a', status: 'ACTIVE', healthRole: 'subject', platformRole: 'customer'
    }),
    resolveResource: async ({ resourceId, subjectId }) => ({
      id: resourceId, subjectId, type: 'Observation', classification: 'H3', jurisdiction: 'KE'
    }),
    resolveLawfulBasis: async () => ({
      verified: true, code: 'DATA_SUBJECT_ACCESS', purpose: 'PERSONAL_RECORD_ACCESS'
    }),
    writeAudit: async event => { calls.audit.push(event); },
    now: () => Date.parse('2026-11-28T12:00:00.000Z'),
    ...overrides
  };
  const gate = createHealthAuthorizationGate(dependencies);
  const input = {
    principal: { userId: 'session-user-a' },
    subjectId: 'subject-a',
    resourceId: 'record-a',
    resourceType: 'Observation',
    action: 'read',
    purpose: 'PERSONAL_RECORD_ACCESS',
    recipientId: 'subject-a',
    requestId: 'req-test-1'
  };
  const operation = async () => { calls.operation += 1; return { rows: [] }; };
  return { gate, input, operation, calls };
}

test('allows an authenticated subject to execute only after policy and audit', async () => {
  const f = fixture();
  const result = await f.gate.authorizeAndRun(f.input, f.operation);
  assert.deepEqual(result, { rows: [] });
  assert.equal(f.calls.operation, 1);
  assert.equal(f.calls.audit.length, 1);
  assert.equal(f.calls.audit[0].decision, 'ALLOW');
  assert.equal(f.calls.audit[0].resourceRefHash.length, 64);
});

test('rejects missing principal before touching resource data', async () => {
  const f = fixture();
  await assert.rejects(
    f.gate.authorizeAndRun({ ...f.input, principal: null }, f.operation),
    error => error.status === 401
  );
  assert.equal(f.calls.operation, 0);
});

test('rejects resource ownership mismatch before protected operation', async () => {
  const f = fixture({
    resolveResource: async ({ resourceId }) => ({
      id: resourceId, subjectId: 'subject-b', type: 'Observation'
    })
  });
  await assert.rejects(f.gate.authorizeAndRun(f.input, f.operation));
  assert.equal(f.calls.operation, 0);
});

test('denies platform driver even if a resolver incorrectly assigns subject role', async () => {
  const f = fixture({
    resolveActor: async () => ({
      id: 'driver-1', status: 'ACTIVE', healthRole: 'subject', platformRole: 'driver'
    })
  });
  await assert.rejects(f.gate.authorizeAndRun(f.input, f.operation));
  assert.equal(f.calls.operation, 0);
  assert.equal(f.calls.audit.at(-1).decision, 'DENY');
});

test('fails closed when audit persistence fails', async () => {
  const f = fixture({ writeAudit: async () => { throw new Error('storage unavailable'); } });
  await assert.rejects(
    f.gate.authorizeAndRun(f.input, f.operation),
    error => error.status === 503
  );
  assert.equal(f.calls.operation, 0);
});

test('fails closed when identity resolver fails', async () => {
  const f = fixture({ resolveActor: async () => { throw new Error('identity store offline'); } });
  await assert.rejects(
    f.gate.authorizeAndRun(f.input, f.operation),
    error => error.status === 503
  );
  assert.equal(f.calls.operation, 0);
});

test('requires the persistent consent authority for consent-based processing', async () => {
  const f = fixture({
    resolveLawfulBasis: async () => ({
      verified: true, code: 'CONSENT', purpose: 'PERSONAL_RECORD_ACCESS'
    })
  });
  await assert.rejects(
    f.gate.authorizeAndRun(f.input, f.operation),
    error => error.status === 503
  );
  assert.equal(f.calls.operation, 0);
});

test('consults persistent consent before operation and supplies consent version', async () => {
  const calls = { operation: 0, audit: [] };
  const f = fixture({
    resolveLawfulBasis: async () => ({
      verified: true, code: 'CONSENT', purpose: 'PERSONAL_RECORD_ACCESS'
    }),
    consentRepository: {
      withActiveConsent: async (scope, work) => {
        calls.consent = scope;
        return work({
          grantId: 'grant-1', subjectId: scope.subjectId, recipientId: scope.recipientId,
          purpose: scope.purpose, resourceType: scope.resourceType, action: scope.action,
          startsAt: '2026-01-01T00:00:00.000Z', expiresAt: '2027-01-01T00:00:00.000Z',
          consentVersion: 3
        }, {});
      }
    },
    writeAudit: async event => { calls.audit.push(event); }
  });
  const result = await f.gate.authorizeAndRun(f.input, async context => {
    calls.operation += 1;
    assert.equal(context.consentVersion, 3);
    return 'protected-result';
  });
  assert.equal(result, 'protected-result');
  assert.equal(calls.operation, 1);
  assert.equal(calls.audit[0].decision, 'ALLOW');
  assert.equal(calls.consent.action, 'read');
});

test('consent database failure never executes protected operation', async () => {
  const f = fixture({
    resolveLawfulBasis: async () => ({
      verified: true, code: 'CONSENT', purpose: 'PERSONAL_RECORD_ACCESS'
    }),
    consentRepository: {
      withActiveConsent: async () => { throw new Error('postgres unavailable'); }
    }
  });
  await assert.rejects(
    f.gate.authorizeAndRun(f.input, f.operation),
    error => error.status === 503
  );
  assert.equal(f.calls.operation, 0);
});
