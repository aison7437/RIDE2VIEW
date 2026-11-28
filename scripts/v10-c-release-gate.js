'use strict';

const { readFileSync, mkdirSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { probe } = require('./staging-smoke');

const SHA = /^[a-f0-9]{40}$/i;
const STATES = new Set(['PASS', 'FAIL', 'NOT_VERIFIED']);
const REQUIRED_SCENARIOS = [
  'payment_duplicate_replay',
  'reservation_expiry',
  'driver_reoffer',
  'cancellation_refund',
  'ambiguous_provider_recovery'
];

function state(value) {
  return STATES.has(value) ? value : 'NOT_VERIFIED';
}

function evaluateReleaseEvidence(input = {}) {
  const candidateSha = String(input.candidateSha || '').toLowerCase();
  const stagingSha = String(input.stagingSha || '').toLowerCase();
  const checks = {
    candidateSha: SHA.test(candidateSha) ? 'PASS' : 'FAIL',
    stagingSha: SHA.test(stagingSha) ? 'PASS' : 'FAIL',
    shaParity: SHA.test(candidateSha) && candidateSha === stagingSha ? 'PASS' : 'FAIL',
    acceptanceShaParity: SHA.test(String(input.acceptanceSha || '')) && candidateSha === String(input.acceptanceSha).toLowerCase() ? 'PASS' : 'FAIL',
    ci: input.ciConclusion === 'success' ? 'PASS' : 'FAIL',
    localAcceptance: state(input.localAcceptance),
    stagingProbe: state(input.stagingProbe),
    providerSandbox: state(input.providerSandbox?.status),
    backupRestore: state(input.backupRestore?.status)
  };

  const providerRefs = Array.isArray(input.providerSandbox?.eventRefs)
    ? input.providerSandbox.eventRefs.filter(x => typeof x === 'string' && x.trim())
    : [];
  if (checks.providerSandbox === 'PASS' && providerRefs.length === 0) checks.providerSandbox = 'FAIL';

  const backup = input.backupRestore || {};
  if (checks.backupRestore === 'PASS' &&
      (String(backup.integrityCheck).toLowerCase() !== 'ok' ||
       backup.foreignKeyViolations !== 0)) checks.backupRestore = 'FAIL';

  const scenarios = {};
  for (const name of REQUIRED_SCENARIOS) scenarios[name] = state(input.journeyScenarios?.[name]);
  const blockers = Array.isArray(input.openBlockers) ? input.openBlockers : [];
  const severeBlockers = blockers.filter(x =>
    x && ['critical', 'high'].includes(String(x.severity).toLowerCase()) &&
    !['accepted', 'resolved'].includes(String(x.disposition).toLowerCase())
  );

  const allPass = Object.values(checks).every(x => x === 'PASS') &&
    Object.values(scenarios).every(x => x === 'PASS') && severeBlockers.length === 0;

  return {
    schemaVersion: 1,
    candidateSha: SHA.test(candidateSha) ? candidateSha : null,
    stagingSha: SHA.test(stagingSha) ? stagingSha : null,
    acceptanceSha: SHA.test(String(input.acceptanceSha || '')) ? String(input.acceptanceSha).toLowerCase() : null,
    checks,
    journeyScenarios: scenarios,
    openBlockerCount: blockers.length,
    unresolvedCriticalOrHighBlockers: severeBlockers.length,
    decision: allPass ? 'GO' : 'NO_GO',
    generatedAt: input.generatedAt || new Date().toISOString()
  };
}

async function main(env = process.env) {
  const root = resolve(__dirname, '..');
  const outputDir = resolve(root, 'acceptance-evidence');
  mkdirSync(outputDir, { recursive: true });
  const inputPath = env.V10C_EVIDENCE_FILE || resolve(outputDir, 'v10-c-input.json');
  let input = {};
  try { input = JSON.parse(readFileSync(inputPath, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  input.candidateSha = input.candidateSha || env.V10C_CANDIDATE_SHA || env.GITHUB_SHA || '';
  const acceptancePath = resolve(outputDir, 'report.json');
  try {
    const acceptance = JSON.parse(readFileSync(acceptancePath, 'utf8'));
    input.localAcceptance = acceptance.localGate === 'PASS' &&
      acceptance.workingTreeModified === false ? 'PASS' : 'FAIL';
    input.acceptanceSha = acceptance.sha || null;
  } catch { input.localAcceptance = 'NOT_VERIFIED'; }

  input.stagingSha = input.stagingSha || env.V10C_STAGING_SHA || '';
  input.ciConclusion = input.ciConclusion || env.V10C_CI_CONCLUSION || 'NOT_VERIFIED';

  if (env.STAGING_URL) {
    try {
      await probe(env.STAGING_URL);
      input.stagingProbe = 'PASS';
    } catch (error) {
      input.stagingProbe = 'FAIL';
      input.stagingProbeError = String(error.message).slice(0, 240);
    }
  }

  const report = evaluateReleaseEvidence(input);
  writeFileSync(resolve(outputDir, 'v10-c-release-evidence.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ decision: report.decision, checks: report.checks, journeyScenarios: report.journeyScenarios }));
  if (env.V10C_ENFORCE_RELEASE_GATE === 'true' && report.decision !== 'GO') process.exitCode = 1;
  return report;
}

if (require.main === module) main().catch(error => {
  console.error('V10-C release gate failed:', error.message);
  process.exitCode = 1;
});

module.exports = { evaluateReleaseEvidence, REQUIRED_SCENARIOS };
