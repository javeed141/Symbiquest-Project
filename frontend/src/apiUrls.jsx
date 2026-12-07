// Fill in the public URLs when deploying the APIs on separate hosts.
const RAG_BACKEND_URL = ''; // Example: https://rag.example.com
const ACCOUNT_BACKEND_URL = ''; // Example: https://accounts.example.com

const localHosts = ['localhost', '127.0.0.1', '[::1]'];
const useLocalProxy = localHosts.includes(window.location.hostname);

function apiBase(deployedUrl) {
  if (useLocalProxy) return '/api';
  return deployedUrl.trim().replace(/\/+$/, '') || '/api';
}

export const policyApiBase = apiBase(RAG_BACKEND_URL);
export const authApiBase = apiBase(ACCOUNT_BACKEND_URL);
