import { defineConfig, devices } from '@playwright/test';

const remoteURL = process.env.E2E_BASE_URL;
const port = Number(process.env.E2E_PORT ?? '8788');
if (!remoteURL && (!Number.isInteger(port) || port < 1024 || port > 65535)) {
  throw new Error('E2E_PORT must be a port number between 1024 and 65535.');
}

const previewHost = '127.0.0.1';
const baseURL = remoteURL || `http://${previewHost}:${port}`;
const smokeTests = [
  / a page with a malformed hash still loads$/,
  / the landing image is a modern format and loads first$/,
  / Escape closes search and returns focus to the search button$/,
  / the phone menu opens, moves focus and closes with Escape$/,
  / the theme button switches at once$/
];

const smokeProjects = [
  {
    name: 'firefox',
    grep: smokeTests,
    use: { ...devices['Desktop Firefox'], serviceWorkers: 'block' as const }
  },
  {
    name: 'webkit',
    grep: smokeTests,
    use: { ...devices['Desktop Safari'], serviceWorkers: 'block' as const }
  }
];

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? 'github' : 'line',
  timeout: 60_000,
  // Package-only assertions don't validate the opted-in remote runtime.
  grepInvert: remoteURL ? /(?:^| )@local-package(?: |$)/ : undefined,
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Block off-origin traffic without disabling the HTTP cache.
        // Chromium needs the implicit bypass removed before the exact override.
        launchOptions: remoteURL
          ? undefined
          : {
              proxy: {
                server: 'http://127.0.0.1:1',
                bypass: `<-loopback>,${previewHost}:${port}`
              }
            }
      }
    },
    ...(process.env.E2E_CROSS_BROWSER === '1' ? smokeProjects : [])
  ],
  webServer: remoteURL
    ? undefined
    : {
        command: `pnpm preview:built --host ${previewHost} --port ${port}`,
        port,
        reuseExistingServer: false
      }
});
