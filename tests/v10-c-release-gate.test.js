'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateReleaseEvidence, REQUIRED_SCENARIOS } = require('../scripts/v10-c-release-gate');

const sha = 'a'.repeat(40);
function passingEvidence(overrides = {}) {
  return {
    candidateSha: sha,
    stagingSha: sha,
    acceptanceSha: sha,
    ciConclusion: 'success',
    localAcceptance: 'PASS',
    stagingProbe: 'PASS',
    providerSandbox: { status: 'PASS', eventRefs: ['sandbox-event-001'] },
    backupRestore: { status: 'PASS', integrityCheck: 'ok', foreignKeyViolations: 0 },
    journeyScenarios: Object.fromEntries(REQUIRED_SCENARIOS.map(name => [name, 'PASS'])),
    openBlockers: [],
    ...overrides
  };
}

test('V10-C returns GO only when every release evidence layer passes for the same SHA', () => {
  const report = evaluateReleaseEvidence(passingEvidence());
  assert.equal(report.decision, 'GO');
  assert.equal(report.checks.shaParity, 'PASS');
  assert.equal(report.checks.acceptanceShaParity, 'PASS');
});

test('missing or mismatched staging SHA fails closed', () => {
  assert.equal(evaluateReleaseEvidence(passingEvidence({ stagingSha: '' })).decision, 'NO_GO');
  const report = evaluateReleaseEvidence(passingEvidence({ stagingSha: 'b'.repeat(40) }));
  assert.equal(report.checks.shaParity, 'FAIL');
  assert.equal(report.decision, 'NO_GO');
});

test('acceptance evidence from a different commit cannot satisfy the candidate gate', () => {
  const report = evaluateReleaseEvidence(passingEvidence({ acceptanceSha: 'b'.repeat(40) }));
  assert.equal(report.checks.acceptanceShaParity, 'FAIL');
  assert.equal(report.decision, 'NO_GO');
});

test('synthetic or missing provider evidence cannot satisfy sandbox verification', () => {
  const report = evaluateReleaseEvidence(passingEvidence({ providerSandbox: { status: 'PASS', eventRefs: [] } }));
  assert.equal(report.checks.providerSandbox, 'FAIL');
  assert.equal(report.decision, 'NO_GO');
});

test('backup evidence requires SQLite integrity and zero foreign-key violations', () => {
  const report = evaluateReleaseEvidence(passingEvidence({
    backupRestore: { status: 'PASS', integrityCheck: 'ok', foreignKeyViolations: 1 }
  }));
  assert.equal(report.checks.backupRestore, 'FAIL');
  assert.equal(report.decision, 'NO_GO');
});

test('unresolved high and critical blockers prevent GO', () => {
  const report = evaluateReleaseEvidence(passingEvidence({
    openBlockers: [{ severity: 'high', disposition: 'open' }]
  }));
  assert.equal(report.unresolvedCriticalOrHighBlockers, 1);
  assert.equal(report.decision, 'NO_GO');
});

test('any required operational recovery scenario missing or failed prevents GO', () => {
  const scenarios = Object.fromEntries(REQUIRED_SCENARIOS.map(name => [name, 'PASS']));
  scenarios.payment_duplicate_replay = 'NOT_VERIFIED';
  const report = evaluateReleaseEvidence(passingEvidence({ journeyScenarios: scenarios }));
  assert.equal(report.decision, 'NO_GO');
});
