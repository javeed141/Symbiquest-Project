const normalizeBase = (value) => value?.trim().replace(/\/+$/, '') || '/api';

export const policyApiBase = normalizeBase(import.meta.env.VITE_POLICY_API_URL);
export const authApiBase = normalizeBase(import.meta.env.VITE_AUTH_API_URL);
