import { test, expect } from 'vitest';
import express from 'express';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import oauthRoutes from './oauthRoute.js';
import jwt from 'jsonwebtoken';

const callback = 'https://chatgpt.com/connector/oauth/test-connection';
const resource = 'https://example.com/mcp';
const query = () => new URLSearchParams({
  response_type: 'code', client_id: 'test-client', redirect_uri: callback,
  scope: 'issues:read', state: 'client-state', code_challenge: 'A'.repeat(43),
  code_challenge_method: 'S256', resource,
});

test('stores OAuth context and redirects only an opaque handle to the citizen frontend', async () => {
  const saved = [];
  const requests = { create: async (value) => saved.push(value) };
  const app = express();
  app.use('/oauth', oauthRoutes.createOAuthRouter({
    clients: [{ id: 'test-client', redirectUris: [callback], scopes: ['issues:read'], resources: [resource] }],
    requests,
  }));
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const endpoint = `http://127.0.0.1:${listener.address().port}/oauth/authorize`;
  try {
    const response = await fetch(`${endpoint}?${query()}`, { redirect: 'manual' });
    expect(response.status).toBe(302);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const destination = new URL(response.headers.get('location'));
    expect(destination.origin + destination.pathname).toBe('https://civiqconnectbypj.vercel.app/connect-chatgpt');
    expect([...destination.searchParams.keys()]).toEqual(['request_id']);
    const handle = destination.searchParams.get('request_id');
    expect(handle).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(saved[0]).toMatchObject({
      requestIdHash: createHash('sha256').update(handle).digest('hex'),
      clientId: 'test-client', redirectUri: callback, state: 'client-state',
      scope: ['issues:read'], codeChallengeMethod: 'S256', resource,
    });
    expect(saved[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(590000);

    for (const [key, value, code] of [
      ['client_id', 'unknown', 'unauthorized_client'],
      ['redirect_uri', 'https://evil.example/callback', 'invalid_request'],
      ['scope', 'issues:write', 'invalid_scope'],
      ['resource', 'https://evil.example/mcp', 'invalid_target'],
      ['code_challenge_method', 'plain', 'invalid_request'],
      ['code_challenge', '', 'invalid_request'],
      ['state', '', 'invalid_request'],
      ['response_type', 'token', 'unsupported_response_type'],
    ]) {
      const params = query();
      params.set(key, value);
      const rejected = await fetch(`${endpoint}?${params}`, { redirect: 'manual' });
      expect(rejected.status).toBe(400);
      expect(rejected.headers.get('location')).toBeNull();
      expect((await rejected.json()).error).toBe(code);
    }
    const duplicates = query();
    duplicates.append('redirect_uri', callback);
    expect((await fetch(`${endpoint}?${duplicates}`, { redirect: 'manual' })).status).toBe(400);
    expect(saved).toHaveLength(1);

    requests.create = async () => { throw new Error('private database failure'); };
    const failure = await fetch(`${endpoint}?${query()}`, { redirect: 'manual' });
    expect(failure.status).toBe(503);
    expect(await failure.text()).not.toContain('private database');
  } finally {
    await new Promise((resolve) => listener.close(resolve));
  }
});

test('the default client cannot redirect until deployment URLs are configured', async () => {
  const app = express();
  app.use('/oauth', oauthRoutes);
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  try {
    const params = query();
    params.set('client_id', 'civiq-chatgpt');
    const response = await fetch(`http://127.0.0.1:${listener.address().port}/oauth/authorize?${params}`, { redirect: 'manual' });
    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
  } finally {
    await new Promise((resolve) => listener.close(resolve));
  }
});

test('consent binds browser and citizen, consumes once, and returns a hashed expiring code', async () => {
  const rows = [];
  function matches(row, filter) {
    return Object.entries(filter).every(([key, value]) => value?.$gt
      ? row[key] > value.$gt : value === null ? row[key] == null : row[key] === value);
  }
  const requests = {
    create: async (row) => rows.push(row),
    findOne: async (filter) => rows.find((row) => matches(row, filter)),
    findOneAndUpdate: async (filter, update) => {
      const row = rows.find((item) => matches(item, filter));
      if (!row) return null;
      Object.assign(row, update.$set);
      return row;
    },
  };
  const secret = 'test-only-signing-secret';
  const token = jwt.sign({ email: 'citizen@example.com', role: 'user' }, secret);
  const app = express();
  app.use(express.json());
  app.use('/oauth', oauthRoutes.createOAuthRouter({
    clients: [{ id: 'test-client', name: 'ChatGPT', redirectUris: [callback], scopes: ['issues:read'], resources: [resource], tokenEndpointAuthMethod: 'none' }],
    requests, userSecret: secret,
    users: {
      findOne: async ({ email }) => ({ _id: email, email, name: 'Citizen' }),
      findById: async (id) => ({ _id: id }),
    },
  }));
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const base = `http://127.0.0.1:${listener.address().port}/oauth`;
  const verifier = 'E'.repeat(43);
  async function start() {
    const params = query();
    params.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
    const response = await fetch(`${base}/authorize?${params}`, { redirect: 'manual' });
    const destination = new URL(response.headers.get('location'));
    return {
      endpoint: `${base}/requests/${destination.searchParams.get('request_id')}`,
      headers: { Authorization: `Bearer ${token}`, 'X-OAuth-Binding': new URLSearchParams(destination.hash.slice(1)).get('binding') },
    };
  }
  try {
    const { endpoint, headers } = await start();
    expect((await fetch(endpoint)).status).toBe(401);
    expect((await fetch(endpoint, { headers: { ...headers, Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await fetch(endpoint, { headers: { ...headers, 'X-OAuth-Binding': 'B'.repeat(43) } })).status).toBe(400);
    const consent = await (await fetch(endpoint, { headers })).json();
    const reloadedConsent = await (await fetch(endpoint, { headers })).json();
    expect(reloadedConsent.csrfToken).toBe(consent.csrfToken);
    expect(consent.scope).toEqual(['issues:read']);
    expect(consent.user.email).toBe('citizen@example.com');
    expect(consent.redirectUri).toBeUndefined();
    expect((await fetch(endpoint, { headers: { ...headers,
      Authorization: `Bearer ${jwt.sign({ email: 'citizen@example.com', role: 'user' }, 'wrong-secret')}` } })).status).toBe(401);
    expect((await fetch(endpoint, { headers: { ...headers,
      Authorization: `Bearer ${jwt.sign({ email: 'citizen@example.com', role: 'superadmin' }, secret)}` } })).status).toBe(401);
    async function decide(extra = {}, csrf = consent.csrfToken, decision = 'allow') {
      return fetch(`${endpoint}/decision`, { method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, ...extra },
        body: JSON.stringify({ decision, redirect_uri: 'https://evil.example' }) });
    }
    expect((await decide({}, 'B'.repeat(43))).status).toBe(400);
    expect((await decide({ Authorization: `Bearer ${jwt.sign({ email: 'other@example.com', role: 'user' }, secret)}` })).status).toBe(400);
    const results = await Promise.all([decide(), decide()]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 400]);
    const approved = new URL((await results.find((response) => response.status === 200).json()).redirectUrl);
    expect(approved.origin + approved.pathname).toBe(callback);
    expect(approved.searchParams.get('state')).toBe('client-state');
    expect(approved.searchParams.get('iss')).toBe('https://civiq-1-um57.onrender.com');
    const code = approved.searchParams.get('code');
    expect(rows[0].authorizationCodeHash).toBe(createHash('sha256').update(code).digest('hex'));
    expect(rows[0].authorizationCodeExpiresAt.getTime() - Date.now()).toBeGreaterThan(110000);
    expect(JSON.stringify(rows)).not.toContain(code);
    expect((await fetch(endpoint, { headers })).status).toBe(400);

    const denied = await start();
    const denialConsent = await (await fetch(denied.endpoint, { headers: denied.headers })).json();
    const denial = await fetch(`${denied.endpoint}/decision`, { method: 'POST',
      headers: { ...denied.headers, 'Content-Type': 'application/json', 'X-CSRF-Token': denialConsent.csrfToken },
      body: JSON.stringify({ decision: 'deny' }) });
    const denialUrl = new URL((await denial.json()).redirectUrl);
    expect(denialUrl.searchParams.get('error')).toBe('access_denied');
    expect(denialUrl.searchParams.get('iss')).toBe('https://civiq-1-um57.onrender.com');
    expect(denialUrl.searchParams.get('code')).toBeNull();
    expect(rows[1].authorizationCodeHash).toBeUndefined();

    const expired = await start();
    rows[2].expiresAt = new Date(Date.now() - 1000);
    expect((await fetch(expired.endpoint, { headers: expired.headers })).status).toBe(400);

    // Exercise the complete initial request -> login -> consent -> exchange flow.
    const tokenResponse = await fetch(`${base}/token`, { method: 'POST', body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: 'test-client', redirect_uri: callback,
      resource, code, code_verifier: verifier,
    }) });
    expect(tokenResponse.status).toBe(200);
    expect((await tokenResponse.json()).access_token).toMatch(/^civiq_at_/);
  } finally {
    await new Promise((resolve) => listener.close(resolve));
  }
});
