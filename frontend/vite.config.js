import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['AUTH_API_TARGET', 'POLICY_API_TARGET']);
  const proxy = {
    '^/api/(?:auth|conversations)(?:/|\\?|$)': {
      target: env.AUTH_API_TARGET || 'http://127.0.0.1:3001',
      rewrite: (path) => path.replace(/^\/api/, ''),
    },
    '/api': {
      target: env.POLICY_API_TARGET || 'http://127.0.0.1:8000',
      rewrite: (path) => path.replace(/^\/api(?=\/|$)/, ''),
    },
  };

  return {
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
  };
});
