import { test, expect, Page } from '@playwright/test';
import { login, USERS } from './helpers';

/**
 * ST-4 — Limieten aanpassen (EPS W4). Administrator wijzigt een limiet (autosave) en
 * zet daarna "Standaardwaarden" terug. De persistentie wordt via /api/limieten
 * geverifieerd i.p.v. via paginaherladingen — dat is in deze (trage) dev-omgeving
 * betrouwbaar én snel, en bewijst hetzelfde: de waarde staat echt in de database.
 * De test is zelf-opruimend (herstelt de defaults aan het eind).
 */
const MAX = '[data-limiet-param="watertemperatuur"] .l-max';

async function openLimieten(page: Page): Promise<void> {
    await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/limieten') && r.request().method() === 'GET'),
        page.locator('#btn-rol-limieten').click(),
    ]);
    await expect(page.locator(MAX)).not.toHaveValue(''); // render afgerond
    // De app laadt de limieten soms twee keer (bij login + bij de tabklik); laat een
    // eventuele late her-render bezinken vóór we typen, anders overschrijft die onze
    // invoer tijdens de autosave-debounce.
    await page.waitForTimeout(1500);
}

/** Wacht op de POST van precies de watertemperatuur-rij (limieten slaan per rij op). */
function wachtOpWatertempSave(page: Page) {
    return page.waitForResponse(
        (r) =>
            r.url().includes('/api/limieten') &&
            r.request().method() === 'POST' &&
            (r.request().postData() || '').includes('watertemperatuur'),
    );
}

/** Lees de opgeslagen max-watertemperatuur via de API. */
async function maxWatertempViaApi(page: Page): Promise<number> {
    const limieten = await (await page.request.get('/api/limieten')).json();
    return limieten?.watertemperatuur?.max;
}

test.describe('ST-4 — Limieten', () => {
    test('limiet wijzigen en standaardwaarden herstellen (persistentie via API)', async ({ page }) => {
        await login(page, USERS.beheer.user, USERS.beheer.pass);
        await openLimieten(page);

        // Wijzig → autosave → de nieuwe waarde staat in de database.
        await Promise.all([wachtOpWatertempSave(page), page.locator(MAX).fill('31')]);
        await expect.poll(() => maxWatertempViaApi(page), { timeout: 15_000 }).toBe(31);

        // "Standaardwaarden" (bevestigingsmodal) → terug naar de standaard (30).
        await page.locator('#sectie-limieten').getByRole('button', { name: 'Standaardwaarden' }).click();
        await Promise.all([wachtOpWatertempSave(page), page.locator('.modal-bevestig').click()]);
        await expect.poll(() => maxWatertempViaApi(page), { timeout: 15_000 }).toBe(30);
    });
});
