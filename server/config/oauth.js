// Public configuration. Copy the exact redirect URI from the ChatGPT connection
// settings and the HTTPS URL of your deployed MCP server before enabling it.
module.exports = {
  issuer: 'https://civiq-1-um57.onrender.com',
  resourceUrl: 'https://mcp-server-wk9d.onrender.com/mcp',
  frontendUrl: 'https://civiqconnectbypj.vercel.app/connect-chatgpt',
  clients: [
    {
      id: 'civiq-chatgpt',
      name: 'ChatGPT',
      redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      resources: ['https://mcp-server-wk9d.onrender.com/mcp'],
      scopes: ['issues:read', 'issues:write'],
      tokenEndpointAuthMethod: 'none', // Predefined public client; S256 PKCE required.
    },
  ],
};
