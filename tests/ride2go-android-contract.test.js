'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const root=join(__dirname,'..');
const read=path=>readFileSync(join(root,path),'utf8');

test('Ride2Go Android scaffold stays on the existing Expo SDK 57 project identity',()=>{
 const pkg=JSON.parse(read('apps/ride2go-android/package.json'));
 const app=JSON.parse(read('apps/ride2go-android/app.json')).expo;
 assert.equal(pkg.dependencies.expo,'57.0.34');
 assert.equal(pkg.dependencies['react-native'],'0.86.3');
 assert.equal(pkg.dependencies.react,'19.2.3');
 assert.equal(app.name,'Ride2View');
 assert.equal(app.slug,'ride2view');
 assert.deepEqual(app.platforms,['android']);
 assert.equal(app.extra?.eas?.projectId,undefined,'Do not invent or replace the existing Expo project ID');
 assert.equal(app.android?.package,undefined,'Do not guess the existing Android application ID');
});

test('Android API client requires HTTPS and uses the server HttpOnly cookie session',()=>{
 const source=read('apps/ride2go-android/src/api.js');
 assert.match(source,/^const API_BASE = String\(process\.env\.EXPO_PUBLIC_API_BASE_URL/);
 assert.match(source,/return \/\^https:/);
 assert.match(source,/credentials:\s*'include'/);
 assert.doesNotMatch(source,/AsyncStorage|localStorage|Authorization\s*:/);
});

test('Android driver workspace delegates role and trip authority to the server',()=>{
 const source=read('apps/ride2go-android/App.jsx');
 for(const path of ['/api/auth/phone/challenges','/api/auth/email/challenges','/api/auth/challenges/verify','/api/auth/me','/api/mobility/dashboard','/api/driver/availability','/api/ride2go/trips']) assert.ok(source.includes(path),'Missing server route '+path);
 assert.match(source,/me\?\.role\s*!==\s*'driver'/);
 assert.match(source,/trip\.driverOffer\?\.grossFareKES/);
 assert.match(source,/trip\.driverOffer\?\.platformFeeKES/);
 assert.match(source,/trip\.driverOffer\?\.driverShareKES/);
 assert.match(source,/pickupCode\.trim\(\)/);
 assert.doesNotMatch(source,/EXPO_PUBLIC_API_BASE_URL\s*\|\|\s*['"]https?:/);
});
