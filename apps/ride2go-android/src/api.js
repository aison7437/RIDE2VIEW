'use strict';

const API_BASE = String(process.env.EXPO_PUBLIC_API_BASE_URL || '').replace(/\/+$/, '');

function apiConfigured() {
  return /^https:\/\//i.test(API_BASE);
}

async function api(path, { method = 'GET', body, signal } = {}) {
  if (!apiConfigured()) {
    throw new Error('Set EXPO_PUBLIC_API_BASE_URL to the verified HTTPS staging API origin.');
  }
  const response = await fetch(API_BASE + path, {
    method,
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal ? { signal } : {})
  });
  const type = response.headers.get('content-type') || '';
  const payload = type.includes('application/json') ? await response.json() : null;
  if (!response.ok) {
    throw new Error(payload?.error || 'Ride2Go request failed (' + response.status + ')');
  }
  return payload;
}

module.exports = { api, apiConfigured };
