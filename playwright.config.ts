import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests (Playwright) die de handmatige/demonstratie-procedures uit
 * docs/TPS.md (MP-…) automatiseren. Draaien headless, zonder Claude/MCP.
 *
 * Vereist een DRAAIENDE app. Lokaal: `docker compose up -d` (app op :8888). Stel een
 * afwijkende URL in via E2E_BASE_URL. De suite deelt één dev-database, dus serieel
 * (workers: 1) om data-races tussen tests te vermijden.
 *
 * Draaien:  npm run test:e2e
 */
const baseURL = process.env.E2E_BASE_URL || 'http://localhost:8888';

export default defineConfig({
    testDir: './test/e2e',
    // Ruime timeouts: de dev-app is traag bij de eerste paginalaad (partials + ~20 JS-
    // bestanden via de OneDrive-bind-mount). In een snellere CI-omgeving mag dit lager.
    timeout: 60_000,
    expect: { timeout: 15_000 },
    fullyParallel: false,
    workers: 1,
    retries: process.env.CI ? 2 : 1,
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        baseURL,
        navigationTimeout: 60_000,
        actionTimeout: 15_000,
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
