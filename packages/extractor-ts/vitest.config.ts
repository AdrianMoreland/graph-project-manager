import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests run against workspace sources so they do not need a prior build of the packages.
const src = (pkg: string) => fileURLToPath(new URL(`../${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: { alias: { '@gpm/model': src('model') } },
  // Several tests build whole TypeScript programs; under a busy machine they pass the 5 s default.
  test: { testTimeout: 30_000 },
});
