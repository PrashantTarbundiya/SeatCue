import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const apiProxyTarget =
  (process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:4000').trim() ||
  'http://localhost:4000';

function createApiProxy() {
  return {
    '/api': {
      target: apiProxyTarget,
      changeOrigin: true
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    proxy: createApiProxy()
  },
  preview: {
    host: true,
    port: 5173,
    proxy: createApiProxy()
  }
});
