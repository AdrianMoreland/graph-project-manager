import { defineConfig } from '@playwright/test';

const PORT = 4799;

export default defineConfig({
  testDir: 'tests',
  // The tests edit one shared roadmap file, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Set GPM_E2E_CHANNEL=chrome (or msedge) to use an installed browser instead of downloading one.
    ...(process.env['GPM_E2E_CHANNEL'] ? { channel: process.env['GPM_E2E_CHANNEL'] } : {}),
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node serve-fixture.mjs',
    url: `http://127.0.0.1:${PORT}/api/roadmap`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
