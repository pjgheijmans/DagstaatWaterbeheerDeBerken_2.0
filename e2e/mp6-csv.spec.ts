import { test, expect } from '@playwright/test';
import { login, USERS } from './helpers';

/**
 * MP-6 — CSV export/import (ADM-002/003). Administrator exporteert een tabel en
 * importeert het bestand weer terug (round-trip zonder dataverlies).
 */
test.describe('MP-6 — CSV export/import', () => {
    const tabel = 'metingen_diep_ondiep';

    test('export en daarna import van dezelfde tabel lukt', async ({ page }) => {
        await login(page, USERS.beheer.user, USERS.beheer.pass);
        await page.locator('#btn-rol-database').click();
        await expect(page.locator('#sectie-database')).toBeVisible();

        // Export → download opvangen.
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.locator(`button[onclick="exporteerTabel('${tabel}')"]`).click(),
        ]);
        const pad = await download.path();
        expect(pad).toBeTruthy();

        // Import → hetzelfde bestand terugzetten via de (verborgen) file-input.
        const [res] = await Promise.all([
            page.waitForResponse(
                (r) =>
                    r.url().includes(`/api/database/import/${tabel}`) &&
                    r.request().method() === 'POST',
            ),
            page.locator(`#import-file-${tabel}`).setInputFiles(pad as string),
        ]);
        expect(res.ok()).toBeTruthy();
        await expect(page.getByText(/succesvol geïmporteerd/i)).toBeVisible();
    });
});
