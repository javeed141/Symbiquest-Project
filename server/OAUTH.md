# CIVIQ OAuth authorization entry point

`GET /oauth/authorize` starts a pending authorization transaction using OAuth2orize. Authenticated consent issues a temporary authorization code. `POST /oauth/token` exchanges that code for an opaque access token.

## Configure the client

Edit `config/oauth.js` (public values; no new environment variables):

- Keep `id: 'civiq-chatgpt'` as the predefined OAuth client ID when configuring the connection.
- This is a public client using token endpoint authentication method `none` with mandatory S256 PKCE. Client secrets, HTTP Basic authentication, and confidential clients are not supported by this version.
- The registered callback is `https://chatgpt.com/connector_platform_oauth_redirect`. Discovery advertises issuer identification and every callback includes `iss`. If ChatGPT displays a different callback for your connection, add that exact URL to `redirectUris`; never use broad patterns.
- The resource is `https://mcp-server-wk9d.onrender.com/mcp`. Keep it identical in this config and `mcp-server/config.js`.
- The citizen login page is already set to `https://civiqconnectbypj.vercel.app/connect-chatgpt`. For local frontend testing, change `frontendUrl` to `http://localhost:5173/connect-chatgpt`.

The public client ID is `civiq-chatgpt`, with authentication method `none` and no client secret. Configure it as a predefined client in ChatGPT. Dynamic client registration and client metadata document registration are not implemented or advertised.

## Request flow

The OAuth client sends these query parameters:

| Parameter | Required value |
| --- | --- |
| `response_type` | `code` |
| `client_id` | A configured client ID |
| `redirect_uri` | An exact registered callback |
| `scope` | `issues:read` |
| `state` | A nonempty opaque value created by the client |
| `code_challenge` | Base64url SHA-256 hash of the client's verifier (43 characters) |
| `code_challenge_method` | `S256` |
| `resource` | An exact registered MCP resource identifier |

After validation, the route stores the original context in MongoDB's `oauthrequests` collection with a 10-minute expiry. The request ID is random; only its SHA-256 hash is stored. The browser receives a 302 redirect to:

```text
https://civiqconnectbypj.vercel.app/connect-chatgpt?request_id=OPAQUE_HANDLE#binding=BROWSER_SECRET
```

The frontend immediately moves the browser binding secret from the fragment into tab-specific sessionStorage and replaces the URL to remove the fragment. Fragments are not sent to servers or in Referer headers. Only the binding hash is persisted in MongoDB. The login form stays on this route, so the request ID and browser binding survive login and reloads in the same tab. No JWT, authorization code, PKCE verifier, or callback URL is sent to the frontend in this initial redirect. Invalid requests return JSON errors without redirecting. Database failures return a generic 503.

## Authenticated consent

`GET /oauth/requests/:requestId` requires the CIVIQ login JWT in `Authorization: Bearer ...` and the browser secret in `X-OAuth-Binding`. It verifies the JWT, resolves an existing citizen account, checks the unexpired pending request, and returns the registered client name, scopes, citizen display fields, and a CSRF token. The CSRF token is bound to that browser, request, and account. It is stable across concurrent reloads; only its hash is saved.

`POST /oauth/requests/:requestId/decision` also requires `X-CSRF-Token` and JSON `{ "decision": "allow" }` or `{ "decision": "deny" }`. It checks the browser origin when present and consumes the unexpired transaction atomically. It never uses a callback, resource, or permission supplied in the decision body.

- Allow returns `{ "redirectUrl": "REGISTERED_CALLBACK?code=...&state=...&iss=..." }`. The frontend navigates there. The code expires in two minutes and only its hash is stored in the same MongoDB record, bound to the citizen, client, callback, scope, resource, and PKCE challenge.
- Deny returns a callback with `error=access_denied` and the original `state` plus `iss`. No code is created.
- Replays, missing binding/CSRF, expired requests, and approvals from another account are rejected. TTL cleanup is asynchronous, so queries explicitly check expiry.

The frontend enables Allow only after loading a verified consent request. No cookies or third-party cookie support are required. Direct visits without the request and browser binding cannot grant access.

## Token exchange

ChatGPT/the OAuth client sends a server-to-server POST to `https://civiq-1-um57.onrender.com/oauth/token` using `Content-Type: application/x-www-form-urlencoded`:

```text
grant_type=authorization_code
client_id=civiq-chatgpt
code=THE_CODE_FROM_THE_CALLBACK
redirect_uri=EXACT_REGISTERED_CALLBACK
resource=EXACT_MCP_RESOURCE_IDENTIFIER
code_verifier=THE_ORIGINAL_PKCE_VERIFIER
```

These are form fields, not JSON. The client retains the original verifier; CIVIQ never sends it to the login page. The endpoint hashes it with SHA-256, base64url encodes it, and matches the stored S256 challenge. Client, callback and resource must match the approved grant. The citizen must still exist.

Success returns:

```json
{
  "access_token": "civiq_at_RANDOM_SECRET",
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "issues:read"
}
```

The token is an opaque random credential, not a login JWT. Only its SHA-256 hash is stored. Token creation and code consumption occur in one atomic update to the grant record. `tokenExchangedAt` marks code consumption; `consumedAt` marks the earlier consent decision. The record's TTL is extended to the access-token expiry while the code's separate two-minute expiry remains unchanged. Proven code replay revokes the grant's token via `tokenRevokedAt`. Tokens expire in one hour; refresh tokens are not implemented.

Responses include `Cache-Control: no-store` and `Pragma: no-cache`. Invalid proof or binding returns `invalid_grant`; unsupported authentication returns `invalid_client`. Malformed, duplicate, or excessive form fields are rejected. Clients cannot change the scope during exchange.

## Discovery and MCP verification

- Issuer discovery: `GET https://civiq-1-um57.onrender.com/.well-known/oauth-authorization-server`.
- Protected resource metadata: `GET https://mcp-server-wk9d.onrender.com/.well-known/oauth-protected-resource/mcp` (also available without `/mcp` on the metadata path).
- Discovery advertises the implemented authorization-code grant, S256, `issues:read`, issuer identification, and public-client authentication method `none`. It does not advertise OIDC, refresh tokens, or registration endpoints.
- Missing or invalid credentials at MCP return HTTP 401 and a `WWW-Authenticate` metadata challenge; insufficient scope returns 403. The tool descriptor declares OAuth scopes, and expired credentials detected during tool execution also return an MCP authentication challenge.
- `POST /oauth/mcp/validate` validates an opaque token. `GET /oauth/mcp/issues` validates it again and returns only reports referenced by that citizen's account. Both require `Authorization: Bearer civiq_at_...` and `X-MCP-Resource: https://mcp-server-wk9d.onrender.com/mcp`.
- These gateway endpoints are the backend portion of the MCP protected resource: they intentionally accept MCP tokens and enforce their audience. Ordinary login JWTs are rejected. The old `/api/user/issues` route remains for normal CIVIQ website login.
- MCP has no database or signing key. It calls the gateway over HTTPS with redirects disabled. Validation checks the stored token hash, issuance, expiry, resource, scope, client registration, revocation, and existing citizen account on every MCP request.

## Deploy and connect

Deploy the Node backend, citizen frontend and MCP service together. Existing deployments do not acquire local changes automatically unless your deployment pipeline publishes them. Check both discovery URLs after deployment. In ChatGPT add `https://mcp-server-wk9d.onrender.com/mcp` with OAuth and predefined client ID `civiq-chatgpt`, token endpoint auth method `none`, and no secret. Compare the callback shown there with the exact allowlist in `config/oauth.js`.

Then connect CIVIQ, sign in on the citizen frontend, approve `issues:read`, and ask ChatGPT to use CIVIQ to show your issues. No JWT is pasted into chat. Tokens expire after one hour and reconnecting is required because refresh tokens are not implemented. A live ChatGPT test is still required after deployment; local tests use mock database repositories.

## Verification

`npm test` checks the authorization-through-token flow, malformed parameters, consent identity/browser/CSRF checks, code expiry, denial, S256 proof, scope escalation, token hashing/lifetime, concurrent code exchange, replay revocation and database failures. Tests use a mock transaction repository rather than live MongoDB. Production uses the existing Mongoose connection and the TTL/unique hash indexes in `models/oauthRequest.model.js`.
