'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {openStore}=require('../server/store');
const {createRoleGrants}=require('../server/identity/role-grants');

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
  db.prepare("INSERT INTO user_role_grants(user_id,role,status,requested_at,reviewed_at,reviewed_by,reason,created_at,updated_at) VALUES('admin','admin','ACTIVE',datetime('now'),datetime('now'),'admin','test admin',datetime('now'),datetime('now'))").run();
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
