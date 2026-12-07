const express = require('express');
const { randomBytes, createHash, createHmac } = require('node:crypto');
const oauth2orize = require('oauth2orize');
const OAuthRequest = require('../models/oauthRequest.model');
const config = require('../config/oauth');
const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const Issue = require('../models/issue.model');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const randomToken = () => randomBytes(32).toString('base64url');

function createOAuthRouter({ clients = config.clients, frontendUrl = config.frontendUrl, requests = OAuthRequest, users = User, userSecret = process.env.UserScrtCode, issues = Issue, resourceUrl = config.resourceUrl, issuer = config.issuer } = {}) {
  const router = express.Router();
  const fail = (message, code = 'invalid_request') => new oauth2orize.AuthorizationError(message, code);
  const tokenError = (message, code = 'invalid_grant') => new oauth2orize.TokenError(message, code);

  // A MongoDB transaction store preserves context across login and process
  // restarts. The browser only receives an unguessable handle, never the data.
  const oauth = oauth2orize.createServer({
    store: {
      store(req, transaction, done) {
        const requestId = randomBytes(32).toString('base64url');
        const browserBinding = randomToken();
        req.oauthBrowserBinding = browserBinding;
        requests.create({
          requestIdHash: createHash('sha256').update(requestId).digest('hex'),
          browserBindingHash: hash(browserBinding),
          clientId: transaction.client.id,
          redirectUri: transaction.redirectURI,
          scope: transaction.req.scope,
          state: transaction.req.state,
          codeChallenge: req.query.code_challenge,
          codeChallengeMethod: 'S256',
          resource: req.query.resource,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        }).then(() => done(null, requestId), done);
      },
    },
  });

  // The initial GET never issues codes. Authenticated decisions below do so.
  oauth.grant(oauth2orize.grant.code((_client, _redirect, _user, _approval, done) => {
    done(new Error('Authorization requires an authenticated consent decision.'));
  }));

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  router.get('/authorize', (req, _res, next) => {
    // Reject arrays/objects, duplicate parameters and excessive input before
    // allowing the OAuth library to parse the authorization request.
    for (const value of Object.values(req.query)) {
      if (typeof value !== 'string' || value.length > 2048) return next(fail('Invalid authorization parameters.'));
    }
    if (req.originalUrl.length > 8192) return next(fail('Authorization request is too large.'));
    if (req.query.response_type !== 'code') return next(fail('Only response_type=code is supported.', 'unsupported_response_type'));
    if (!req.query.state) return next(fail('state is required.'));
    if (req.query.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(req.query.code_challenge || '')) {
      return next(fail('A valid S256 PKCE code_challenge is required.'));
    }
    next();
  }, oauth.authorization((clientId, redirectUri, scope, done) => {
    const client = clients.find((candidate) => candidate.id === clientId);
    if (!client) return done(fail('Unknown client_id.', 'unauthorized_client'));
    if (!redirectUri || !client.redirectUris.includes(redirectUri)) return done(fail('redirect_uri is not registered for this client.'));
    try {
      const url = new URL(redirectUri);
      if (url.protocol !== 'https:' || url.hash || url.username || url.password) throw new Error();
    } catch {
      return done(fail('redirect_uri must be a registered HTTPS URL without a fragment or credentials.'));
    }
    if (!scope?.length || scope.some((item) => !client.scopes.includes(item))) return done(fail('Only registered CIVIQ scopes are supported.', 'invalid_scope'));
    done(null, client, redirectUri);
  }, (transaction, done) => {
    // Run resource validation before storing the transaction or redirecting.
    // resource is available through the grant parser extension below.
    if (!transaction.client.resources.includes(transaction.req.resource)) {
      return done(fail('resource is not registered for this client.', 'invalid_target'));
    }
    done(null, false);
  }), (req, res) => {
    const destination = new URL(frontendUrl);
    destination.searchParams.set('request_id', req.oauth2.transactionID);
    // Fragments are not sent to web servers or included in Referer headers.
    // The frontend moves this browser secret to sessionStorage immediately.
    destination.hash = new URLSearchParams({ binding: req.oauthBrowserBinding }).toString();
    res.redirect(302, destination.href);
  });

  // Extend the standard code request with the MCP resource identifier.
  oauth.grant('*', (req) => ({ resource: req.query.resource }));

  async function authenticateConsent(req, res, next) {
    const origin = req.headers.origin;
    if (origin && origin !== new URL(frontendUrl).origin) {
      return res.status(403).json({ error: 'access_denied', error_description: 'Invalid frontend origin.' });
    }
    try {
      const bearer = /^Bearer (\S+)$/i.exec(req.headers.authorization || '');
      if (!bearer) throw new Error();
      const identity = jwt.verify(bearer[1], userSecret, { algorithms: ['HS256'] });
      if (identity.role !== 'user' || typeof identity.email !== 'string') throw new Error();
      const user = await users.findOne({ email: identity.email });
      if (!user) throw new Error();
      req.consentUser = user;
    } catch {
      return res.status(401).json({ error: 'invalid_token', error_description: 'Please sign in to CIVIQ again.' });
    }
    next();
  }

  function requestFilter(req) {
    const binding = req.headers['x-oauth-binding'];
    if (!/^[A-Za-z0-9_-]{43}$/.test(req.params.requestId || '') || !/^[A-Za-z0-9_-]{43}$/.test(binding || '')) {
      throw fail('This connection request is invalid or expired. Start again from ChatGPT.');
    }
    return {
      requestIdHash: hash(req.params.requestId),
      browserBindingHash: hash(binding),
      expiresAt: { $gt: new Date() },
      consumedAt: null,
    };
  }

  function registeredClient(transaction) {
    return clients.find((client) => client.id === transaction.clientId
      && client.redirectUris.includes(transaction.redirectUri)
      && client.resources.includes(transaction.resource)
      && transaction.scope.every((scope) => client.scopes.includes(scope)));
  }

  router.get('/requests/:requestId', authenticateConsent, async (req, res, next) => {
    try {
      const filter = requestFilter(req);
      const pending = await requests.findOne(filter);
      const client = pending && registeredClient(pending);
      if (!client) throw fail('This connection request is invalid or expired. Start again from ChatGPT.');
      // Stable per browser/request/account so concurrent page loads cannot
      // invalidate each other's CSRF token (including React StrictMode).
      const csrfToken = createHmac('sha256', userSecret)
        .update(`${req.params.requestId}:${req.headers['x-oauth-binding']}:${req.consentUser._id}`)
        .digest('base64url');
      const transaction = await requests.findOneAndUpdate(filter, {
        $set: { csrfTokenHash: hash(csrfToken), consentUserId: req.consentUser._id },
      }, { new: true });
      if (!transaction) throw fail('This connection request has expired.');
      res.json({ clientName: client.name, scope: transaction.scope, csrfToken,
        user: { name: req.consentUser.name, email: req.consentUser.email } });
    } catch (error) { next(error); }
  });

  router.post('/requests/:requestId/decision', authenticateConsent, async (req, res, next) => {
    try {
      if (!['allow', 'deny'].includes(req.body?.decision)) throw fail('A decision of allow or deny is required.');
      const csrf = req.headers['x-csrf-token'];
      if (!/^[A-Za-z0-9_-]{43}$/.test(csrf || '')) throw fail('Invalid consent verification. Reload this page.');
      const filter = { ...requestFilter(req), consentUserId: req.consentUser._id, csrfTokenHash: hash(csrf) };
      const pending = await requests.findOne(filter);
      if (!pending || !registeredClient(pending)) throw fail('This connection request is invalid or expired. Start again from ChatGPT.');

      const code = req.body.decision === 'allow' ? randomToken() : null;
      const expiresAt = new Date(Date.now() + 2 * 60 * 1000);
      // One atomic update wins even when Allow is double-clicked or replayed.
      const transaction = await requests.findOneAndUpdate(filter, { $set: {
        consumedAt: new Date(), expiresAt,
        ...(code ? { authorizationCodeHash: hash(code), authorizationCodeExpiresAt: expiresAt } : {}),
      } }, { new: true });
      if (!transaction) throw fail('This connection request has already been used or expired.');
      const callback = new URL(transaction.redirectUri);
      callback.searchParams.set('state', transaction.state);
      callback.searchParams.set('iss', issuer);
      if (code) callback.searchParams.set('code', code);
      else callback.searchParams.set('error', 'access_denied');
      res.json({ redirectUrl: callback.href });
    } catch (error) { next(error); }
  });

  oauth.exchange(oauth2orize.exchange.code({ userProperty: 'oauthClient' }, async (client, code, redirectUri, body, done) => {
    try {
      const grantFilter = {
        authorizationCodeHash: hash(code), clientId: client.id, redirectUri,
        resource: body.resource, codeChallengeMethod: 'S256',
        codeChallenge: createHash('sha256').update(body.code_verifier, 'ascii').digest('base64url'),
      };
      const grant = await requests.findOne(grantFilter);
      if (!grant || !grant.consentUserId || !registeredClient(grant)) {
        throw tokenError('The authorization code or its binding is invalid.');
      }
      if (grant.tokenExchangedAt) {
        // A proven replay revokes the previously issued token for this grant.
        await requests.findOneAndUpdate({ ...grantFilter, tokenExchangedAt: { $ne: null } },
          { $set: { tokenRevokedAt: new Date() } });
        throw tokenError('This authorization code has already been used.');
      }
      if (!(grant.authorizationCodeExpiresAt > new Date()) || !(grant.expiresAt > new Date())) {
        throw tokenError('The authorization code has expired.');
      }
      const user = await users.findById(grant.consentUserId);
      if (!user) throw tokenError('The authorizing account no longer exists.');

      const accessToken = `civiq_at_${randomToken()}`;
      const expiresIn = 3600;
      const accessTokenExpiresAt = new Date(Date.now() + expiresIn * 1000);
      // The token hash and code consumption are stored together. Only one
      // concurrent exchange can win; a DB failure cannot leave a reusable code
      // paired with an issued token. Never store or log the raw access token.
      const exchanged = await requests.findOneAndUpdate({
        ...grantFilter, consentUserId: grant.consentUserId,
        authorizationCodeExpiresAt: { $gt: new Date() },
        expiresAt: { $gt: new Date() }, tokenExchangedAt: null,
      }, { $set: {
        tokenExchangedAt: new Date(), accessTokenHash: hash(accessToken),
        accessTokenExpiresAt, expiresAt: accessTokenExpiresAt,
      } }, { new: true });
      if (!exchanged) {
        await requests.findOneAndUpdate({ ...grantFilter, tokenExchangedAt: { $ne: null } },
          { $set: { tokenRevokedAt: new Date() } });
        throw tokenError('The authorization code has already been used or expired.');
      }
      done(null, accessToken, { expires_in: expiresIn, scope: exchanged.scope.join(' ') });
    } catch (error) { done(error); }
  }));

  router.post('/token', express.urlencoded({ extended: false, limit: '16kb' }), (req, res, next) => {
    if (!req.is('application/x-www-form-urlencoded')) {
      return next(tokenError('Use application/x-www-form-urlencoded for token requests.', 'invalid_request'));
    }
    for (const value of Object.values(req.body || {})) {
      if (typeof value !== 'string' || value.length > 2048) return next(tokenError('Invalid token request parameters.', 'invalid_request'));
    }
    if (req.body.grant_type !== 'authorization_code') return next(tokenError('Only authorization_code is supported.', 'unsupported_grant_type'));
    const client = clients.find((item) => item.id === req.body.client_id);
    if (!client || client.tokenEndpointAuthMethod !== 'none' || req.headers.authorization || req.body.client_secret) {
      return next(tokenError('This endpoint requires a registered public client and S256 PKCE.', 'invalid_client'));
    }
    if (!/^[A-Za-z0-9_-]{43}$/.test(req.body.code || '') || !req.body.redirect_uri || !req.body.resource
      || !/^[A-Za-z0-9._~-]{43,128}$/.test(req.body.code_verifier || '')) {
      return next(tokenError('code, redirect_uri, resource and a valid code_verifier are required.', 'invalid_request'));
    }
    if (req.body.scope !== undefined) return next(tokenError('Scope cannot be changed during code exchange.', 'invalid_scope'));
    req.oauthClient = client;
    next();
  }, oauth.token());

  // MCP delegates validation to the issuer over HTTPS. The bearer token is the
  // credential; no shared service secret or database access is needed by MCP.
  async function authenticateAccessToken(req, res, next) {
    try {
      const bearer = /^Bearer (civiq_at_[A-Za-z0-9_-]{43})$/i.exec(req.headers.authorization || '');
      if (!bearer || req.headers['x-mcp-resource'] !== resourceUrl) {
        res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
        return res.status(401).json({ error: 'invalid_token' });
      }
      const grant = await requests.findOne({
        accessTokenHash: hash(bearer[1]), resource: resourceUrl,
        accessTokenExpiresAt: { $gt: new Date() }, expiresAt: { $gt: new Date() },
        tokenExchangedAt: { $ne: null }, tokenRevokedAt: null,
      });
      if (!grant || !registeredClient(grant)) {
        res.setHeader('WWW-Authenticate', 'Bearer error="invalid_token"');
        return res.status(401).json({ error: 'invalid_token' });
      }
      if (!grant.scope.includes('issues:read') && !grant.scope.includes('issues:write')) {
        res.setHeader('WWW-Authenticate', 'Bearer error="insufficient_scope", scope="issues:read issues:write"');
        return res.status(403).json({ error: 'insufficient_scope' });
      }
      const user = await users.findById(grant.consentUserId);
      if (!user) return res.status(401).json({ error: 'invalid_token' });
      req.oauthCitizen = user;
      req.oauthScopes = grant.scope;
      next();
    } catch (error) { next(error); }
  }

  router.post('/mcp/validate', authenticateAccessToken, (req, res) => {
    res.json({ active: true, resource: resourceUrl, scope: req.oauthScopes.join(' ') });
  });

  // Check the permission for the requested operation after validating identity.
  function requireScope(scope) {
    return (req, res, next) => {
      if (req.oauthScopes.includes(scope)) return next();
      res.setHeader('WWW-Authenticate', `Bearer error="insufficient_scope", scope="${scope}"`);
      res.status(403).json({ error: 'insufficient_scope' });
    };
  }

  router.get('/mcp/issues', authenticateAccessToken, requireScope('issues:read'), async (req, res, next) => {
    try {
      const reports = await issues.find({ _id: { $in: req.oauthCitizen.issues || [] } },
        'title category description photo address status createdAt').lean();
      res.json({ ok: true, issues: reports.map((issue) => ({
        id: String(issue._id), title: issue.title ?? '', category: issue.category ?? '',
        description: issue.description ?? '', address: issue.address ?? '',
        photo: issue.photo ?? null,
        status: issue.status ?? '', createdAt: issue.createdAt ?? null,
      })) });
    } catch (error) { next(error); }
  });

  // MCP: Create a new civic issue on behalf of the signed-in citizen.
  // The MCP server already uploaded the photo to Cloudinary, so `photo` here
  // is just a Cloudinary URL string (or null) — no file handling needed here.
  // Accept issues:read or issues:write — old tokens (issued before issues:write existed)
  // still have issues:read and should not be blocked from reporting issues.
  router.post('/mcp/issues', authenticateAccessToken, requireScope('issues:read'), async (req, res, next) => {
    try {
      const { title, category, description, address, latitude, longitude, photo, is_anonymous } = req.body;

      // Basic validation
      if (!title || !category || !description || !address) {
        return res.status(400).json({ ok: false, error: 'title, category, description and address are required.' });
      }

      const issueData = {
        title,
        category,
        description,
        address,
        latitude:  latitude  ?? '',
        longitude: longitude ?? '',
        photo:     photo     ?? null,  // Cloudinary URL from MCP server
        is_anonymous: is_anonymous ?? false,
      };

      // Attach reporter info unless anonymous
      if (!issueData.is_anonymous) {
        issueData.reporter_name  = req.oauthCitizen.name;
        issueData.reporter_email = req.oauthCitizen.email;
      }

      const issue = await issues.create(issueData);

      // Link the issue to the citizen's account
      req.oauthCitizen.issues.push(issue._id);
      await req.oauthCitizen.save();

      res.json({ ok: true, id: String(issue._id), status: issue.status });
    } catch (error) { next(error); }
  });

  router.use((error, _req, res, _next) => {
    if (error instanceof oauth2orize.AuthorizationError || error instanceof oauth2orize.TokenError) {
      return res.status(400).json({ error: error.code, error_description: error.message });
    }
    if (error.type === 'entity.too.large' || error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'invalid_request', error_description: 'Invalid request body.' });
    }
    // Never redirect errors to an untrusted callback or leak DB details.
    res.status(503).json({ error: 'temporarily_unavailable', error_description: 'Could not start account linking. Please try again.' });
  });

  return router;
}

module.exports = createOAuthRouter();
module.exports.createOAuthRouter = createOAuthRouter;
