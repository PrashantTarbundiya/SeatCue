import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const repoRoot = path.resolve(__dirname, '../..');
const webUrl = new URL(process.env.E2E_BASE_URL ?? 'http://localhost:5173');
const webPort = Number(webUrl.port || 80);
const apiUrl = process.env.E2E_API_URL ?? process.env.VITE_API_URL ?? 'http://localhost:4000/api';

export default defineConfig({
  testDir: './specs',
  outputDir: '../../test-results',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 60_000,
  expect: {
    timeout: 10_000
  },
  reporter: [
    ['list'],
    ['html', { outputFolder: '../../playwright-report', open: 'never' }]
  ],
  use: {
    baseURL: webUrl.href,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure'
  },
  webServer: {
    command: `npm run dev -w apps/web -- --port ${webPort} --strictPort --host`,
    port: webPort,
    cwd: repoRoot,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...process.env,
      VITE_API_URL: apiUrl,
      VITE_API_PROXY_TARGET: new URL(process.env.E2E_API_URL ?? 'http://localhost:4000/api').origin
    }
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ]
});
