import { defineConfig } from '@playwright/test'

// The suite runs against the build that actually ships: the OpenNext worker served by
// `wrangler dev`, not `next start`. `next start` renders a 404 boundary server-side; the worker
// delivers it in the RSC stream, so testing the Node target hides exactly the difference worth
// catching. An empty CENTAUR_API_KEY var keeps the server in sample mode — no key, no network.
export default defineConfig({
  testDir: './browser',
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? 'line' : 'list',
  use: {
    baseURL: 'http://localhost:3042',
    channel: process.env.CI ? 'chromium' : undefined,
    viewport: { width: 1100, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'npm run cf:build && npx opennextjs-cloudflare preview -- --port 3042 --var CENTAUR_API_KEY:',
    url: 'http://localhost:3042',
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
  },
})
