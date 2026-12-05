'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createApp}=require('../server/app');
const {seedDriver,profileData}=require('./helpers/mobility.cjs');
const {assertDriver}=require('../server/mobility/onboarding/eligibility');

function fixture(t,id='vehicle-category-driver'){
 const app=createApp({dbPath:':memory:',startOperationsRuntime:false,startSideEffectRuntime:false,startProviderCallbackRuntime:false,startPaymentInitiationRuntime:false});
 t.after(()=>app.close());
 app.db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(id,id+'@test.example','Synthetic Driver','unused-password-hash','driver',0);
 seedDriver(app.db,id);
 return {app,db:app.db,actor:{id,role:'driver'}};
}

test('driver profiles require explicit vehicle category and enforce category-specific capacity',t=>{
 const {app,db,actor}=fixture(t);
 const row=db.prepare('SELECT vehicle_category,payload FROM driver_profiles WHERE user_id=?').get(actor.id);
 assert.equal(row.vehicle_category,'car');
 assert.equal(JSON.parse(row.payload).vehicleCategory,'car');
 assert.doesNotThrow(()=>assertDriver(db,actor.id,'general',4));

 const current=app.onboarding.profile(actor);
 assert.throws(()=>app.onboarding.profile(actor,{...profileData,vehicleCategory:undefined,revision:current.revision}),{status:400});
 assert.throws(()=>app.onboarding.profile(actor,{...profileData,vehicleCategory:'motorcycle',capacity:2,revision:current.revision}),{status:400});
 assert.throws(()=>app.onboarding.profile(actor,{...profileData,vehicleCategory:'car',capacity:5,revision:current.revision}),{status:400});
});

test('motorcycle profile is limited to one passenger and category change invalidates approval',t=>{
 const {app,db,actor}=fixture(t,'motorcycle-category-driver');
 const current=app.onboarding.profile(actor);
 const updated=app.onboarding.profile(actor,{...profileData,vehicleCategory:'motorcycle',capacity:1,revision:current.revision});
 assert.equal(updated.vehicleCategory,'motorcycle');
 assert.equal(updated.online,0);
 assert.equal(db.prepare('SELECT vehicle_category FROM driver_profiles WHERE user_id=?').get(actor.id).vehicle_category,'motorcycle');
 assert.equal(db.prepare('SELECT status FROM mobility_checks WHERE subject_id=? AND kind=?').get(actor.id,'driver').status,'DRAFT');
 assert.equal(db.prepare('SELECT verified FROM users WHERE id=?').get(actor.id).verified,0);
 assert.throws(()=>assertDriver(db,actor.id,'general',1),{status:409});
});

test('legacy unclassified driver profile fails closed even if old approval and online flags remain',t=>{
 const {db,actor}=fixture(t,'legacy-unclassified-driver');
 const row=db.prepare('SELECT payload FROM driver_profiles WHERE user_id=?').get(actor.id);
 const legacy=JSON.parse(row.payload);
 delete legacy.vehicleCategory;
 db.prepare('UPDATE driver_profiles SET payload=?,vehicle_category=NULL,online=1 WHERE user_id=?').run(JSON.stringify(legacy),actor.id);
 assert.throws(()=>assertDriver(db,actor.id,'general',1),{status:409});
});
