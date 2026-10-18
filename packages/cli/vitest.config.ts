import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests run against workspace sources so they do not need a prior build of the packages.
const src = (pkg: string) => fileURLToPath(new URL(`../${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  // Tests start real processes (node, git); give them room when the machine is busy.
  test: { testTimeout: 30_000 },
  resolve: {
    alias: {
      '@gpm/model': src('model'),
      '@gpm/roadmap': src('roadmap'),
      '@gpm/extractor-ts': src('extractor-ts'),
      '@gpm/analysis': src('analysis'),
      '@gpm/report': src('report'),
    },
  },
});
