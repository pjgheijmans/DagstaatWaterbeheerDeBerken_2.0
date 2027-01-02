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

        // Twee bevestigingsmodals, daarna een "u wordt uitgelogd"-melding. Klik elke
        // modal op zijn UNIEKE knoptekst i.p.v. op de gedeelde klasse .modal-bevestig:
        // een bevestigde modal blijft ~200 ms in de DOM (uit-animatie, zie ui.js) met
        // opacity 0 — wat Playwright nog steeds als "zichtbaar" telt — dus een generieke
        // selector (ook .last()) kan de wegvagende vorige modal pakken. De knopteksten
        // zijn per modal verschillend, dus getByRole matcht telkens precies één knop.
        await page.getByRole('button', { name: 'Doorgaan', exact: true }).click();
        await page.getByRole('button', { name: 'Definitief aanmaken', exact: true }).click();
        await page.getByRole('button', { name: 'OK', exact: true }).click();

        // Na de reset is de sessie server-side vernietigd; de app herlaadt en
        // /api/ingelogd geeft false, dus de gebruiker staat op het loginscherm.
        await expect(page.locator('#scherm-login')).toBeVisible({ timeout: 30_000 });
    });
});
