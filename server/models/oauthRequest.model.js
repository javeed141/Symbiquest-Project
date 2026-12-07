const mongoose = require('mongoose');

const oauthRequestSchema = new mongoose.Schema({
  requestIdHash: { type: String, required: true, unique: true },
  clientId: { type: String, required: true },
  redirectUri: { type: String, required: true },
  scope: { type: [String], required: true },
  state: { type: String, required: true },
  codeChallenge: { type: String, required: true },
  codeChallengeMethod: { type: String, enum: ['S256'], required: true },
  resource: { type: String, required: true },
  expiresAt: { type: Date, required: true },
  browserBindingHash: { type: String, required: true },
  consentUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  csrfTokenHash: String,
  consumedAt: Date,
  authorizationCodeHash: String,
  authorizationCodeExpiresAt: Date,
  tokenExchangedAt: Date,
  accessTokenHash: String,
  accessTokenExpiresAt: Date,
  tokenRevokedAt: Date,
});

// MongoDB removes expired requests in the background. Any later consent/code
// handler must ALSO check expiresAt because TTL deletion is not immediate.
oauthRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
oauthRequestSchema.index({ authorizationCodeHash: 1 }, { unique: true, sparse: true });
oauthRequestSchema.index({ accessTokenHash: 1 }, { unique: true, sparse: true });

module.exports = mongoose.models.OAuthRequest || mongoose.model('OAuthRequest', oauthRequestSchema);
