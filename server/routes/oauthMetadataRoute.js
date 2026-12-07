const express = require('express');
const config = require('../config/oauth');

function createMetadataRouter({ issuer = config.issuer, clients = config.clients } = {}) {
  const router = express.Router();
  router.get('/.well-known/oauth-authorization-server', (_req, res) => {
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      token_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: [...new Set(clients.flatMap((client) => client.scopes))],
      authorization_response_iss_parameter_supported: true,
    });
  });
  return router;
}

module.exports = createMetadataRouter();
module.exports.createMetadataRouter = createMetadataRouter;
