'use strict';

const { createHash } = require('node:crypto');
const { evaluateHealthAccess, POLICY_VERSION } = require('./authorization-policy');

function requiredFunction(value, name) {
  if (typeof value !== 'function') throw new TypeError(name + ' must be provided');
  return value;
}

function opaqueId(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex');
}

function accessError(code, status = 403) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  return error;
}

/**
 * Framework-independent policy enforcement point.
 *
 * All resolvers must read authoritative server-side state. In particular,
 * resolveActor must derive healthRole from a trusted health identity registry,
 * never from request JSON, query parameters, headers or platform role alone.
 *
 * Endpoint code supplies fixed action/purpose/recipient values. It must not
 * forward arbitrary client-controlled authorization attributes.
 */
function createHealthAuthorizationGate(dependencies) {
  if (!dependencies || typeof dependencies !== 'object') {
    throw new TypeError('health authorization dependencies are required');
  }

  const resolveActor = requiredFunction(dependencies.resolveActor, 'resolveActor');
  const resolveResource = requiredFunction(dependencies.resolveResource, 'resolveResource');
  const resolveLawfulBasis = requiredFunction(dependencies.resolveLawfulBasis, 'resolveLawfulBasis');
  const writeAudit = requiredFunction(dependencies.writeAudit, 'writeAudit');
  const consentRepository = dependencies.consentRepository || null;
  const resolveCareRelationship = dependencies.resolveCareRelationship || (async () => null);
  const resolveProfessionalCredential = dependencies.resolveProfessionalCredential || (async () => null);
  const now = dependencies.now || (() => Date.now());

  async function auditDecision({ actor, subjectId, resource, action, purpose, decision, requestId }) {
    // Never include clinical content, request bodies, or raw resource identifiers.
    await writeAudit(Object.freeze({
      eventType: 'HEALTH_ACCESS_DECISION',
      actorId: actor && actor.id ? actor.id : 'UNRESOLVED',
      subjectId: subjectId || 'UNRESOLVED',
      resourceType: resource && resource.type ? resource.type : 'UNRESOLVED',
      resourceRefHash: resource && resource.id ? opaqueId(resource.id) : null,
      action,
      purpose,
      decision: decision.allowed ? 'ALLOW' : 'DENY',
      reasonCode: decision.code,
      policyVersion: decision.policyVersion || POLICY_VERSION,
      requestId: requestId || null,
      occurredAt: new Date(now()).toISOString()
    }));
  }

  async function authorizeAndRun(input, operation) {
    if (!input || typeof input !== 'object' || typeof operation !== 'function') {
      throw accessError('INVALID_AUTHORIZATION_REQUEST', 400);
    }

    const {
      principal,
      subjectId,
      resourceId,
      resourceType,
      action,
      purpose,
      recipientId,
      requestId
    } = input;

    let actor = null;
    let resource = null;
    let lawfulBasis = null;
    let careRelationship = null;
    let professionalCredential = null;

    try {
      if (!principal) throw accessError('IDENTITY_UNVERIFIED', 401);
      actor = await resolveActor(principal);
      if (!actor || typeof actor.id !== 'string' || actor.status !== 'ACTIVE') {
        throw accessError('IDENTITY_UNVERIFIED', 401);
      }

      // The resource is resolved by the server; client-supplied ownership,
      // classification and jurisdiction attributes are never trusted.
      resource = await resolveResource({ resourceId, subjectId });
      if (!resource || resource.id !== resourceId || resource.subjectId !== subjectId ||
          resource.type !== resourceType) {
        throw accessError('RESOURCE_NOT_FOUND_OR_OUT_OF_SCOPE', 404);
      }

      lawfulBasis = await resolveLawfulBasis({ actor, subjectId, resource, action, purpose });
      if (!lawfulBasis || lawfulBasis.verified !== true) {
        const decision = {
          allowed: false, code: 'LAWFUL_BASIS_MISSING',
          policyVersion: POLICY_VERSION
        };
        await auditDecision({ actor, subjectId, resource, action, purpose, decision, requestId });
        throw accessError(decision.code);
      }

      if (actor.healthRole === 'verified_clinician') {
        [careRelationship, professionalCredential] = await Promise.all([
          resolveCareRelationship({ actor, subjectId, resource, action, purpose }),
          resolveProfessionalCredential({ actor, resource })
        ]);
      }

      const evaluate = consent => {
        const decision = evaluateHealthAccess({
          policyAvailable: true,
          identityVerified: true,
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
        }, now());

        return decision;
      };

      const runAuthorized = async (consent, consentClient) => {
        const decision = evaluate(consent);
        await auditDecision({ actor, subjectId, resource, action, purpose, decision, requestId });
        if (!decision.allowed) throw accessError(decision.code);

        // The operation must be a bounded read/write using server-resolved IDs.
        // It must not stream protected content or launch an untracked job here.
        return operation(Object.freeze({
          actor,
          subjectId,
          resource,
          decision,
          consentVersion: consent ? consent.version : null
        }), consentClient);
      };

      if (lawfulBasis.code === 'CONSENT') {
        if (!consentRepository || typeof consentRepository.withActiveConsent !== 'function') {
          throw accessError('CONSENT_AUTHORITY_UNAVAILABLE', 503);
        }
        return await consentRepository.withActiveConsent({
          subjectId,
          recipientId,
          purpose,
          resourceType,
          action
        }, (activeConsent, client) => runAuthorized({
          status: 'ACTIVE',
          subjectId: activeConsent.subjectId,
          recipientId: activeConsent.recipientId,
          purpose: activeConsent.purpose,
          resourceTypes: [activeConsent.resourceType],
          actions: [activeConsent.action],
          startsAt: activeConsent.startsAt,
          expiresAt: activeConsent.expiresAt,
          version: activeConsent.consentVersion
        }, client));
      }

      return await runAuthorized(null, null);
    } catch (error) {
      if (error && error.code === 'CONSENT_REQUIRED') {
        const decision = { allowed: false, code: 'CONSENT_REQUIRED', policyVersion: POLICY_VERSION };
        // Avoid double-auditing errors already written by runAuthorized.
        if (!error.auditWritten) {
          try {
            await auditDecision({ actor, subjectId, resource, action, purpose, decision, requestId });
          } catch (_) {
            throw accessError('HEALTH_AUDIT_UNAVAILABLE', 503);
          }
        }
        throw accessError('CONSENT_REQUIRED');
      }
      if (error && error.code === 'HEALTH_AUDIT_UNAVAILABLE') throw error;
      if (error && error.status) throw error;
      // Resolver, policy dependency, and database failures must never fall back
      // to unprotected access. Keep internal error details out of API responses.
      throw accessError('HEALTH_AUTHORIZATION_UNAVAILABLE', 503);
    }
  }

  return Object.freeze({ authorizeAndRun });
}

module.exports = { createHealthAuthorizationGate };
