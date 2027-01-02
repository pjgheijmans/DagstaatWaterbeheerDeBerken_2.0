import { test, expect } from '@playwright/test';
import { login, kiesDatum, USERS } from './helpers';

/**
 * ST-3 — Actie afhandelen (EPS W3). Een volledige Diep-meting met flow ver onder de
 * actie-drempel roept een verplichte taak op; die wordt in Taken afgevinkt (resolve).
 * De actie wordt fire-and-forget aangemaakt → we pollen /api/acties tot hij bestaat.
 * Idempotent: als de actie al afgehandeld is (bv. een eerdere run op dezelfde dag),
 * slaan we het afvinken over en controleren we alleen de "Uitgevoerd"-eindtoestand.
 */
test.describe('ST-3 — Actie afhandelen', () => {
    test('meetwaarde buiten drempel roept een taak op die wordt afgevinkt', async ({ page }) => {
        const datum = '2026-07-19';
        await login(page, USERS.waterbeheer.user, USERS.waterbeheer.pass);
        await kiesDatum(page, datum);
        await page.waitForTimeout(500); // laat de her-render van de geladen dag bezinken

        // Volledige Diep-meting; flow ≈1 ligt ver onder de drempel (≈250) → verplichte actie.
        await page.locator('#ph-diep').fill('7.2');
        await page.locator('#chloor-diep').fill('1');
        await page.locator('#temp-diep').fill('25');
        await page.locator('#filter-in-diep').fill('0.5');
        await page.locator('#filter-uit-diep').fill('0.5');
        await page.locator('#flow-diep').fill('1');

        // De autosave (debounce) schrijft weg en genereert fire-and-forget een actie →
        // poll tot die er is (dekt meteen de save-latency).
        await expect
            .poll(
                async () => {
                    const r = await page.request.get(`/api/acties?datum=${datum}`);
                    const a = await r.json();
                    return Array.isArray(a) ? a.length : 0;
                },
                { timeout: 15_000 },
            )
            .toBeGreaterThan(0);

        // Taken → "Verplicht vandaag"; vink de open actie af (indien nog open).
        await page.locator('#subtab-taken').click();
        const verplicht = page.locator('.categorie-box', { hasText: 'Verplicht vandaag' }).first();
        await expect(verplicht).toBeVisible();
        const open = verplicht.locator('input[type="checkbox"]:not(:checked)').first();
        if (await open.count()) {
            await open.check();
            // Bevestig de afhandeling op serverstatus i.p.v. het vluchtige resolve-
            // response te vangen: dat racet met de her-render van de takenlijst
            // (toggle() doet POST → _herlaadAlles), waardoor waitForResponse soms
            // niets zag en afliep. Poll /api/acties tot er een opgeloste actie is.
            await expect
                .poll(
                    async () => {
                        const r = await page.request.get(`/api/acties?datum=${datum}`);
                        const a = await r.json();
                        return Array.isArray(a) ? a.filter((x) => x.opgelost).length : 0;
                    },
                    { timeout: 15_000 },
                )
                .toBeGreaterThan(0);
        }

        // Eindtoestand: de actie staat als uitgevoerd in de takenlijst.
        await expect(page.locator('#grote-baden-taken-inhoud')).toContainText('Uitgevoerd');
    });
});
