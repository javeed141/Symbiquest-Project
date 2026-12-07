import { test, expect } from 'vitest';
import express from 'express';
import { once } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import oauthRoutes from './oauthRoute.js';
import metadataRoutes from './oauthMetadataRoute.js';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const callback = 'https://chatgpt.com/connector/oauth/test-connection';
const resource = 'https://example.com/mcp';
const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

async function fixture(run) {
  const code = randomBytes(32).toString('base64url');
  const row = {
    clientId: 'test-client', redirectUri: callback, resource, scope: ['issues:read'],
    consentUserId: 'citizen-id', consumedAt: new Date(),
    authorizationCodeHash: hash(code), codeChallengeMethod: 'S256',
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    authorizationCodeExpiresAt: new Date(Date.now() + 120000),
    expiresAt: new Date(Date.now() + 120000),
  };
  const matches = (filter) => Object.entries(filter).every(([key, value]) => {
    if (value?.$gt) return row[key] > value.$gt;
    if (value && '$ne' in Object(value)) return row[key] != value.$ne;
    return value === null ? row[key] == null : row[key] === value;
  });
  const repository = {
    findOne: async (filter) => matches(filter) ? { ...row } : null,
    findOneAndUpdate: async (filter, update) => {
      if (!matches(filter)) return null;
      Object.assign(row, update.$set);
      return { ...row };
    },
  };
  const users = { findById: async (id) => id === 'citizen-id' ? { _id: id, issues: ['issue-1'] } : null };
  const issues = { find: (filter, projection) => {
    expect(filter).toEqual({ _id: { $in: ['issue-1'] } });
    expect(projection.split(' ')).toContain('photo');
    return { lean: async () => [{ _id: 'issue-1', title: 'Pothole', status: 'pending', photo: 'https://res.cloudinary.com/civiq/image/upload/issue.jpg', reporter_email: 'private@example.com' }] };
  } };
  const app = express();
  app.use(express.json());
  app.use(metadataRoutes);
  app.use('/oauth', oauthRoutes.createOAuthRouter({
    clients: [{ id: 'test-client', name: 'ChatGPT', redirectUris: [callback], scopes: ['issues:read', 'issues:write'], resources: [resource], tokenEndpointAuthMethod: 'none' }],
    requests: repository, users, issues, resourceUrl: resource,
  }));
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const endpoint = `http://127.0.0.1:${listener.address().port}/oauth/token`;
  const params = () => new URLSearchParams({ grant_type: 'authorization_code', client_id: 'test-client',
    code, redirect_uri: callback, resource, code_verifier: verifier });
  const exchange = (body = params(), headers = {}) => fetch(endpoint, { method: 'POST', body, headers });
  const gateway = (path, token, audience = resource, method = path === 'validate' ? 'POST' : 'GET') => fetch(`${endpoint.replace('/token', '')}/mcp/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'X-MCP-Resource': audience },
  });
  const discovery = () => fetch(endpoint.replace('/oauth/token', '/.well-known/oauth-authorization-server'));
  try { await run({ row, params, exchange, repository, users, gateway, discovery }); }
  finally { await new Promise((resolve) => listener.close(resolve)); }
}

test('exchanges a valid S256-bound code for a scoped opaque token; replay revokes it', async () => fixture(async ({ row, exchange, gateway }) => {
  const response = await exchange();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('pragma')).toBe('no-cache');
  const data = await response.json();
  expect(data.token_type).toBe('Bearer');
  expect(data.expires_in).toBe(3600);
  expect(data.scope).toBe('issues:read');
  expect(data.access_token).toMatch(/^civiq_at_[A-Za-z0-9_-]{43}$/);
  expect(data.refresh_token).toBeUndefined();
  expect(row.accessTokenHash).toBe(hash(data.access_token));
  expect(JSON.stringify(row)).not.toContain(data.access_token);
  expect(row.tokenExchangedAt).toBeInstanceOf(Date);
  expect(row.accessTokenExpiresAt.getTime() - Date.now()).toBeGreaterThan(3590000);
  expect(row.expiresAt).toEqual(row.accessTokenExpiresAt);
  expect((await gateway('validate', data.access_token)).status).toBe(200);
  const replay = await exchange();
  expect(replay.status).toBe(400);
  expect((await replay.json()).error).toBe('invalid_grant');
  expect(row.tokenRevokedAt).toBeInstanceOf(Date);
  expect((await gateway('validate', data.access_token)).status).toBe(401);
}));

test('issuer discovery advertises the implemented public-client code flow', async () => fixture(async ({ discovery }) => {
  const metadata = await (await discovery()).json();
  expect(metadata.issuer).toBe('https://civiq-1-um57.onrender.com');
  expect(metadata.authorization_endpoint).toBe('https://civiq-1-um57.onrender.com/oauth/authorize');
  expect(metadata.token_endpoint).toBe('https://civiq-1-um57.onrender.com/oauth/token');
  expect(metadata.token_endpoint_auth_methods_supported).toEqual(['none']);
  expect(metadata.code_challenge_methods_supported).toEqual(['S256']);
  expect(metadata.scopes_supported).toEqual(['issues:read', 'issues:write']);
  expect(metadata.authorization_response_iss_parameter_supported).toBe(true);
  expect(metadata.registration_endpoint).toBeUndefined();
}));

test('gateway enforces token type, expiry, resource, scope, citizen, revocation and report ownership', async () => fixture(async ({ row, exchange, gateway, users }) => {
  const data = await (await exchange()).json();
  const token = data.access_token;
  expect((await gateway('validate', 'old-login-jwt')).status).toBe(401);
  expect((await gateway('validate', `civiq_at_${'X'.repeat(43)}`)).status).toBe(401);
  expect((await gateway('validate', token, 'https://evil.example/mcp')).status).toBe(401);
  const originalResource = row.resource;
  row.resource = 'https://evil.example/mcp';
  expect((await gateway('validate', token)).status).toBe(401);
  row.resource = originalResource;
  row.scope = [];
  expect((await gateway('validate', token)).status).toBe(403);
  row.scope = ['issues:read'];
  expect((await gateway('issues', token, resource, 'POST')).status).toBe(403);
  row.scope = ['issues:write'];
  const writeValidation = await (await gateway('validate', token)).json();
  expect(writeValidation.scope).toBe('issues:write');
  expect((await gateway('issues', token)).status).toBe(403);
  row.scope = ['issues:read', 'issues:write'];
  expect((await (await gateway('validate', token)).json()).scope).toBe('issues:read issues:write');
  row.scope = ['issues:read'];
  row.accessTokenExpiresAt = new Date(Date.now() - 1000);
  expect((await gateway('validate', token)).status).toBe(401);
  row.accessTokenExpiresAt = new Date(Date.now() + 100000);
  const reports = await (await gateway('issues?user_id=someone-else', token)).json();
  expect(reports.issues).toHaveLength(1);
  expect(reports.issues[0].id).toBe('issue-1');
  expect(reports.issues[0].reporter_email).toBeUndefined();
  expect(reports.issues[0].photo).toBe('https://res.cloudinary.com/civiq/image/upload/issue.jpg');
  users.findById = async () => null;
  expect((await gateway('validate', token)).status).toBe(401);
}));

test('rejects mismatched bindings, bad PKCE, scope escalation and duplicate parameters without issuing tokens', async () => fixture(async ({ row, params, exchange }) => {
  for (const [key, value, expected] of [
    ['code', 'B'.repeat(43), 'invalid_grant'],
    ['code_verifier', 'C'.repeat(43), 'invalid_grant'],
    ['redirect_uri', 'https://evil.example/callback', 'invalid_grant'],
    ['resource', 'https://evil.example/mcp', 'invalid_grant'],
    ['client_id', 'unknown', 'invalid_client'],
    ['code_verifier', '', 'invalid_request'],
    ['code_verifier', '!'.repeat(43), 'invalid_request'],
    ['code_verifier', 'C'.repeat(129), 'invalid_request'],
    ['grant_type', 'refresh_token', 'unsupported_grant_type'],
    ['scope', 'issues:write', 'invalid_scope'],
  ]) {
    const body = params(); body.set(key, value);
    const response = await exchange(body);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe(expected);
  }
  const duplicate = params(); duplicate.append('code', 'D'.repeat(43));
  expect((await (await exchange(duplicate)).json()).error).toBe('invalid_request');
  expect((await (await exchange(params(), { Authorization: 'Basic example' })).json()).error).toBe('invalid_client');
  expect(row.accessTokenHash).toBeUndefined();
  expect(row.tokenExchangedAt).toBeUndefined();
  // Failed guesses must not consume or revoke a legitimate client's code.
  expect((await exchange()).status).toBe(200);
}));

test('rejects expired and denied codes and deleted accounts', async () => fixture(async ({ row, exchange, users }) => {
  row.authorizationCodeExpiresAt = new Date(Date.now() - 1000);
  expect((await (await exchange()).json()).error).toBe('invalid_grant');
  row.authorizationCodeExpiresAt = new Date(Date.now() + 120000);
  users.findById = async () => null;
  expect((await (await exchange()).json()).error).toBe('invalid_grant');
  delete row.authorizationCodeHash;
  expect((await (await exchange()).json()).error).toBe('invalid_grant');
  expect(row.accessTokenHash).toBeUndefined();
}));

test('concurrent exchanges issue at most one token and revoke it on proven replay', async () => fixture(async ({ row, exchange }) => {
  const responses = await Promise.all([exchange(), exchange()]);
  expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
  expect(row.tokenRevokedAt).toBeInstanceOf(Date);
}));

test('rejects JSON token requests and hides database failures', async () => fixture(async ({ row, params, exchange, repository }) => {
  const json = await exchange(JSON.stringify(Object.fromEntries(params())), { 'Content-Type': 'application/json' });
  expect((await json.json()).error).toBe('invalid_request');
  repository.findOneAndUpdate = async () => { throw new Error('private database error'); };
  const failed = await exchange();
  expect(failed.status).toBe(503);
  expect(await failed.text()).not.toContain('private database error');
  expect(row.accessTokenHash).toBeUndefined();
}));
