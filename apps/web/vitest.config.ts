import { defineConfig, defaultExclude } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    exclude: [...defaultExclude, 'e2e/**', '**/e2e/**'],
    setupFiles: [fileURLToPath(new URL('./src/test/setup-dom.ts', import.meta.url))],
    globals: true,
    fileParallelism: false,
    testTimeout: 15000,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./src/test/server-only-mock.ts', import.meta.url)),
    },
  },
});
