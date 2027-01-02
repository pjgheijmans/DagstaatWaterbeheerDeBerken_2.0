import { test, expect } from '@playwright/test';
import { login, USERS } from './helpers';

/**
 * ST-8 — Volledige database-reset (ADM-004). DESTRUCTIEF: wist alle data en zet de
 * seed-defaults terug; de gebruiker wordt uitgelogd. Daarom standaard OVERGESLAGEN —
 * zet E2E_DESTRUCTIVE=1 en draai alleen tegen een wegwerp-/CI-database.
 */
const DESTRUCTIVE = !!process.env.E2E_DESTRUCTIVE;

test.describe('ST-8 — Volledige database-reset', () => {
    test.skip(!DESTRUCTIVE, 'Destructief — zet E2E_DESTRUCTIVE=1 (alleen tegen een wegwerp-DB).');
    test.setTimeout(60_000);

    test('nieuwe database met dubbele bevestiging logt de gebruiker uit', async ({ page }) => {
        await login(page, USERS.beheer.user, USERS.beheer.pass);
        await page.locator('#btn-rol-database').click();
        await page.getByRole('button', { name: 'Maak nieuwe database aan' }).click();

        // Twee bevestigingsmodals, daarna een "u wordt uitgelogd"-melding. Een
        // bevestigde modal blijft ~200 ms in de DOM (uit-animatie, zie ui.js) terwijl
        // de volgende al is toegevoegd; dan bestaan er kort twee .modal-bevestig-
        // knoppen. Scope daarom op de nieuwste overlay (.last()), anders matcht de
        // selector er twee (strict-mode-fout).
        for (let i = 0; i < 3; i++) {
            const knop = page.locator('.modal-overlay').last().locator('.modal-bevestig');
            await expect(knop).toBeVisible({ timeout: 20_000 });
            await knop.click();
        }

        // Na de reset herlaadt de app en staat de gebruiker op het loginscherm.
        await expect(page.locator('#scherm-login')).toBeVisible({ timeout: 30_000 });
    });
});
