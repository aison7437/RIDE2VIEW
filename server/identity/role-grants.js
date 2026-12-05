'use strict';

const {randomUUID}=require('node:crypto');
const {active:activeDriverReview}=require('../mobility/onboarding/eligibility');
const ROLES=new Set(['customer','agent','driver','admin']);
const REVIEWABLE=new Set(['agent','driver']);
function initializeRoleGrants(db){
  const at=now();
  const insertGrant=db.prepare(`INSERT OR IGNORE INTO user_role_grants(user_id,role,status,requested_at,reviewed_at,reason,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?)`);
  const insertEvent=db.prepare('INSERT INTO user_role_grant_events(id,user_id,role,event,actor_id,reason,created_at) VALUES(?,?,?,?,?,?,?)');
  for(const user of db.prepare('SELECT id,role,verified FROM users').all()){
    if(insertGrant.run(user.id,'customer','ACTIVE',at,at,'Baseline customer workspace',at,at).changes){
      insertEvent.run(randomUUID(),user.id,'customer','APPROVED',null,'Baseline customer workspace',at);
    }
    if(['agent','driver','admin'].includes(user.role)){
      const status=user.verified===1?'ACTIVE':'PENDING';
      if(insertGrant.run(user.id,user.role,status,at,status==='ACTIVE'?at:null,'Backfilled from legacy account role',at,at).changes){
        insertEvent.run(randomUUID(),user.id,user.role,status==='ACTIVE'?'APPROVED':'REQUESTED',null,'Backfilled from legacy account role',at);
      }
    }
  }
  db.exec(`CREATE TRIGGER IF NOT EXISTS user_role_grants_after_insert AFTER INSERT ON users BEGIN
    INSERT OR IGNORE INTO user_role_grants(user_id,role,status,requested_at,reviewed_at,reason,created_at,updated_at)
      VALUES(NEW.id,'customer','ACTIVE',datetime('now'),datetime('now'),'Baseline customer workspace',datetime('now'),datetime('now'));
    INSERT OR IGNORE INTO user_role_grants(user_id,role,status,requested_at,reviewed_at,reason,created_at,updated_at)
      SELECT NEW.id,NEW.role,CASE WHEN NEW.verified=1 THEN 'ACTIVE' ELSE 'PENDING' END,datetime('now'),
        CASE WHEN NEW.verified=1 THEN datetime('now') ELSE NULL END,'Initial legacy role grant',datetime('now'),datetime('now')
      WHERE NEW.role IN ('agent','driver','admin');
    INSERT INTO user_role_grant_events(id,user_id,role,event,actor_id,reason,created_at)
      VALUES(lower(hex(randomblob(16))),NEW.id,'customer','APPROVED',NULL,'Baseline customer workspace',datetime('now'));
    INSERT INTO user_role_grant_events(id,user_id,role,event,actor_id,reason,created_at)
      SELECT lower(hex(randomblob(16))),NEW.id,NEW.role,CASE WHEN NEW.verified=1 THEN 'APPROVED' ELSE 'REQUESTED' END,NULL,
        'Initial legacy role grant',datetime('now') WHERE NEW.role IN ('agent','driver','admin');
  END;
  CREATE TRIGGER IF NOT EXISTS user_admin_role_grant_after_update AFTER UPDATE OF role,verified ON users
    WHEN NEW.role='admin' AND NEW.verified=1 AND (OLD.role<>'admin' OR OLD.verified<>1) BEGIN
    INSERT OR IGNORE INTO user_role_grants(user_id,role,status,requested_at,reviewed_at,reason,created_at,updated_at)
      VALUES(NEW.id,'admin','ACTIVE',datetime('now'),datetime('now'),'Administrator provisioned through trusted account update',datetime('now'),datetime('now'));
    INSERT INTO user_role_grant_events(id,user_id,role,event,actor_id,reason,created_at)
      VALUES(lower(hex(randomblob(16))),NEW.id,'admin','APPROVED',NULL,'Administrator provisioned through trusted account update',datetime('now'));
  END;
  CREATE TRIGGER IF NOT EXISTS user_role_grant_events_immutable_update BEFORE UPDATE ON user_role_grant_events
    BEGIN SELECT RAISE(ABORT,'ROLE_GRANT_EVENT_IMMUTABLE'); END;
  CREATE TRIGGER IF NOT EXISTS user_role_grant_events_immutable_delete BEFORE DELETE ON user_role_grant_events
    BEGIN SELECT RAISE(ABORT,'ROLE_GRANT_EVENT_IMMUTABLE'); END;`);
}
const now=()=>new Date().toISOString();
function fail(status,message){throw Object.assign(new Error(message),{status});}
function createRoleGrants({db,audit=()=>{}}){
  function rows(userId){
    return db.prepare('SELECT role,status,requested_at,reviewed_at,reason,expires_at FROM user_role_grants WHERE user_id=? ORDER BY role').all(userId);
  }
  function active(userId,role,at=now()){
    if(!ROLES.has(role))return false;
    return Boolean(db.prepare("SELECT 1 FROM user_role_grants WHERE user_id=? AND role=? AND status='ACTIVE' AND (expires_at IS NULL OR expires_at>?)").get(userId,role,at));
  }
  function pendingOnboardingAllowed(role,path){
    if(path==='/api/auth/me')return true;
    if(role==='agent')return path==='/api/agent/profile'||path==='/api/supply/documents'||/^\/api\/supply\/documents\/[^/]+$/.test(path)||/^\/api\/supply\/checks\/(identity|agency)\/[^/]+\/submit$/.test(path);
    if(role==='driver')return path==='/api/driver/profile'||path==='/api/mobility/dashboard'||path==='/api/mobility/documents'||/^\/api\/mobility\/documents\/[^/]+$/.test(path)||path==='/api/mobility/checks/driver/submit';
    return false;
  }
  function resolve(user,requestedRole,path=''){
    if(!user)return null;
    const legacyRole=ROLES.has(user.role)?user.role:'customer';
    const fallback=active(user.id,legacyRole)?legacyRole:(pendingOnboardingAllowed(legacyRole,path)?legacyRole:'customer');
    const role=requestedRole||fallback;
    if(!ROLES.has(role))fail(403,'This workspace is not approved for this account');
    const grant=db.prepare('SELECT status FROM user_role_grants WHERE user_id=? AND role=?').get(user.id,role);
    if(grant?.status==='ACTIVE'&&active(user.id,role))return {...user,role,workspaceStatus:'ACTIVE',roles:rows(user.id).filter(x=>x.status==='ACTIVE').map(x=>x.role)};
    if(grant?.status==='PENDING'&&pendingOnboardingAllowed(role,path))return {...user,role,workspaceStatus:'PENDING',roles:rows(user.id).filter(x=>x.status==='ACTIVE').map(x=>x.role)};
    fail(403,'This workspace is not approved for this account');
  }
  function workspaces(user){
    if(!user)fail(401,'Sign in to continue');
    return {workspaces:rows(user.id),activeRoles:rows(user.id).filter(x=>x.status==='ACTIVE').map(x=>x.role)};
  }
  function request(user,role){
    if(!user)fail(401,'Sign in to continue');
    if(!REVIEWABLE.has(role))fail(400,'Only agent and driver workspace grants can be requested');
    const prior=db.prepare('SELECT status FROM user_role_grants WHERE user_id=? AND role=?').get(user.id,role);
    if(prior?.status==='ACTIVE')return {role,status:'ACTIVE',duplicate:true};
    if(prior?.status==='PENDING')return {role,status:'PENDING',duplicate:true};
    const at=now(),id=randomUUID();
    db.exec('BEGIN IMMEDIATE');
    try{
      db.prepare(`INSERT INTO user_role_grants(user_id,role,status,requested_at,reviewed_at,reviewed_by,reason,expires_at,created_at,updated_at)
        VALUES(?,?,'PENDING',?,NULL,NULL,NULL,NULL,?,?)
        ON CONFLICT(user_id,role) DO UPDATE SET status='PENDING',requested_at=excluded.requested_at,reviewed_at=NULL,reviewed_by=NULL,reason=NULL,expires_at=NULL,updated_at=excluded.updated_at`).run(user.id,role,at,at,at);
      db.prepare('INSERT INTO user_role_grant_events(id,user_id,role,event,actor_id,reason,created_at) VALUES(?,?,?,\'REQUESTED\',?,?,?)').run(id,user.id,role,user.id,'User requested workspace access',at);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    audit(user,'identity.role_requested',user.id,{role});
    return {role,status:'PENDING'};
  }
  function review(actor,userId,role,decision,reason,expiresAt=null){
    if(!actor)fail(401,'Sign in to continue');
    if(!active(actor.id,'admin'))fail(403,'Administrator authorization required');
    if(!REVIEWABLE.has(role))fail(400,'Only agent and driver grants are reviewable');
    if(actor.id===userId)fail(403,'Administrators cannot approve their own workspace grants');
    if(!['APPROVED','REJECTED','SUSPENDED','REVOKED'].includes(decision))fail(400,'Invalid role decision');
    if(typeof reason!=='string'||!reason.trim()||reason.length>1000)fail(400,'A review reason is required');
    if(decision==='APPROVED'&&expiresAt!==null&&(!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.now()))fail(400,'Grant expiry must be in the future');
    if(decision==='APPROVED'){
      const account=db.prepare('SELECT verified FROM users WHERE id=?').get(userId);
      if(!account?.verified)fail(409,'Account verification must be complete before workspace approval');
      if(role==='agent'){
        const checks=db.prepare("SELECT kind,status,expires_at,reviewer_id FROM supply_checks WHERE target_id=? AND kind IN ('identity','agency')").all(userId);
        const ready=['identity','agency'].every(kind=>checks.some(c=>c.kind===kind&&c.status==='APPROVED'&&c.expires_at&&c.expires_at>now()&&c.reviewer_id&&c.reviewer_id!==userId));
        if(!ready)fail(409,'Agent identity and agency reviews must both be current and approved');
      }
      if(role==='driver'){const review=db.prepare("SELECT reviewer_id FROM mobility_checks WHERE subject_id=? AND kind='driver' AND status='APPROVED'").get(userId);if(!activeDriverReview(db,userId,'driver')||!review?.reviewer_id||review.reviewer_id===userId)fail(409,'Driver profile and independent current document review must be approved first');}
    }
    const prior=db.prepare('SELECT * FROM user_role_grants WHERE user_id=? AND role=?').get(userId,role);
    if(!prior)fail(404,'Role request not found');
    if(decision==='APPROVED'&&prior.status!=='PENDING'&&prior.status!=='SUSPENDED')fail(409,'Only pending or suspended grants can be approved');
    const status=decision==='APPROVED'?'ACTIVE':decision==='REJECTED'||decision==='REVOKED'?'REVOKED':'SUSPENDED';
    const at=now(),event=decision;
    db.exec('BEGIN IMMEDIATE');
    try{
      db.prepare('UPDATE user_role_grants SET status=?,reviewed_at=?,reviewed_by=?,reason=?,expires_at=?,updated_at=? WHERE user_id=? AND role=?').run(status,at,actor.id,reason.trim(),status==='ACTIVE'?expiresAt:null,at,userId,role);
      db.prepare('INSERT INTO user_role_grant_events(id,user_id,role,event,actor_id,reason,created_at) VALUES(?,?,?,?,?,?,?)').run(randomUUID(),userId,role,event,actor.id,reason.trim(),at);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    audit(actor,'identity.role_'+decision.toLowerCase(),userId,{role,reason:reason.trim()});
    return {userId,role,status,reviewedAt:at};
  }
  function queue(actor){
    if(!actor)fail(401,'Sign in to continue');
    if(!active(actor.id,'admin'))fail(403,'Administrator authorization required');
    return db.prepare("SELECT g.user_id,g.role,g.status,g.requested_at,u.name,u.email FROM user_role_grants g JOIN users u ON u.id=g.user_id WHERE g.status IN ('PENDING','SUSPENDED') ORDER BY g.requested_at").all();
  }
  return {active,resolve,workspaces,request,review,queue};
}
module.exports={createRoleGrants,initializeRoleGrants,ROLES};
