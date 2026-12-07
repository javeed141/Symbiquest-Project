import { authApiBase } from './apiUrls.jsx';

const sessionKey = 'suchitra-account';

class AuthError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function authRequest(path, { body, token, signal } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const timeout = AbortSignal.timeout(12_000);
  let response;
  try {
    response = await fetch(`${authApiBase}/auth/${path}`, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch {
    throw new AuthError('The account service is unavailable. Please try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = response.status < 500 && typeof data?.detail === 'string'
      ? data.detail
      : 'The account service is unavailable. Please try again.';
    throw new AuthError(detail, response.status);
  }
  return data;
}

export async function register(credentials) {
  const account = await authRequest('register', { body: credentials });
  if (!account?.id || !account?.email) throw new AuthError('Could not confirm account creation. Try signing in.');
}

export async function signIn(credentials) {
  const data = await authRequest('login', { body: credentials });
  if (!data?.accessToken || !Number.isFinite(data.expiresIn) || data.expiresIn <= 0) {
    throw new AuthError('The account service returned an incomplete response.');
  }
  try {
    sessionStorage.setItem(sessionKey, JSON.stringify({
      token: data.accessToken,
      expiresAt: Date.now() + data.expiresIn * 1_000,
    }));
  } catch {
    throw new AuthError('Enable session storage in this browser to sign in.');
  }
}

export function readSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem(sessionKey));
    if (typeof session?.token === 'string' && session.expiresAt > Date.now()) return session;
    clearSession();
  } catch {
    clearSession();
  }
  return null;
}

export function clearSession() {
  try {
    sessionStorage.removeItem(sessionKey);
  } catch {
    // The browser may block access to session storage.
  }
}

export async function getAccount(token, signal) {
  const account = await authRequest('me', { token, signal });
  if (!account?.id || !account?.email) throw new AuthError('Could not confirm your account.');
  return account;
}
