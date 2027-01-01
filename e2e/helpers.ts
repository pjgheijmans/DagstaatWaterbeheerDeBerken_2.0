import { Page, expect } from '@playwright/test';

/**
 * Seed-accounts uit GebruikersRepository (plaintext tot de eerste login → bcrypt).
 * Alleen voor de lokale/CI-testomgeving.
 */
export const USERS = {
    beheer: { user: 'Admin', pass: 'lpphw' },
    waterbeheer: { user: 'pheijmans', pass: 'Paul' },
};

/** Log in via het loginscherm en wacht tot het dashboard zichtbaar is. */
export async function login(page: Page, user: string, pass: string): Promise<void> {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#loginUsername').fill(user);
    await page.locator('#loginPassword').fill(pass);
    await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/login') && r.request().method() === 'POST'),
        page.getByRole('button', { name: 'Inloggen' }).click(),
    ]);
    await expect(page.locator('#scherm-dashboard')).toBeVisible();
}

/**
 * Zet de centrale datum op een expliciete dag en wacht tot de meetwaarden van die dag
 * geladen zijn. Gebruik een dag BINNEN het geconfigureerde seizoen, zodat de kiezer niet
 * klemt — de tests hangen zo niet af van "vandaag" (dat buiten het seizoen kan liggen).
 */
export async function kiesDatum(page: Page, iso: string): Promise<void> {
    await page.waitForSelector('#centraleDatum');
    await Promise.all([
        page.waitForResponse(
            (r) => r.url().includes(`/api/metingen?datum=${iso}`) && r.request().method() === 'GET',
        ),
        page.evaluate((d) => {
            const el = document.getElementById('centraleDatum') as HTMLInputElement;
            el.value = d;
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }, iso),
    ]);
}
