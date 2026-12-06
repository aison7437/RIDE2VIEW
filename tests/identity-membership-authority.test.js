'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {installIdentityMembershipSchema}=require('../server/identity/schema');
const {createIdentityMembershipAuthority}=require('../server/identity/membership-authority');

function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec("PRAGMA foreign_keys=ON;CREATE TABLE users(id TEXT PRIMARY KEY,role TEXT NOT NULL);");
  db.prepare("INSERT INTO users(id,role) VALUES('u1','customer'),('reviewer','admin'),('other-reviewer','admin')").run();
  installIdentityMembershipSchema(db);
  const at='2026-01-01T00:00:00.000Z';
  db.prepare("INSERT INTO identity_organizations(id,kind,legal_name,status,created_at,updated_at) VALUES('agency','AGENCY','Example Agency','ACTIVE',?,?),('fleet','FLEET','Example Fleet','ACTIVE',?,?)").run(at,at,at,at);
  let now='2026-01-02T00:00:00.000Z';
  const authority=createIdentityMembershipAuthority({db,clock:()=>now,isPlatformReviewer:actor=>actor?.role==='admin'&&['reviewer','other-reviewer'].includes(actor.id)});
  const future='2027-01-01T00:00:00.000Z';
  return {db,authority,future,setNow:value=>{now=value;}};
}
function verify(authority,membershipId,userId,reviewer,kind,future){
  const record=authority.submitVerification({membershipId,actor:{id:userId,role:'customer'},kind,evidenceReference:'vault://evidence/'+kind});
  return authority.reviewVerification({verificationId:record.id,actor:reviewer,decision:'VERIFIED',expiresAt:future});
}

test('Identity V2 supports separately reviewed agent and driver memberships for one user',()=>{
  const {db,authority,future}=fixture();
  const reviewer={id:'reviewer',role:'admin'};
  const agent=authority.apply({userId:'u1',role:'AGENT',organizationId:'agency'});
  const driver=authority.apply({userId:'u1',role:'DRIVER',organizationId:'fleet'});
  assert.equal(agent.status,'PENDING');
  assert.equal(driver.status,'PENDING');
  assert.throws(()=>authority.assertActive({userId:'u1',role:'DRIVER'}),e=>e.status===400&&e.code==='ORGANIZATION_SCOPE_REQUIRED');
  assert.throws(()=>authority.reviewMembership({membershipId:driver.id,actor:reviewer,decision:'APPROVED',expiresAt:future}),/REQUIRED_VERIFICATION_MISSING/);
  for(const kind of ['IDENTITY','DRIVER_LICENCE','VEHICLE'])verify(authority,driver.id,'u1',reviewer,kind,future);
  for(const kind of ['IDENTITY','AGENCY_AUTHORITY'])verify(authority,agent.id,'u1',reviewer,kind,future);
  authority.reviewMembership({membershipId:driver.id,actor:reviewer,decision:'APPROVED',expiresAt:future});
  authority.reviewMembership({membershipId:agent.id,actor:reviewer,decision:'APPROVED',expiresAt:future});
  const workspaces=authority.workspaces('u1').workspaces;
  assert.deepEqual(workspaces.map(x=>x.role).sort(),['AGENT','DRIVER']);
  assert.equal(authority.assertActive({userId:'u1',role:'DRIVER',organizationId:'fleet'}).id,driver.id);
  assert.equal(authority.assertActive({userId:'u1',role:'AGENT',organizationId:'agency'}).id,agent.id);
  assert.throws(()=>authority.assertActive({userId:'u1',role:'DRIVER',organizationId:'agency'}),e=>e.code==='ACTIVE_MEMBERSHIP_REQUIRED');
  assert.throws(()=>authority.reviewMembership({membershipId:agent.id,actor:{id:'u1',role:'admin'},decision:'REVOKED'}),e=>e.code==='SELF_REVIEW_FORBIDDEN');
  assert.throws(()=>db.prepare("UPDATE identity_membership_events SET action='REVOKED'").run(),/IDENTITY_AUDIT_IMMUTABLE/);
  db.close();
});

test('organization suspension immediately removes membership from authorization',()=>{
  const {db,authority,future}=fixture();
  const reviewer={id:'reviewer',role:'admin'};
  const membership=authority.apply({userId:'u1',role:'DRIVER',organizationId:'fleet'});
  for(const kind of ['IDENTITY','DRIVER_LICENCE','VEHICLE'])verify(authority,membership.id,'u1',reviewer,kind,future);
  authority.reviewMembership({membershipId:membership.id,actor:reviewer,decision:'APPROVED',expiresAt:future});
  authority.assertActive({userId:'u1',role:'DRIVER',organizationId:'fleet'});
  db.prepare("UPDATE identity_organizations SET status='SUSPENDED' WHERE id='fleet'").run();
  assert.throws(()=>authority.assertActive({userId:'u1',role:'DRIVER',organizationId:'fleet'}),e=>e.code==='ACTIVE_MEMBERSHIP_REQUIRED');
  assert.equal(authority.workspaces('u1').workspaces.length,0);
  db.close();
});

test('review separation, expiry and organization-kind constraints fail closed',()=>{
  const {db,authority,future,setNow}=fixture();
  assert.throws(()=>authority.apply({userId:'u1',role:'DRIVER',organizationId:'agency'}),e=>e.code==='ORGANIZATION_KIND_MISMATCH');
  assert.throws(()=>authority.apply({userId:'u1',role:'PHARMACIST',organizationId:'agency'}),e=>e.code==='UNSUPPORTED_OR_NOT_SELF_SERVICE_ROLE');
  assert.throws(()=>authority.apply({userId:'u1',role:'CUSTOMER'}),e=>e.code==='UNSUPPORTED_OR_NOT_SELF_SERVICE_ROLE');
  const membership=authority.apply({userId:'u1',role:'DRIVER',organizationId:'fleet'});
  const evidence=authority.submitVerification({membershipId:membership.id,actor:{id:'u1',role:'customer'},kind:'IDENTITY',evidenceReference:'vault://identity'});
  assert.throws(()=>authority.reviewVerification({verificationId:evidence.id,actor:{id:'u1',role:'admin'},decision:'VERIFIED',expiresAt:future}),e=>e.code==='SELF_REVIEW_FORBIDDEN');
  assert.throws(()=>authority.reviewMembership({membershipId:membership.id,actor:{id:'u1',role:'admin'},decision:'APPROVED',expiresAt:future}),e=>e.code==='SELF_REVIEW_FORBIDDEN');
  setNow('2027-01-02T00:00:00.000Z');
  assert.equal(authority.workspaces('u1').workspaces.length,0);
  db.close();
});


test('privileged roles cannot be self-applied and reviewer authorization fails closed by default',()=>{
  const {db}=fixture();
  const defaultAuthority=createIdentityMembershipAuthority({db});
  assert.throws(()=>defaultAuthority.apply({userId:'u1',role:'ADMIN'}),e=>e.code==='UNSUPPORTED_OR_NOT_SELF_SERVICE_ROLE');
  assert.throws(()=>defaultAuthority.apply({userId:'u1',role:'OPERATIONS'}),e=>e.code==='UNSUPPORTED_OR_NOT_SELF_SERVICE_ROLE');
  assert.throws(()=>defaultAuthority.reviewMembership({membershipId:'missing',actor:{id:'reviewer',role:'admin'},decision:'REVOKED'}),e=>e.code==='PLATFORM_REVIEWER_REQUIRED');
  db.close();
});

test('evidence review is blocked after membership suspension or revocation',()=>{
  const {db,authority,future}=fixture();
  const reviewer={id:'reviewer',role:'admin'};
  const suspended=authority.apply({userId:'u1',role:'DRIVER',organizationId:'fleet'});
  const pendingEvidence=authority.submitVerification({membershipId:suspended.id,actor:{id:'u1'},kind:'IDENTITY',evidenceReference:'vault://suspended'});
  authority.reviewMembership({membershipId:suspended.id,actor:reviewer,decision:'SUSPENDED'});
  assert.throws(()=>authority.reviewVerification({verificationId:pendingEvidence.id,actor:reviewer,decision:'VERIFIED',expiresAt:future}),e=>e.code==='MEMBERSHIP_NOT_REVIEWABLE');

  const revoked=authority.apply({userId:'u1',role:'AGENT',organizationId:'agency'});
  const revokedEvidence=authority.submitVerification({membershipId:revoked.id,actor:{id:'u1'},kind:'IDENTITY',evidenceReference:'vault://revoked'});
  authority.reviewMembership({membershipId:revoked.id,actor:reviewer,decision:'REVOKED'});
  assert.throws(()=>authority.reviewVerification({verificationId:revokedEvidence.id,actor:reviewer,decision:'VERIFIED',expiresAt:future}),e=>e.code==='MEMBERSHIP_NOT_REVIEWABLE');
  db.close();
});
