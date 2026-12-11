import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

const localPython = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
const python = existsSync(localPython) ? localPython : 'python';

process.env.E2E_ADMIN_PASSWORD ??= 'e2e-admin-local-only';
process.env.E2E_MEDIA_PASSWORD ??= 'e2e-media-local-only';
process.env.E2E_PROFILE_PASSWORD ??= 'e2e-profile-local-only';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  forbidOnly: !!process.env.CI,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:5199',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [
    {
      command: `"${python}" tests/e2e/server.py`,
      url: 'http://127.0.0.1:8199/api/',
    },
    {
      command: 'npm --prefix frontend run dev -- --host 127.0.0.1 --port 5199 --strictPort',
      url: 'http://127.0.0.1:5199/',
      env: { API_PROXY_TARGET: 'http://127.0.0.1:8199', VITE_API_URL: '/api' },
    },
  ],
});
