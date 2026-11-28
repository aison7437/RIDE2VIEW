'use strict';

const { createHash } = require('node:crypto');

const PURPOSES = new Set([
  'PERSONAL_RECORD_ACCESS',
  'CARE_DELIVERY',
  'AI_ASSISTANCE',
  'RECORD_SHARING',
  'LAB_INTEGRATION',
  'WELLNESS_SUPPORT'
]);
const ACTIONS = new Set(['read', 'create', 'request_correction', 'export', 'share', 'create_derived']);
const RESOURCE_TYPES = new Set([
  'Patient', 'Observation', 'Condition', 'AllergyIntolerance',
  'MedicationStatement', 'MedicationRequest', 'Encounter', 'DocumentReference'
]);

function requiredString(value, field, max = 256) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new TypeError(field + ' must be a non-empty string of at most ' + max + ' characters');
  }
  return value.trim();
}

function uniqueAllowed(values, allowed, field) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new TypeError(field + ' must be a non-empty array');
  }
  const result = [...new Set(values)];
  if (result.length !== values.length || result.some(value => typeof value !== 'string' || !allowed.has(value))) {
    throw new TypeError(field + ' contains duplicate or unsupported values');
  }
  return result;
}

function validDate(value, field, optional = false) {
  if (optional && value == null) return null;
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new TypeError(field + ' must be a valid Date');
  }
  return value.toISOString();
}

function normalizeGrantInput(input) {
  if (!input || typeof input !== 'object') throw new TypeError('grant input is required');
  const validFrom = validDate(input.validFrom, 'validFrom');
  const expiresAt = validDate(input.expiresAt, 'expiresAt', true);
  if (expiresAt && Date.parse(expiresAt) <= Date.parse(validFrom)) {
    throw new TypeError('expiresAt must be later than validFrom');
  }
  const purpose = requiredString(input.purpose, 'purpose');
  if (!PURPOSES.has(purpose)) throw new TypeError('purpose is not supported');
  return Object.freeze({
    subjectId: requiredString(input.subjectId, 'subjectId'),
    recipientId: requiredString(input.recipientId, 'recipientId'),
    purpose,
    resourceTypes: uniqueAllowed(input.resourceTypes, RESOURCE_TYPES, 'resourceTypes'),
    actions: uniqueAllowed(input.actions, ACTIONS, 'actions'),
    validFrom,
    expiresAt,
    grantedBy: requiredString(input.grantedBy, 'grantedBy'),
    noticeVersion: requiredString(input.noticeVersion, 'noticeVersion', 128),
    lawfulBasisCode: requiredString(input.lawfulBasisCode, 'lawfulBasisCode', 128),
    idempotencyKey: requiredString(input.idempotencyKey, 'idempotencyKey', 200)
  });
}

function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function makeEventHash(previousHash, event) {
  return sha256((previousHash || '') + '\n' + stableJson(event));
}

function createConsentRepository(pool) {
  if (!pool || typeof pool.connect !== 'function') {
    throw new TypeError('A dedicated PostgreSQL-compatible pool is required');
  }

  async function inTransaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* preserve original failure */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async function lockStream(client, subjectId, recipientId, purpose) {
    await client.query(
      `INSERT INTO r2h.consent_streams(subject_id, recipient_id, purpose)
       VALUES ($1, $2, $3) ON CONFLICT (subject_id, recipient_id, purpose) DO NOTHING`,
      [subjectId, recipientId, purpose]
    );
    const result = await client.query(
      `SELECT version, last_event_hash FROM r2h.consent_streams
       WHERE subject_id=$1 AND recipient_id=$2 AND purpose=$3 FOR UPDATE`,
      [subjectId, recipientId, purpose]
    );
    if (result.rowCount !== 1) throw new Error('CONSENT_STREAM_UNAVAILABLE');
    return result.rows[0];
  }

  async function appendEvent(client, stream, scope, eventType, actorId, details) {
    const version = Number(stream.version) + 1;
    const event = {
      scopeId: scope.id,
      subjectId: scope.subject_id,
      recipientId: scope.recipient_id,
      purpose: scope.purpose,
      version,
      eventType,
      actorId,
      occurredAt: new Date().toISOString(),
      details
    };
    const eventHash = makeEventHash(stream.last_event_hash, event);
    await client.query(
      `INSERT INTO r2h.consent_events
       (scope_id, subject_id, recipient_id, purpose, stream_version, event_type,
        actor_id, occurred_at, event_details, previous_event_hash, event_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)`,
      [scope.id, scope.subject_id, scope.recipient_id, scope.purpose, version,
       eventType, actorId, event.occurredAt, JSON.stringify(details),
       stream.last_event_hash, eventHash]
    );
    await client.query(
      `UPDATE r2h.consent_streams
       SET version=$4, last_event_hash=$5, updated_at=now()
       WHERE subject_id=$1 AND recipient_id=$2 AND purpose=$3`,
      [scope.subject_id, scope.recipient_id, scope.purpose, version, eventHash]
    );
    return { version, eventHash };
  }

  async function grant(input) {
    const grant = normalizeGrantInput(input);
    const requestHash = sha256(stableJson({
      subjectId: grant.subjectId, recipientId: grant.recipientId,
      purpose: grant.purpose, resourceTypes: grant.resourceTypes,
      actions: grant.actions, validFrom: grant.validFrom, expiresAt: grant.expiresAt,
      grantedBy: grant.grantedBy, noticeVersion: grant.noticeVersion,
      lawfulBasisCode: grant.lawfulBasisCode
    }));

    return inTransaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [grant.idempotencyKey]);
      const prior = await client.query(
        'SELECT request_hash, grant_id FROM r2h.consent_idempotency WHERE idempotency_key=$1 FOR UPDATE',
        [grant.idempotencyKey]
      );
      if (prior.rowCount) {
        if (prior.rows[0].request_hash !== requestHash) {
          const error = new Error('IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST');
          error.code = 'IDEMPOTENCY_CONFLICT';
          throw error;
        }
        return { grantId: prior.rows[0].grant_id, replayed: true };
      }

      const stream = await lockStream(client, grant.subjectId, grant.recipientId, grant.purpose);
      const scopeId = require('node:crypto').randomUUID();
      const scope = {
        id: scopeId, subject_id: grant.subjectId,
        recipient_id: grant.recipientId, purpose: grant.purpose
      };
      const eventResult = await appendEvent(client, stream, scope, 'GRANTED', grant.grantedBy, {
        resourceTypes: grant.resourceTypes,
        actions: grant.actions,
        noticeVersion: grant.noticeVersion,
        lawfulBasisCode: grant.lawfulBasisCode,
        validFrom: grant.validFrom,
        expiresAt: grant.expiresAt
      });
      await client.query(
        `INSERT INTO r2h.consent_grants
         (id, subject_id, recipient_id, purpose, resource_types, actions,
          valid_from, expires_at, granted_by, notice_version, lawful_basis_code,
          stream_version, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now())`,
        [scopeId, grant.subjectId, grant.recipientId, grant.purpose,
         grant.resourceTypes, grant.actions, grant.validFrom, grant.expiresAt,
         grant.grantedBy, grant.noticeVersion, grant.lawfulBasisCode, eventResult.version]
      );
      await client.query(
        `INSERT INTO r2h.consent_status(scope_id, status, status_version, updated_at)
         VALUES ($1,'ACTIVE',$2,now())`,
        [scopeId, eventResult.version]
      );
      await client.query(
        `INSERT INTO r2h.consent_idempotency(idempotency_key, request_hash, grant_id, created_at)
         VALUES ($1,$2,$3,now())`,
        [grant.idempotencyKey, requestHash, scopeId]
      );
      return { grantId: scopeId, version: eventResult.version, replayed: false };
    });
  }

  async function revoke({ grantId, actorId, reasonCode }) {
    const id = requiredString(grantId, 'grantId');
    const actor = requiredString(actorId, 'actorId');
    const why = requiredString(reasonCode, 'reasonCode', 64);
    if (!new Set(['USER_WITHDREW', 'SCOPE_CHANGED', 'CREDENTIAL_REVOKED', 'ADMINISTRATIVE']).has(why)) {
      throw new TypeError('reasonCode is not supported');
    }
    return inTransaction(async client => {
      const locked = await client.query(
        `SELECT g.id, g.subject_id, g.recipient_id, g.purpose, s.status
         FROM r2h.consent_grants g JOIN r2h.consent_status s ON s.scope_id=g.id
         WHERE g.id=$1 FOR UPDATE OF s`,
        [id]
      );
      if (!locked.rowCount) {
        const error = new Error('CONSENT_NOT_FOUND');
        error.code = 'CONSENT_NOT_FOUND';
        throw error;
      }
      const scope = locked.rows[0];
      if (scope.status === 'REVOKED') return { grantId: id, revoked: true, replayed: true };
      if (scope.status !== 'ACTIVE') {
        const error = new Error('CONSENT_NOT_ACTIVE');
        error.code = 'CONSENT_NOT_ACTIVE';
        throw error;
      }

      const stream = await lockStream(client, scope.subject_id, scope.recipient_id, scope.purpose);
      const eventResult = await appendEvent(client, stream, scope, 'REVOKED', actor, { reasonCode: why });
      await client.query(
        `UPDATE r2h.consent_status
         SET status='REVOKED', status_version=$2, revoked_at=now(),
             revoked_by=$3, revocation_reason=$4, updated_at=now()
         WHERE scope_id=$1 AND status='ACTIVE'`,
        [id, eventResult.version, actor, why]
      );
      return { grantId: id, version: eventResult.version, revoked: true, replayed: false };
    });
  }

  /**
   * Execute the protected read while holding a shared lock on the current
   * consent status row. Revocation obtains an exclusive row lock and therefore
   * serializes against this operation. Do not stream a response from inside
   * this callback; materialize the bounded result, commit, then return it.
   */
  async function withActiveConsent(scope, work) {
    if (!scope || typeof work !== 'function') throw new TypeError('scope and work callback are required');
    const subjectId = requiredString(scope.subjectId, 'subjectId');
    const recipientId = requiredString(scope.recipientId, 'recipientId');
    const purpose = requiredString(scope.purpose, 'purpose');
    const resourceType = requiredString(scope.resourceType, 'resourceType');
    const action = requiredString(scope.action, 'action');
    return inTransaction(async client => {
      const result = await client.query(
        `SELECT g.id, g.subject_id, g.recipient_id, g.purpose,
                g.resource_types, g.actions, g.valid_from, g.expires_at,
                g.stream_version, s.status, s.status_version
         FROM r2h.consent_grants g
         JOIN r2h.consent_status s ON s.scope_id=g.id
         WHERE g.subject_id=$1 AND g.recipient_id=$2 AND g.purpose=$3
           AND s.status='ACTIVE'
           AND g.resource_types @> ARRAY[$4]::text[]
           AND g.actions @> ARRAY[$5]::text[]
           AND g.valid_from <= now()
           AND (g.expires_at IS NULL OR g.expires_at > now())
         ORDER BY g.created_at DESC
         LIMIT 1 FOR SHARE OF s`,
        [subjectId, recipientId, purpose, resourceType, action]
      );
      if (result.rowCount !== 1) {
        const error = new Error('CONSENT_REQUIRED_OR_OUT_OF_SCOPE');
        error.code = 'CONSENT_REQUIRED';
        throw error;
      }
      return work(Object.freeze({
        grantId: result.rows[0].id,
        subjectId,
        recipientId,
        purpose,
        resourceType,
        action,
        startsAt: new Date(result.rows[0].valid_from).toISOString(),
        expiresAt: result.rows[0].expires_at == null ? null : new Date(result.rows[0].expires_at).toISOString(),
        consentVersion: Number(result.rows[0].status_version)
      }), client);
    });
  }

  return Object.freeze({ grant, revoke, withActiveConsent });
}

module.exports = {
  PURPOSES,
  ACTIONS,
  RESOURCE_TYPES,
  normalizeGrantInput,
  makeEventHash,
  createConsentRepository
};
