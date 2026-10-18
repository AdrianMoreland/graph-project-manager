import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests run against model sources so they do not need a prior build of @gpm/model.
export default defineConfig({
  // Tests start real processes (node, git); give them room when the machine is busy.
  test: { testTimeout: 30_000 },
  resolve: {
    alias: {
      '@gpm/model': fileURLToPath(new URL('../model/src/index.ts', import.meta.url)),
    },
  },
});
