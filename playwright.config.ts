import { defineConfig, devices } from '@playwright/test';

// Eigener Port nur für die Tests (strictPort): nie versehentlich einen anderen Dev-Server (z. B. eines anderen Projekts auf 5173) testen.
// Ist der Port belegt, bricht der Test mit einer klaren Meldung ab, statt fremde Seiten zu prüfen.
const PORT = 5199;

export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: { command: `npm run dev -- --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false },
  projects: [
    { name: 'mac', use: { ...devices['Desktop Chrome'] } },
    { name: 'handy', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
});
