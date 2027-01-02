import { test, expect } from '@playwright/test';
import { login, USERS } from './helpers';

/**
 * ST-9 — Sessie-time-out (AUTH-006/007, CFG-001). Na inactiviteit langer dan de
 * ingestelde time-out verloopt de sessie en verschijnt het loginscherm. Deze test is
 * traag (~70 s idle) en standaard OVERGESLAGEN — zet E2E_SLOW=1 om hem te draaien.
 */
const SLOW = !!process.env.E2E_SLOW;

async function zetTimeout(browser: import('@playwright/test').Browser, minuten: string): Promise<void> {
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await login(admin, USERS.beheer.user, USERS.beheer.pass);
    const res = await admin.request.put('/api/configuratie/sessie_timeout_minuten', {
        data: { waarde: minuten },
    });
    if (!res.ok()) throw new Error(`Time-out instellen mislukte: HTTP ${res.status()}`);
    await ctx.close();
}

test.describe('ST-9 — Sessie-time-out', () => {
    test.skip(!SLOW, 'Traag (~70 s) — zet E2E_SLOW=1.');
    test.setTimeout(150_000);

    test('sessie verloopt na inactiviteit en toont het loginscherm', async ({ page, browser }) => {
        await zetTimeout(browser, '1'); // minimum: 1 minuut
        try {
            await login(page, USERS.waterbeheer.user, USERS.waterbeheer.pass);
            // >60 s geen enkele /api-activiteit → de sliding time-out verloopt.
            await page.waitForTimeout(65_000);
            // Een nieuwe aanroep (herladen → /api/ingelogd) levert dan het loginscherm op.
            await page.reload();
            await expect(page.locator('#scherm-login')).toBeVisible({ timeout: 30_000 });
        } finally {
            await zetTimeout(browser, '5'); // herstel de standaard
        }
    });
});
