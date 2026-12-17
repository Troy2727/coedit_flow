import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvConfig } from '@next/env';
import { defineConfig, devices } from '@playwright/test';

// Same env loading as `next dev`, so tests use the app's Clerk and Liveblocks keys.
loadEnvConfig(process.cwd());

// Tests run against a production build on its own port, next to (not instead of)
// the dev server on 3001. Dev mode double-mounts components (React Strict Mode),
// which intermittently leaves a second collaborator's editor detached from the
// shared Yjs document; users never run into that, so we test what they get.
const PORT = 3002;

// Code sessions also need the Go sync server. Both get the same secret, new for every run.
const SYNC_PORT = 3003;
const SYNC_URL = `http://localhost:${SYNC_PORT}`;
const SYNC_SECRET = randomBytes(32).toString('hex');

export default defineConfig({
  testDir: './e2e',
  // Tests share two Clerk test users, so run serially.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  // Room for waitForEditor's two minutes when Liveblocks is slow to accept a new invite
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1600, height: 1000 },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 } } }],
  webServer: [
    {
      command: `npm run build && npm run start -- -p ${PORT}`,
      url: `http://localhost:${PORT}`,
      env: {
        NEXT_DIST_DIR: '.next-e2e',
        // Tests invite people constantly; don't spend the Liveblocks free tier's
        // monthly notifications on them (see updateDocumentAccess)
        SKIP_ACCESS_NOTIFICATIONS: 'true',
        NEXT_PUBLIC_SYNC_URL: SYNC_URL,
        SYNC_SECRET,
        // The AI assistant answers with made-up text and never calls Claude (see lib/ai.ts),
        // so tests need no Anthropic key and cost nothing
        AI_ASSISTANT_FAKE: 'true',
      },
      reuseExistingServer: !process.env.CI,
      timeout: 600_000,
      // Show the app's server logs in the test output, so server action errors
      // behind a failed test (e.g. a version snapshot) are visible in CI
      stdout: 'pipe',
    },
    {
      command: 'go run .',
      cwd: './sync-server',
      url: `${SYNC_URL}/healthz`,
      env: {
        SYNC_SECRET,
        SYNC_ALLOWED_ORIGINS: `http://localhost:${PORT}`,
        SYNC_DB: join(tmpdir(), 'livedocs-e2e.db'),
        PORT: String(SYNC_PORT),
      },
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
