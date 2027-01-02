import { test, expect } from '@playwright/test';
import { login, kiesDatum, USERS } from './helpers';

/**
 * ST-1 — Dagelijkse waterbeheer-dagstaat (EPS W1). Geautomatiseerde versie van de
 * demonstratieprocedure uit docs/TPS.md §4. Gebruikt vaste dagen binnen het seizoen,
 * zodat de tests niet afhangen van "vandaag" of bestaande data.
 */
test.describe('ST-1 — Dagstaat waterbeheer', () => {
    test('meetwaarde wordt opgeslagen en blijft na herladen behouden', async ({ page }) => {
        const datum = '2026-07-15';
        await login(page, USERS.waterbeheer.user, USERS.waterbeheer.pass);
        await kiesDatum(page, datum);

        const ph = page.locator('#ph-diep');
        await expect(ph).toBeVisible();

        const waarde = '7.23'; // binnen de pH-limiet (7.0–7.6), dus geen actie
        const [res] = await Promise.all([
            page.waitForResponse(
                (r) => r.url().includes('/api/metingen') && r.request().method() === 'POST',
            ),
            ph.fill(waarde), // autosave (1,2 s debounce) stuurt hierna de POST
        ]);
        expect(res.ok()).toBeTruthy();

        // Herladen → dezelfde dag opnieuw kiezen → de waarde staat er nog.
        await page.reload();
        await expect(page.locator('#scherm-dashboard')).toBeVisible();
        await kiesDatum(page, datum);
        await expect(page.locator('#ph-diep')).toHaveValue(waarde);
    });

    test('gelijktijdige bewerking geeft een conflict (optimistische concurrency)', async ({
        browser,
    }) => {
        const datum = '2026-07-16';
        const ctxA = await browser.newContext();
        const ctxB = await browser.newContext();
        const a = await ctxA.newPage();
        const b = await ctxB.newPage();
        try {
            // A maakt eerst een record aan (vaste, genummerde versie).
            await login(a, USERS.waterbeheer.user, USERS.waterbeheer.pass);
            await kiesDatum(a, datum);
            await Promise.all([
                a.waitForResponse(
                    (r) =>
                        r.url().includes('/api/metingen') &&
                        r.request().method() === 'POST' &&
                        r.ok(),
                ),
                a.locator('#ph-diep').fill('7.10'),
            ]);

            // B laadt nu diezelfde dag → B heeft de huidige versie.
            await login(b, USERS.waterbeheer.user, USERS.waterbeheer.pass);
            await kiesDatum(b, datum);

            // A slaat nóg een keer op → versie wordt opgehoogd.
            await Promise.all([
                a.waitForResponse(
                    (r) =>
                        r.url().includes('/api/metingen') &&
                        r.request().method() === 'POST' &&
                        r.ok(),
                ),
                a.locator('#ph-diep').fill('7.11'),
            ]);

            // B slaat op met de nu verouderde versie → 409 → conflictpopup.
            await Promise.all([
                b.waitForResponse(
                    (r) =>
                        r.url().includes('/api/metingen') &&
                        r.request().method() === 'POST' &&
                        r.status() === 409,
                ),
                b.locator('#ph-diep').fill('7.22'),
            ]);
            await expect(b.getByText('Gegevens gewijzigd')).toBeVisible();
        } finally {
            await ctxA.close();
            await ctxB.close();
        }
    });
});
