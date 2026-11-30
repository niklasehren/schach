import { defineConfig, devices } from '@playwright/test';

// Eigener Port wie in playwright.config.ts – nie einen fremden Dev-Server testen
const PORT = 5199;

// Live-Browser-Test gegen das echte Supabase-Projekt (Testkonto, danach gelöscht). Nur lokal: npm run test:live
export default defineConfig({
  testDir: 'tests/live',
  testMatch: '**/*.spec.ts',
  timeout: 120_000,
  // LIVE_URL=https://niklasehren.github.io/schach/ prüft die veröffentlichte Seite statt des lokalen Servers
  use: { baseURL: process.env.LIVE_URL ?? `http://localhost:${PORT}/` },
  webServer: process.env.LIVE_URL ? undefined : { command: `npm run dev -- --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false },
  projects: [{ name: 'live', use: { ...devices['Desktop Chrome'] } }],
});
