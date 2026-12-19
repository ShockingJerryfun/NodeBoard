import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:18529',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    viewport: { width: 1440, height: 1000 },
  },
  webServer: {
    command: 'python -B -m tests.e2e.serve',
    url: 'http://127.0.0.1:18529/api/v1/session',
    reuseExistingServer: false,
    timeout: 15000,
  },
})
