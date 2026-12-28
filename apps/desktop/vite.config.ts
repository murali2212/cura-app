import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const loopbackNames = ['127.0.0.1', 'localhost', '[::1]'];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const api = new URL(env.VITE_API_URL || 'http://127.0.0.1:8787');
  if (api.protocol !== 'http:' || !loopbackNames.includes(api.hostname) ||
      api.pathname !== '/' || api.search || api.hash || api.username || api.password) {
    throw new Error('VITE_API_URL must be a loopback HTTP origin.');
  }

  return {
    plugins: [
      react(),
      {
        name: 'reanderly-api-origin',
        transformIndexHtml: html => html.replace('__REANDERLY_API_ORIGIN__', api.origin)
      }
    ],
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify(api.origin) },
    base: './',
    server: { port: Number(process.env.CURA_DEV_PORT || 5173) }
  };
});
