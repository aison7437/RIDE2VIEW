'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');
const { createHealthAuditRepository } = require('../server/health/audit-repository');

const databaseUrl = process.env.R2H_TEST_DATABASE_URL;
const integration = { skip: !databaseUrl };

test('PostgreSQL migrations, serialized audit append, outbox and rollback', integration, async t => {
  const pool = new Pool({ connectionString: databaseUrl, max: 20 });
  t.after(async () => pool.end());

  // CI uses a disposable PostgreSQL service. Never point this test at production.
  await pool.query('DROP SCHEMA IF EXISTS r2h CASCADE');
  const migrationDir = path.join(__dirname, '..', 'server', 'health', 'migrations');
  for (const file of ['001_consent.sql', '002_audit.sql']) {
    const sql = await fs.readFile(path.join(migrationDir, file), 'utf8');
    await pool.query(sql);
  }

  const repository = createHealthAuditRepository(pool, {
    pseudonymizationKey: 'test-only-independent-key-32-bytes-minimum'
  });
  const event = (subjectId, requestId) => ({
    eventType: 'HEALTH_ACCESS_DECISION',
    actorId: 'synthetic-actor',
    subjectId,
    resourceType: 'Observation',
    resourceRefHash: 'a'.repeat(64),
    action: 'read',
    purpose: 'PERSONAL_RECORD_ACCESS',
    decision: 'ALLOW',
    reasonCode: 'ALLOW',
    policyVersion: 'test-policy-v1',
    requestId,
    occurredAt: '2000-01-01T00:00:00.000Z'
  });

  const concurrent = await Promise.all(
    Array.from({ length: 12 }, (_, i) => repository.append(event('synthetic-subject', 'parallel-' + i)))
  );
  assert.deepEqual(
    concurrent.map(x => x.streamVersion).sort((a, b) => a - b),
    Array.from({ length: 12 }, (_, i) => i + 1)
  );

  const chain = await pool.query(
    `SELECT stream_version, previous_event_hash, event_hash, occurred_at
     FROM r2h.audit_events ORDER BY stream_version`
  );
  assert.equal(chain.rowCount, 12);
  assert.equal(chain.rows[0].previous_event_hash, null);
  for (let i = 1; i < chain.rows.length; i++) {
    assert.equal(chain.rows[i].previous_event_hash, chain.rows[i - 1].event_hash);
  }
  assert.ok(Date.parse(chain.rows[0].occurred_at) > Date.parse('2000-01-01T00:00:00Z'));

  const claimed = await repository.claimOutbox({ workerId: 'worker-A', limit: 5, leaseSeconds: 30 });
  assert.equal(claimed.length, 5);
  assert.equal(await repository.acknowledgeOutbox({ outboxId: claimed[0].outbox_id, workerId: 'wrong-worker' }), false);
  assert.equal(await repository.acknowledgeOutbox({ outboxId: claimed[0].outbox_id, workerId: 'worker-A' }), true);

  await pool.query(`
    CREATE OR REPLACE FUNCTION r2h.reject_outbox_insert() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'synthetic outbox failure';
    END;
    $$;
    CREATE TRIGGER reject_outbox_insert
    BEFORE INSERT ON r2h.audit_outbox
    FOR EACH ROW EXECUTE FUNCTION r2h.reject_outbox_insert();
  `);
  await repository.append(event('rollback-subject', 'before-failure'));
  await assert.rejects(repository.append(event('rollback-subject', 'must-rollback')), /synthetic outbox failure/);
  await pool.query('DROP TRIGGER reject_outbox_insert ON r2h.audit_outbox');
  await pool.query('DROP FUNCTION r2h.reject_outbox_insert()');
  const afterRollback = await repository.append(event('rollback-subject', 'after-failure'));
  assert.equal(afterRollback.streamVersion, 2);

  const outboxCount = await pool.query(
    'SELECT count(*)::int AS n FROM r2h.audit_outbox WHERE event_id IN (SELECT event_id FROM r2h.audit_events)'
  );
  const eventCount = await pool.query('SELECT count(*)::int AS n FROM r2h.audit_events');
  assert.equal(outboxCount.rows[0].n, eventCount.rows[0].n);
});
