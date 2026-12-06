'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {openStore}=require('../server/store');
const {createRoleGrants}=require('../server/identity/role-grants');
const {createApp}=require('../server/app');
const {createHash,randomUUID}=require('node:crypto');


function addAgentEvidence(db,id,reviewerId='admin'){
 const expires=new Date(Date.now()+30*86400000).toISOString(),at=new Date().toISOString();
 for(const kind of ['identity','agency'])db.prepare("INSERT INTO supply_checks(kind,target_id,status,revision,evidence,reviewer_id,expires_at,updated_at) VALUES(?,?,'APPROVED',1,'[]',?,?,?) ON CONFLICT(kind,target_id) DO UPDATE SET status='APPROVED',revision=1,evidence='[]',reviewer_id=excluded.reviewer_id,expires_at=excluded.expires_at,updated_at=excluded.updated_at").run(kind,id,reviewerId,expires,at);
}
function addDriverEvidence(db,id){
 const expires=new Date(Date.now()+30*86400000).toISOString(),at=new Date().toISOString();
 db.prepare('INSERT INTO driver_profiles(user_id,payload,revision,online,updated_at) VALUES(?,?,1,0,?)').run(id,JSON.stringify({capacity:4,plate:'KAA123A'}),at);
 const ids=[];
 for(const kind of ['identity','selfie','licence','permit','registration','insurance','inspection']){
  const docId='doc-'+kind+'-'+id;ids.push(docId);
  db.prepare('INSERT INTO mobility_documents(id,owner_id,kind,name,mime,content,sha256,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(docId,id,kind,kind,'application/pdf',Buffer.from('%PDF-test'), 'test-hash',expires,at);
 }
 db.prepare('INSERT INTO mobility_checks(subject_id,kind,status,revision,profile_revision,evidence,reason,reviewer_id,expires_at,updated_at) VALUES(?,'+'\'driver\''+',\'APPROVED\',1,1,?,NULL,'admin',?,?)').run(id,JSON.stringify(ids),expires,at);
}

function user(db,id,role,verified=1){
 db.prepare('INSERT INTO users(id,email,name,password,role,verified) VALUES(?,?,?,?,?,?)')
   .run(id,id+'@example.test',id,'not-a-real-password-hash',role,verified);
}
test('schema v29 backfills legacy roles without granting unverified agent or driver access',()=>{
 const db=openStore(':memory:');
 try{
  user(db,'customer','customer',1);
  user(db,'agent','agent',0);
  const grants=createRoleGrants({db});
  assert.equal(grants.active('customer','customer'),true);
  assert.equal(grants.active('agent','agent'),false);
  assert.equal(db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get().v,29);
 }finally{db.close();}
});
test('one identity can hold independently approved agent and driver grants',()=>{
 const db=openStore(':memory:');
 try{
  user(db,'multi','customer',1);user(db,'admin','admin',1);
  addAgentEvidence(db,'multi');addDriverEvidence(db,'multi');
  const grants=createRoleGrants({db});
  const account={id:'multi',role:'customer'};
  assert.deepEqual(grants.request(account,'agent'),{role:'agent',status:'PENDING'});
  assert.deepEqual(grants.request(account,'driver'),{role:'driver',status:'PENDING'});
  assert.throws(()=>grants.resolve(account,'agent'),e=>e.status===403);
  grants.review({id:'admin',role:'admin'},'multi','agent','APPROVED','Agent identity and agency evidence approved');
  grants.review({id:'admin',role:'admin'},'multi','driver','APPROVED','Driver eligibility approved');
  assert.equal(grants.resolve(account,'agent').role,'agent');
  assert.equal(grants.resolve(account,'driver').role,'driver');
  assert.deepEqual(grants.workspaces(account).activeRoles,['agent','customer','driver']);
  grants.review({id:'admin',role:'admin'},'multi','driver','SUSPENDED','Driver documents expired');
  assert.throws(()=>grants.resolve(account,'driver'),e=>e.status===403);
  assert.equal(grants.resolve(account,'agent').role,'agent');
 }finally{db.close();}
});
test('a user cannot review grants by claiming an admin role in request data',()=>{
 const db=openStore(':memory:');
 try{
  user(db,'user','customer',1);user(db,'other','customer',1);
  const grants=createRoleGrants({db});
  grants.request({id:'user',role:'customer'},'agent');
  assert.throws(()=>grants.review({id:'user',role:'admin'},'user','agent','APPROVED','self approval'),e=>e.status===403);
  assert.throws(()=>grants.queue({id:'user',role:'admin'}),e=>e.status===403);
 }finally{db.close();}
});

test('HTTP workspace selection cannot elevate a pending role and admin approval is required',async t=>{
 const app=createApp({dbPath:':memory:',startOperationsRuntime:false,startSideEffectRuntime:false,startProviderCallbackRuntime:false,startPaymentInitiationRuntime:false});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>app.close());
 const origin='http://127.0.0.1:'+app.server.address().port;
 async function call(path,{method='GET',cookie='',workspace,body}={}){
  const headers={};if(cookie)headers.cookie=cookie;if(workspace)headers['x-r2v-workspace']=workspace;
  if(body!==undefined)headers['content-type']='application/json';
  const response=await fetch(origin+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')};
 }
 const registration=await call('/api/auth/register',{method:'POST',body:{email:'multi@example.test',name:'Multi Role',password:'a-strong-test-password',role:'customer'}});
 assert.equal(registration.status,201);
 const login=await call('/api/auth/login',{method:'POST',body:{email:'multi@example.test',password:'a-strong-test-password'}});
 assert.equal(login.status,200);
 const cookie=login.cookie.split(';')[0];
 const request=await call('/api/auth/roles/agent/request',{method:'POST',cookie,body:{}});
 assert.equal(request.status,202);
 assert.equal(request.body.status,'PENDING');
 const pending=await call('/api/auth/me',{cookie,workspace:'agent'});
 assert.equal(pending.status,200);
 assert.equal(pending.body.workspaceStatus,'PENDING');
 const profile=await call('/api/agent/profile',{method:'PUT',cookie,workspace:'agent',body:{legalName:'Test Agent',phone:'+254700000001',agencyName:'Test Agency',registrationNumber:'AG-001'}});
 assert.equal(profile.status,200);
 const denied=await call('/api/agent/dashboard',{cookie,workspace:'agent'});
 assert.equal(denied.status,403);
 const adminId=randomUUID(),token='test-admin-session-token';
 app.db.prepare('INSERT INTO users(id,email,name,password,role,verified) VALUES(?,?,?,?,?,1)').run(adminId,'admin@example.test','Test Admin','unused','admin');
 const at=new Date().toISOString();
 app.db.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),adminId,Date.now()+60000);
 const adminCookie='r2v_session='+token;
 addAgentEvidence(app.db,registration.body.id,adminId);
 app.db.prepare('UPDATE users SET verified=1 WHERE id=?').run(registration.body.id);
 const review=await call('/api/admin/users/'+registration.body.id+'/roles/agent',{method:'POST',cookie:adminCookie,workspace:'admin',body:{decision:'APPROVED',reason:'Test evidence accepted'}});
 assert.equal(review.status,200);
 assert.equal(review.body.status,'ACTIVE');
 const active=await call('/api/auth/me',{cookie,workspace:'agent'});
 assert.equal(active.status,200);
 assert.equal(active.body.role,'agent');
 const stillCustomer=await call('/api/auth/me',{cookie,workspace:'customer'});
 assert.equal(stillCustomer.status,200);
 assert.equal(stillCustomer.body.role,'customer');
 const noAdmin=await call('/api/admin/roles/requests',{cookie,workspace:'admin'});
 assert.equal(noAdmin.status,403);
});

test('role grant audit events are append-only and trusted admin promotion is recorded',()=>{
 const db=openStore(':memory:');
 try{
  user(db,'promoted','customer',1);
  db.prepare("UPDATE users SET role='admin' WHERE id='promoted'").run();
  const grants=createRoleGrants({db});
  assert.equal(grants.active('promoted','admin'),true);
  const event=db.prepare("SELECT id FROM user_role_grant_events WHERE user_id='promoted' AND role='admin' AND event='APPROVED' ORDER BY created_at DESC LIMIT 1").get();
  assert.ok(event?.id);
  assert.throws(()=>db.prepare("UPDATE user_role_grant_events SET reason='tampered' WHERE id=?").run(event.id),/ROLE_GRANT_EVENT_IMMUTABLE/);
  assert.throws(()=>db.prepare("DELETE FROM user_role_grant_events WHERE id=?").run(event.id),/ROLE_GRANT_EVENT_IMMUTABLE/);
 }finally{db.close();}
});

test('an administrator cannot approve their own agent or driver grant',()=>{
 const db=openStore(':memory:');
 try{
  user(db,'self-admin','admin',1);
  const grants=createRoleGrants({db});
  grants.request({id:'self-admin',role:'admin'},'agent');
  assert.throws(()=>grants.review({id:'self-admin',role:'admin'},'self-admin','agent','APPROVED','self approval'),e=>e.status===403);
 }finally{db.close();}
});
