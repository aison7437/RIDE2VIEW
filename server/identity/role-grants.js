'use strict';

const {randomUUID}=require('node:crypto');
const ROLES=new Set(['customer','agent','driver','admin']);
const REVIEWABLE=new Set(['agent','driver']);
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
  function resolve(user,requestedRole){
    if(!user)return null;
    const fallback=active(user.id,user.role)?user.role:'customer';
    const role=requestedRole||fallback;
    if(!ROLES.has(role)||!active(user.id,role))fail(403,'This workspace is not approved for this account');
    return {...user,role,roles:rows(user.id).filter(x=>x.status==='ACTIVE').map(x=>x.role)};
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
    if(!['APPROVED','REJECTED','SUSPENDED','REVOKED'].includes(decision))fail(400,'Invalid role decision');
    if(typeof reason!=='string'||!reason.trim()||reason.length>1000)fail(400,'A review reason is required');
    if(decision==='APPROVED'&&expiresAt!==null&&(!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.now()))fail(400,'Grant expiry must be in the future');
    const prior=db.prepare('SELECT * FROM user_role_grants WHERE user_id=? AND role=?').get(userId,role);
    if(!prior)fail(404,'Role request not found');
    if(decision==='APPROVED'&&prior.status!=='PENDING'&&prior.status!=='SUSPENDED')fail(409,'Only pending or suspended grants can be approved');
    const status=decision==='APPROVED'?'ACTIVE':decision==='REJECTED'||decision==='REVOKED'?'REVOKED':'SUSPENDED';
    const at=now(),event=decision==='REJECTED'?'REVOKED':decision;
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
module.exports={createRoleGrants,ROLES};
