import { authApiBase } from './apiUrls.jsx';

export const chatPageSize = 30;

async function request(path, token, { method = 'GET', body, signal, timeout = 12_000 } = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  if (body) headers['Content-Type'] = 'application/json';
  const deadline = AbortSignal.timeout(timeout);
  let response;
  try {
    response = await fetch(`${authApiBase}/conversations${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(error.name === 'TimeoutError' ? 'The chat request took too long. Please try again.' : 'Could not reach your chats. Please try again.');
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const message = typeof data?.detail === 'string' ? data.detail : 'Unable to load your chats. Please try again.';
    throw Object.assign(new Error(message), { status: response.status });
  }
  return data;
}

export function listChats(token, offset = 0, signal) {
  return request(`?limit=${chatPageSize}&offset=${offset}`, token, { signal });
}

export function getChat(token, id, signal) {
  return request(`/${encodeURIComponent(id)}`, token, { signal });
}

export function createChat(token) {
  return request('', token, { method: 'POST', body: {} });
}

export function sendQuestion(token, id, question, requestId) {
  return request(`/${encodeURIComponent(id)}/turns`, token, {
    method: 'POST', body: { question, requestId }, timeout: 95_000,
  });
}

export function deleteChat(token, id) {
  return request(`/${encodeURIComponent(id)}`, token, { method: 'DELETE' });
}
