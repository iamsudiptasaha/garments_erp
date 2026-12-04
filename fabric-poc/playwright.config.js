import { defineConfig, devices } from '@playwright/test';

const extended = process.env.E2E_EXTENDED === '1';
if (extended && process.env.E2E_BASE_URL)
  throw Error('Extended acceptance requires local fixtures');
const localPort = Number(process.env.E2E_LOCAL_PORT || 8771);
if (!Number.isInteger(localPort) || localPort < 1024 || localPort > 65535) {
  throw Error('E2E_LOCAL_PORT must be an unprivileged TCP port.');
}
const localDirectory = process.env.E2E_LOCAL_DIST || 'dist';
if (/['\r\n]/.test(localDirectory))
  throw Error('E2E_LOCAL_DIST contains an unsupported character.');
const localURL = `http://127.0.0.1:${localPort}`;

export default defineConfig({
  testDir: './e2e',
  // Full multi-context workflows need more total time in additional engines;
  // action/expect deadlines and separate performance thresholds are unchanged.
  timeout: extended ? 60000 : 30000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || localURL,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...(extended
      ? [
          { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
          { name: 'webkit', use: { ...devices['Desktop Safari'] } },
        ]
      : []),
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `python3 -m http.server ${localPort} --bind 127.0.0.1 --directory '${localDirectory}'`,
        url: localURL,
        reuseExistingServer: false,
      },
});
