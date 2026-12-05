'use strict';

const {randomUUID}=require('node:crypto');

const ROLE_ORG_KIND=Object.freeze({AGENT:'AGENCY',DRIVER:'FLEET',PHARMACIST:'PHARMACY',PHARMACY_STAFF:'PHARMACY',OPERATIONS:'PLATFORM',ADMIN:'PLATFORM'});
const PROFESSIONAL_REQUIREMENTS=Object.freeze({AGENT:['IDENTITY','AGENCY_AUTHORITY'],DRIVER:['IDENTITY','DRIVER_LICENCE','VEHICLE'],PHARMACIST:['IDENTITY','PROFESSIONAL_REGISTRATION'],PHARMACY_STAFF:['IDENTITY','EMPLOYMENT_AUTHORITY'],OPERATIONS:['IDENTITY'],ADMIN:['IDENTITY']});
const ACTIVE_MEMBERSHIP_STATES=new Set(['APPROVED']);
const now=()=>new Date().toISOString();

function createIdentityMembershipAuthority({db,clock=now,isPlatformReviewer=(actor)=>actor?.role==='admin'}){
  if(!db)throw new TypeError('db is required');
  function fail(status,code){throw Object.assign(new Error(code),{status,code});}
  function tx(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}}
  function userExists(id){return Boolean(db.prepare('SELECT id FROM users WHERE id=?').get(id));}
  function organization(id){const row=db.prepare('SELECT * FROM identity_organizations WHERE id=?').get(id);if(!row)fail(404,'ORGANIZATION_NOT_FOUND');return row;}
  function event(membershipId,actorId,action,priorStatus,nextStatus,evidenceReference=null){
    db.prepare('INSERT INTO identity_membership_events(id,membership_id,actor_id,action,prior_status,next_status,evidence_reference,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(randomUUID(),membershipId,actorId,action,priorStatus,nextStatus,evidenceReference,clock());
  }
  function requiredOrganization(role){return ROLE_ORG_KIND[role]||null;}
  function apply({userId,role,organizationId=null}){
    role=String(role||'').toUpperCase();
    if(!userExists(userId))fail(404,'USER_NOT_FOUND');
    if(!PROFESSIONAL_REQUIREMENTS[role]&&!['CUSTOMER'].includes(role))fail(400,'UNSUPPORTED_MEMBERSHIP_ROLE');
    const expectedKind=requiredOrganization(role);
    if(expectedKind&&!organizationId)fail(400,'ORGANIZATION_REQUIRED');
    if(!expectedKind&&organizationId)fail(400,'ORGANIZATION_NOT_ALLOWED');
    if(organizationId){const org=organization(organizationId);if(org.kind!==expectedKind)fail(409,'ORGANIZATION_KIND_MISMATCH');if(org.status==='REVOKED'||org.status==='SUSPENDED')fail(409,'ORGANIZATION_NOT_ACCEPTING_MEMBERSHIPS');}
    return tx(()=>{
      const existing=db.prepare("SELECT * FROM identity_memberships WHERE user_id=? AND COALESCE(organization_id,'')=COALESCE(?,'') AND role=? AND status IN ('PENDING','APPROVED','SUSPENDED')").get(userId,organizationId,role);
      if(existing){if(existing.status==='APPROVED')return {...existing,duplicate:true};if(existing.status==='PENDING')return {...existing,duplicate:true};fail(409,'MEMBERSHIP_SUSPENDED');}
      const id=randomUUID(),at=clock();
      db.prepare("INSERT INTO identity_memberships(id,user_id,organization_id,role,status,created_at,updated_at) VALUES(?,?,?,?,'PENDING',?,?)").run(id,userId,organizationId,role,at,at);
      event(id,userId,'REQUESTED',null,'PENDING');
      return db.prepare('SELECT * FROM identity_memberships WHERE id=?').get(id);
    });
  }
  function submitVerification({membershipId,actor,kind,evidenceReference}){
    if(!actor?.id)fail(401,'AUTHENTICATION_REQUIRED');
    if(typeof kind!=='string'||!kind.trim()||kind.length>80)fail(400,'INVALID_VERIFICATION_KIND');
    if(typeof evidenceReference!=='string'||!evidenceReference.trim()||evidenceReference.length>512)fail(400,'EVIDENCE_REFERENCE_REQUIRED');
    return tx(()=>{
      const m=db.prepare('SELECT * FROM identity_memberships WHERE id=?').get(membershipId);
      if(!m)fail(404,'MEMBERSHIP_NOT_FOUND');
      if(m.user_id!==actor.id&&!isPlatformReviewer(actor))fail(403,'MEMBERSHIP_FORBIDDEN');
      if(!['PENDING','APPROVED'].includes(m.status))fail(409,'MEMBERSHIP_NOT_REVIEWABLE');
      const at=clock(),id=randomUUID();
      db.prepare("INSERT INTO identity_verification_records(id,membership_id,kind,status,evidence_reference,created_at,updated_at) VALUES(?,?,?,'PENDING',?,?,?)")
        .run(id,membershipId,kind.trim().toUpperCase(),evidenceReference.trim(),at,at);
      event(membershipId,actor.id,'EVIDENCE_REVIEWED',m.status,m.status,evidenceReference.trim());
      return db.prepare('SELECT * FROM identity_verification_records WHERE id=?').get(id);
    });
  }
  function reviewVerification({verificationId,actor,decision,expiresAt=null}){
    if(!isPlatformReviewer(actor))fail(403,'PLATFORM_REVIEWER_REQUIRED');
    decision=String(decision||'').toUpperCase();
    if(!['VERIFIED','REJECTED','REVOKED'].includes(decision))fail(400,'INVALID_VERIFICATION_DECISION');
    if(decision==='VERIFIED'&&(!expiresAt||!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.parse(clock())))fail(400,'FUTURE_EXPIRY_REQUIRED');
    return tx(()=>{
      const v=db.prepare('SELECT * FROM identity_verification_records WHERE id=?').get(verificationId);
      if(!v)fail(404,'VERIFICATION_NOT_FOUND');
      const m=db.prepare('SELECT * FROM identity_memberships WHERE id=?').get(v.membership_id);
      if(m.user_id===actor.id)fail(403,'SELF_REVIEW_FORBIDDEN');
      if(v.status!=='PENDING')fail(409,'VERIFICATION_ALREADY_REVIEWED');
      const at=clock();
      db.prepare('UPDATE identity_verification_records SET status=?,reviewed_by=?,reviewed_at=?,expires_at=?,updated_at=? WHERE id=? AND status=\'PENDING\'')
        .run(decision,actor.id,at,decision==='VERIFIED'?expiresAt:null,at,verificationId);
      event(m.id,actor.id,'EVIDENCE_REVIEWED',m.status,m.status,v.evidence_reference);
      return db.prepare('SELECT * FROM identity_verification_records WHERE id=?').get(verificationId);
    });
  }
  function reviewMembership({membershipId,actor,decision,expiresAt=null}){
    if(!isPlatformReviewer(actor))fail(403,'PLATFORM_REVIEWER_REQUIRED');
    decision=String(decision||'').toUpperCase();
    if(!['APPROVED','REJECTED','SUSPENDED','REVOKED'].includes(decision))fail(400,'INVALID_MEMBERSHIP_DECISION');
    if(decision==='APPROVED'&&(!expiresAt||!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.parse(clock())))fail(400,'FUTURE_EXPIRY_REQUIRED');
    return tx(()=>{
      const m=db.prepare('SELECT * FROM identity_memberships WHERE id=?').get(membershipId);
      if(!m)fail(404,'MEMBERSHIP_NOT_FOUND');
      if(m.user_id===actor.id)fail(403,'SELF_REVIEW_FORBIDDEN');
      const allowed=decision==='APPROVED'?['PENDING']:decision==='REJECTED'?['PENDING']:['APPROVED','PENDING'];
      if(!allowed.includes(m.status))fail(409,'INVALID_MEMBERSHIP_TRANSITION');
      if(decision==='APPROVED'){
        const kind=requiredOrganization(m.role);
        if(kind){const org=organization(m.organization_id);if(org.status!=='ACTIVE'||org.kind!==kind)fail(409,'ORGANIZATION_NOT_ACTIVE');}
        const required=PROFESSIONAL_REQUIREMENTS[m.role]||[];
        for(const verificationKind of required){
          const v=db.prepare("SELECT * FROM identity_verification_records WHERE membership_id=? AND kind=? AND status='VERIFIED' AND expires_at>? ORDER BY reviewed_at DESC LIMIT 1").get(m.id,verificationKind,clock());
          if(!v)fail(409,'REQUIRED_VERIFICATION_MISSING:'+verificationKind);
        }
      }
      const at=clock(),status=decision==='REJECTED'?'REVOKED':decision;
      db.prepare('UPDATE identity_memberships SET status=?,approved_by=?,approved_at=?,expires_at=?,updated_at=?,version=version+1 WHERE id=?')
        .run(status,decision==='APPROVED'?actor.id:m.approved_by,decision==='APPROVED'?at:m.approved_at,decision==='APPROVED'?expiresAt:null,at,membershipId);
      event(m.id,actor.id,decision,m.status,status);
      return db.prepare('SELECT * FROM identity_memberships WHERE id=?').get(membershipId);
    });
  }
  function workspaces(userId){
    if(!userExists(userId))fail(404,'USER_NOT_FOUND');
    const at=clock();
    const rows=db.prepare("SELECT m.id,m.role,m.organization_id,m.status,m.expires_at,o.legal_name AS organization_name,o.kind AS organization_kind FROM identity_memberships m LEFT JOIN identity_organizations o ON o.id=m.organization_id WHERE m.user_id=? AND m.status='APPROVED' AND (m.expires_at IS NULL OR m.expires_at>?) AND (m.organization_id IS NULL OR o.status='ACTIVE') ORDER BY m.role,o.legal_name").all(userId,at);
    const applications=db.prepare("SELECT id,role,organization_id,status,created_at,updated_at FROM identity_memberships WHERE user_id=? AND status IN ('PENDING','SUSPENDED') ORDER BY created_at DESC").all(userId);
    return {workspaces:rows,applications,multiRoleEnabled:true,authorizationSource:'IDENTITY_V2'};
  }
  function assertActive({userId,role,organizationId=null}){
    role=String(role||'').toUpperCase();
    const at=clock();
    const row=db.prepare("SELECT m.* FROM identity_memberships m LEFT JOIN identity_organizations o ON o.id=m.organization_id WHERE m.user_id=? AND m.role=? AND m.status='APPROVED' AND (m.expires_at IS NULL OR m.expires_at>?) AND (m.organization_id IS NULL OR o.status='ACTIVE') AND (? IS NULL OR m.organization_id=?) ORDER BY m.updated_at DESC LIMIT 1").get(userId,role,at,organizationId,organizationId);
    if(!row)fail(403,'ACTIVE_MEMBERSHIP_REQUIRED');
    return row;
  }
  return Object.freeze({apply,submitVerification,reviewVerification,reviewMembership,workspaces,assertActive});
}
module.exports={createIdentityMembershipAuthority,ROLE_ORG_KIND,PROFESSIONAL_REQUIREMENTS};
