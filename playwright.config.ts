import { defineConfig } from '@playwright/test';

const devURL = 'http://127.0.0.1:5174';
const previewURL = 'http://127.0.0.1:4174/typewriter/';

export default defineConfig({
  testDir: './tests/e2e',
  use: { channel: 'msedge' },
  projects: [
    {
      name: 'development',
      testIgnore: '**/offline.spec.ts',
      use: { baseURL: devURL },
      webServer: {
        command: 'npm run dev -- --host 127.0.0.1 --port 5174 --strictPort',
        url: devURL,
      },
    },
    {
      name: 'offline',
      default: false,
      testMatch: '**/offline.spec.ts',
      use: { baseURL: previewURL },
      webServer: {
        command:
          'npm run preview -- --host 127.0.0.1 --port 4174 --strictPort --base /typewriter/',
        url: previewURL,
      },
    },
  ],
});
