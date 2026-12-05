'use strict';

// Read-only Ride2Go staging smoke checks. No trips, offers, payments or mutations are created.
const assert = require('node:assert/strict');

async function request(origin, path, cookie) {
  const headers = { accept: 'application/json' };
  if (cookie) headers.cookie = cookie;
  return fetch(origin + path, {
    method: 'GET',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  });
}

async function main() {
  const raw = process.env.STAGING_URL;
  if (!raw) throw new Error('STAGING_URL is required; use the verified HTTPS staging API origin.');
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('STAGING_URL must be a clean HTTPS origin without credentials, path, query or fragment.');
  }

  const checks = [];
  for (const path of ['/api/health/live', '/api/health/ready']) {
    const response = await request(url.origin, path);
    assert.equal(response.status, 200, path + ' must return HTTP 200');
    const body = await response.json();
    assert.ok(body && typeof body === 'object', path + ' must return JSON');
    checks.push({ name: path, status: 'passed' });
  }

  for (const path of ['/api/driver/profile', '/api/ride2go/trips']) {
    const response = await request(url.origin, path);
    assert.equal(response.status, 401, 'Anonymous access to ' + path + ' must return HTTP 401');
    checks.push({ name: 'anonymous denial ' + path, status: 'passed' });
  }

  const driverCookie = process.env.DRIVER_SESSION_COOKIE;
  if (driverCookie) {
    const response = await request(url.origin, '/api/driver/profile', driverCookie);
    assert.equal(response.status, 200, 'Configured driver session must read its own driver profile');
    const body = await response.json();
    assert.ok(body && typeof body === 'object', 'Driver profile response must be JSON');
    checks.push({ name: 'authenticated driver profile read', status: 'passed' });
  } else {
    checks.push({ name: 'authenticated driver profile read', status: 'not-run (DRIVER_SESSION_COOKIE absent)' });
  }

  const customerCookie = process.env.CUSTOMER_SESSION_COOKIE;
  if (customerCookie) {
    const response = await request(url.origin, '/api/ride2go/trips', customerCookie);
    assert.equal(response.status, 200, 'Configured customer session must read its own Ride2Go trip list');
    const body = await response.json();
    assert.ok(Array.isArray(body.trips), 'Ride2Go trip response must contain a trips array');
    checks.push({ name: 'authenticated customer trip list', status: 'passed' });
  } else {
    checks.push({ name: 'authenticated customer trip list', status: 'not-run (CUSTOMER_SESSION_COOKIE absent)' });
  }

  process.stdout.write(JSON.stringify({
    status: 'passed',
    stagingOrigin: url.origin,
    mode: 'read-only',
    checks
  }, null, 2) + '\n');
}

if (require.main === module) main().catch(error => {
  process.stderr.write((error.stack || error.message) + '\n');
  process.exitCode = 1;
});

module.exports = { main };
