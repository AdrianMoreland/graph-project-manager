import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@gpm/model': fileURLToPath(new URL('../../packages/model/src/index.ts', import.meta.url)),
    },
  },
  // `gpm serve` provides the API; during development Vite proxies to it.
  server: {
    proxy: { '/api': { target: 'http://127.0.0.1:4747', changeOrigin: true } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
  },
});
