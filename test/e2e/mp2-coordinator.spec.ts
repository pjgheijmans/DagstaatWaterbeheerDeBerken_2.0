import { test, expect } from '@playwright/test';
import { login, provisionCoordinator, zetSeizoen, vandaagIso, USERS, COORD } from './helpers';

/**
 * MP-2 — Coördinator (EPS W2). Een via de Admin-API aangemaakt coördinator-account
 * vult daggegevens (luchttemperatuur + bezoekers) in; die blijven na herladen bewaard.
 *
 * De coördinator-rol heeft mag_historie=0 en mag dus alleen VANDAAG bewerken. Daarom
 * verbreden we het seizoen zodat "vandaag" binnen het seizoen valt, en bewerken we de
 * dag van vandaag (de standaard na inloggen). Het seizoen wordt achteraf hersteld.
 */
test.describe('MP-2 — Coördinator', () => {
    test.beforeAll(async ({ browser }) => {
        await zetSeizoen(browser, '2026-01-01', '2099-12-31');
        const ctx = await browser.newContext();
        const admin = await ctx.newPage();
        await login(admin, USERS.beheer.user, USERS.beheer.pass);
        await provisionCoordinator(admin);
        await ctx.close();
    });

    test.afterAll(async ({ browser }) => {
        await zetSeizoen(browser, '2026-04-25', '2026-09-01'); // standaard herstellen
    });

    test('coördinator vult daggegevens van vandaag in die na herladen bewaard blijven', async ({
        page,
    }) => {
        await login(page, COORD.user, COORD.pass);
        await page.locator('#btn-rol-coordinatoren').click();
        // Datum staat na inloggen op vandaag (binnen het verbrede seizoen → bewerkbaar).
        await expect(page.locator('#centraleDatum')).toHaveValue(vandaagIso());

        await openDaggegevens(page);
        await expect(page.locator('#coord-lucht-temp')).toBeEditable();
        await page.locator('#coord-lucht-temp').fill('18.5');
        await Promise.all([
            page.waitForResponse(
                (r) =>
                    r.url().includes('/api/coordinatoren/daggegevens') &&
                    r.request().method() === 'POST',
            ),
            page.locator('#coord-bezoekers-vandaag').fill('120'),
        ]);

        // Herladen → dezelfde dag (vandaag) + tab → de waarden staan er nog.
        await page.reload();
        await expect(page.locator('#scherm-dashboard')).toBeVisible();
        await page.locator('#btn-rol-coordinatoren').click();
        await openDaggegevens(page);
        await expect(page.locator('#coord-lucht-temp')).toHaveValue('18.5');
        await expect(page.locator('#coord-bezoekers-vandaag')).toHaveValue('120');
    });
});

/** Open de subtab "Temperatuur & Bezoekers" en wacht tot de daggegevens geladen zijn. */
async function openDaggegevens(page: import('@playwright/test').Page): Promise<void> {
    await Promise.all([
        page.waitForResponse(
            (r) => r.url().includes('/api/coordinatoren/daggegevens') && r.request().method() === 'GET',
        ),
        page.locator('#subtab-coord-daggegevens').click(),
    ]);
}
