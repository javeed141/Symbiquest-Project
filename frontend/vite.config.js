import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const proxy = {
  '^/api/(?:auth|conversations)(?:/|\\?|$)': {
    target: process.env.AUTH_API_TARGET || 'http://127.0.0.1:3001',
    rewrite: (path) => path.replace(/^\/api/, ''),
  },
  '/api': {
    target: process.env.POLICY_API_TARGET || 'http://127.0.0.1:8000',
    rewrite: (path) => path.replace(/^\/api(?=\/|$)/, ''),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
