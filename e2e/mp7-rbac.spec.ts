import { test, expect } from '@playwright/test';
import { login, USERS } from './helpers';

/**
 * MP-7 — Rolgebaseerde toegang (AUTH-003): zichtbare navigatie matcht de API-guards.
 * Geautomatiseerde versie van de demonstratieprocedure uit docs/TPS.md §4.
 */
test.describe('MP-7 — RBAC', () => {
    test('Administrator: beheer-nav zichtbaar, geen dagstaat; trend → 403', async ({ page }) => {
        await login(page, USERS.beheer.user, USERS.beheer.pass);

        await expect(page.locator('#btn-rol-configuratie')).toBeVisible();
        await expect(page.locator('#btn-rol-gebruikers')).toBeVisible();
        await expect(page.locator('#btn-rol-waterbeheer')).toBeHidden();

        // Trend is waterbeheer-domein → beheerder krijgt 403 (guard vóór de controller).
        const res = await page.request.get('/api/trend/metingen');
        expect(res.status()).toBe(403);
    });

    test('Waterbeheerder: dagstaat-nav zichtbaar, geen beheer; configuratie → 403', async ({
        page,
    }) => {
        await login(page, USERS.waterbeheer.user, USERS.waterbeheer.pass);

        await expect(page.locator('#btn-rol-waterbeheer')).toBeVisible();
        await expect(page.locator('#btn-rol-configuratie')).toBeHidden();
        await expect(page.locator('#btn-rol-gebruikers')).toBeHidden();

        // Configuratie is beheer-domein → waterbeheerder krijgt 403.
        const res = await page.request.get('/api/configuratie');
        expect(res.status()).toBe(403);
    });
});
