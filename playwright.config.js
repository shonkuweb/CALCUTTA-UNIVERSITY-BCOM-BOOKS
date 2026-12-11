import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.js',
  use: {
    baseURL: 'http://127.0.0.1:4178',
    launchOptions: {
      executablePath: process.env.CU_TEST_CHROMIUM || undefined,
      args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: 'node tests/web-server.js',
    url: 'http://127.0.0.1:4178/api/health',
  },
});
