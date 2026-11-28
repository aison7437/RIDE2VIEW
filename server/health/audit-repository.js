'use strict';

const { createHash, createHmac } = require('node:crypto');

const EVENT_TYPES = new Set([
  'HEALTH_ACCESS_DECISION',
  'HEALTH_RECORD_CREATED',
  'HEALTH_RECORD_UPDATED',
  'HEALTH_RECORD_EXPORTED',
  'HEALTH_CONSENT_GRANTED',
  'HEALTH_CONSENT_REVOKED',
  'HEALTH_PROVIDER_ACCESS',
  'HEALTH_AI_DERIVATION'
]);
const DECISIONS = new Set(['ALLOW', 'DENY', 'NOT_APPLICABLE']);
const REASON_CODE = /^[A-Z][A-Z0-9_]{1,79}$/;
const HEX_256 = /^[a-f0-9]{64}$/;

function requiredString(value, field, max = 256) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new TypeError(field + ' must be a non-empty string of at most ' + max + ' characters');
  }
  return value.trim();
}

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmac256(key, value) {
  return createHmac('sha256', key).update(value, 'utf8').digest('hex');
}

function normalizeAuditEvent(input, now = () => new Date()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('audit event is required');
  }
  const allowed = new Set([
    'eventType', 'actorId', 'subjectId', 'resourceType', 'resourceRefHash',
    'action', 'purpose', 'decision', 'reasonCode', 'policyVersion',
    'requestId', 'occurredAt'
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new TypeError('unsupported audit field: ' + key);
  }
  const eventType = requiredString(input.eventType, 'eventType', 80);
  if (!EVENT_TYPES.has(eventType)) throw new TypeError('unsupported audit event type');
  const decision = input.decision == null ? 'NOT_APPLICABLE' : requiredString(input.decision, 'decision', 32);
  if (!DECISIONS.has(decision)) throw new TypeError('unsupported audit decision');
  const resourceRefHash = input.resourceRefHash == null ? null : requiredString(input.resourceRefHash, 'resourceRefHash', 64);
  if (resourceRefHash && !HEX_256.test(resourceRefHash)) throw new TypeError('resourceRefHash must be SHA-256 hex');
  const reasonCode = input.reasonCode == null ? null : requiredString(input.reasonCode, 'reasonCode', 80);
  if (reasonCode && !REASON_CODE.test(reasonCode)) throw new TypeError('reasonCode must be a stable code');
  const occurredAt = input.occurredAt == null ? now().toISOString() : requiredString(input.occurredAt, 'occurredAt', 40);
  if (!Number.isFinite(Date.parse(occurredAt))) throw new TypeError('occurredAt must be an ISO timestamp');

  return Object.freeze({
    eventType,
    actorId: requiredString(input.actorId, 'actorId', 256),
    subjectId: requiredString(input.subjectId, 'subjectId', 256),
    resourceType: input.resourceType == null ? null : requiredString(input.resourceType, 'resourceType', 80),
    resourceRefHash,
    action: input.action == null ? null : requiredString(input.action, 'action', 80),
    purpose: input.purpose == null ? null : requiredString(input.purpose, 'purpose', 80),
    decision,
    reasonCode,
    policyVersion: input.policyVersion == null ? null : requiredString(input.policyVersion, 'policyVersion', 128),
    requestId: input.requestId == null ? null : requiredString(input.requestId, 'requestId', 128),
    occurredAt: new Date(occurredAt).toISOString()
  });
}

function createHealthAuditRepository(pool, options = {}) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new TypeError('A dedicated PostgreSQL-compatible pool is required');
  }
  const key = options.pseudonymizationKey;
  if (!(Buffer.isBuffer(key) || typeof key === 'string') || Buffer.byteLength(key) < 32) {
    throw new TypeError('pseudonymizationKey must contain at least 32 bytes');
  }
  const clock = options.now || (() => new Date());

  async function inTransaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const value = await work(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* retain original failure */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async function append(input) {
    // The persistence boundary owns event time; callers cannot backdate or future-date evidence.\n    const event = normalizeAuditEvent({ ...input, occurredAt: undefined }, clock);
    const actorRef = hmac256(key, 'actor:' + event.actorId);
    const subjectRef = hmac256(key, 'subject:' + event.subjectId);
    const resourceRef = event.resourceRefHash
      ? hmac256(key, 'resource:' + event.resourceRefHash)
      : null;
    const streamKey = hmac256(key, 'subject-stream:' + subjectRef);
    const safeEvent = {
      ...event,
      actorId: actorRef,
      subjectId: subjectRef,
      resourceRefHash: resourceRef
    };

    return inTransaction(async client => {
      await client.query(
        `INSERT INTO r2h.audit_streams(stream_key, version, last_event_hash)
         VALUES ($1, 0, NULL) ON CONFLICT (stream_key) DO NOTHING`,
        [streamKey]
      );
      const streamResult = await client.query(
        'SELECT version, last_event_hash FROM r2h.audit_streams WHERE stream_key=$1 FOR UPDATE',
        [streamKey]
      );
      if (streamResult.rowCount !== 1) throw new Error('HEALTH_AUDIT_STREAM_UNAVAILABLE');

      const version = Number(streamResult.rows[0].version) + 1;
      const previousHash = streamResult.rows[0].last_event_hash;
      const eventEnvelope = { ...safeEvent, streamVersion: version, previousHash };
      const eventHash = sha256((previousHash || '') + '\n' + canonicalJson(eventEnvelope));
      const inserted = await client.query(
        `INSERT INTO r2h.audit_events
         (stream_key, stream_version, event_type, actor_ref, subject_ref,
          resource_type, resource_ref, action, purpose, decision, reason_code,
          policy_version, request_id, occurred_at, previous_event_hash, event_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         RETURNING event_id`,
        [streamKey, version, event.eventType, actorRef, subjectRef,
         event.resourceType, resourceRef, event.action, event.purpose,
         event.decision, event.reasonCode, event.policyVersion, event.requestId,
         event.occurredAt, previousHash, eventHash]
      );
      await client.query(
        'UPDATE r2h.audit_streams SET version=$2, last_event_hash=$3, updated_at=now() WHERE stream_key=$1',
        [streamKey, version, eventHash]
      );
      await client.query(
        `INSERT INTO r2h.audit_outbox(event_id, event_type, payload, delivery_status, created_at)
         VALUES ($1,$2,$3::jsonb,'PENDING',now())`,
        [inserted.rows[0].event_id, event.eventType, JSON.stringify({
          eventId: inserted.rows[0].event_id,
          eventType: event.eventType,
          streamVersion: version,
          eventHash
        })]
      );
      return Object.freeze({
        eventId: inserted.rows[0].event_id,
        streamVersion: version,
        eventHash
      });
    });
  }

  async function claimOutbox({ limit = 50, workerId, leaseSeconds = 60 } = {}) {
    const worker = requiredString(workerId, 'workerId', 128);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new TypeError('limit must be 1..500');
    if (!Number.isInteger(leaseSeconds) || leaseSeconds < 10 || leaseSeconds > 900) {
      throw new TypeError('leaseSeconds must be 10..900');
    }
    return inTransaction(async client => {
      const result = await client.query(
        `WITH candidates AS (
           SELECT outbox_id FROM r2h.audit_outbox
           WHERE delivery_status='PENDING'
              OR (delivery_status='CLAIMED' AND lease_until < now())
           ORDER BY outbox_id
           FOR UPDATE SKIP LOCKED
           LIMIT $1
         )
         UPDATE r2h.audit_outbox o
         SET delivery_status='CLAIMED', claimed_by=$2,
             lease_until=now() + ($3 * interval '1 second'),
             attempts=attempts+1
         FROM candidates c
         WHERE o.outbox_id=c.outbox_id
         RETURNING o.outbox_id, o.event_id, o.event_type, o.payload, o.attempts`,
        [limit, worker, leaseSeconds]
      );
      return result.rows;
    });
  }

  async function acknowledgeOutbox({ outboxId, workerId }) {
    const id = Number(outboxId);
    if (!Number.isSafeInteger(id) || id < 1) throw new TypeError('outboxId must be a positive integer');
    const worker = requiredString(workerId, 'workerId', 128);
    return inTransaction(async client => {
      const result = await client.query(
        `UPDATE r2h.audit_outbox
         SET delivery_status='DELIVERED', delivered_at=now(), lease_until=NULL
         WHERE outbox_id=$1 AND claimed_by=$2 AND delivery_status='CLAIMED'
         RETURNING outbox_id`,
        [id, worker]
      );
      return result.rowCount === 1;
    });
  }

  return Object.freeze({ append, claimOutbox, acknowledgeOutbox });
}

module.exports = {
  EVENT_TYPES,
  canonicalJson,
  normalizeAuditEvent,
  createHealthAuditRepository
};
