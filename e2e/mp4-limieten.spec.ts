import { test, expect } from '@playwright/test';
import { login, USERS } from './helpers';

/**
 * MP-4 — Limieten aanpassen (EPS W4). Administrator wijzigt een limiet (autosave),
 * de wijziging blijft na herladen, en "Standaardwaarden" zet alles terug. De test
 * is zelf-opruimend: hij herstelt de defaults aan het eind.
 */
test.describe('MP-4 — Limieten', () => {
    test('limiet wijzigen, herladen-persistentie en standaardwaarden herstellen', async ({
        page,
    }) => {
        await login(page, USERS.beheer.user, USERS.beheer.pass);
        await page.locator('#btn-rol-limieten').click();

        const max = page.locator('[data-limiet-param="watertemperatuur"] .l-max');
        await expect(max).toBeVisible();
        const standaard = await max.inputValue(); // bv. "30"
        expect(standaard).not.toBe('31');

        // Wijzig → autosave (1,2 s debounce) stuurt één POST PER rij. Wacht specifiek op
        // de rij met watertemperatuur (anders herladen we vóór díe rij is weggeschreven).
        await Promise.all([
            page.waitForResponse(
                (r) =>
                    r.url().includes('/api/limieten') &&
                    r.request().method() === 'POST' &&
                    (r.request().postData() || '').includes('watertemperatuur'),
            ),
            max.fill('31'),
        ]);

        // Herladen → de wijziging staat er nog.
        await page.reload();
        await expect(page.locator('#scherm-dashboard')).toBeVisible();
        await page.locator('#btn-rol-limieten').click();
        await expect(page.locator('[data-limiet-param="watertemperatuur"] .l-max')).toHaveValue('31');

        // Standaardwaarden herstellen (bevestigingsmodal → opslaan).
        await page.locator('#sectie-limieten').getByRole('button', { name: 'Standaardwaarden' }).click();
        await Promise.all([
            page.waitForResponse(
                (r) =>
                    r.url().includes('/api/limieten') &&
                    r.request().method() === 'POST' &&
                    (r.request().postData() || '').includes('watertemperatuur'),
            ),
            page.locator('.modal-bevestig').click(),
        ]);

        // Herladen → terug op de standaardwaarde.
        await page.reload();
        await expect(page.locator('#scherm-dashboard')).toBeVisible();
        await page.locator('#btn-rol-limieten').click();
        await expect(page.locator('[data-limiet-param="watertemperatuur"] .l-max')).toHaveValue(
            standaard,
        );
    });
});
