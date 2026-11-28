'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { probe } = require('../scripts/staging-smoke');

const sha = 'a'.repeat(40);
function mockFetch(buildSha = sha) {
  const calls = [];
  const fetchFn = async url => {
    calls.push(url);
    if (url.endsWith('/api/health/build')) return { ok: true, status: 200, json: async () => ({ commitSha: buildSha }) };
    if (url.endsWith('/api/admin/audit')) return { ok: false, status: 401, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ status: 'ready' }) };
  };
  fetchFn.calls = calls;
  return fetchFn;
}

test('staging probe verifies HTTPS health, deployed SHA and anonymous admin denial', async () => {
  const fetchFn = mockFetch(sha);
  const result = await probe('https://staging.example/', fetchFn, sha);
  assert.equal(result.status, 'passed');
  assert.equal(result.commitSha, sha);
  assert.ok(fetchFn.calls.some(url => url.endsWith('/api/health/build')));
});

test('staging probe rejects a deployed SHA mismatch', async () => {
  const fetchFn = mockFetch('b'.repeat(40));
  await assert.rejects(() => probe('https://staging.example/', fetchFn, sha), /SHA mismatch/);
});

test('staging probe rejects missing or malformed expected SHA', async () => {
  await assert.rejects(() => probe('https://staging.example/', mockFetch(), 'bad-sha'), /full 40-character/);
});

test('staging probe rejects non-HTTPS origins', async () => {
  await assert.rejects(() => probe('http://staging.example/', mockFetch(), sha), /HTTPS origin/);
});

test('legacy read-only probe remains compatible when no expected SHA is supplied', async () => {
  const fetchFn = mockFetch();
  const result = await probe('https://staging.example/', fetchFn, '');
  assert.equal(result.status, 'passed');
  assert.ok(!fetchFn.calls.some(url => url.endsWith('/api/health/build')));
});
