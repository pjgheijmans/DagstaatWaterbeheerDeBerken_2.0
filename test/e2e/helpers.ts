import { Page, expect } from '@playwright/test';

/**
 * Seed-accounts uit GebruikersRepository (plaintext tot de eerste login → bcrypt).
 * Alleen voor de lokale/CI-testomgeving.
 */
export const USERS = {
    beheer: { user: 'Admin', pass: 'lpphw' },
    waterbeheer: { user: 'pheijmans', pass: 'Paul' },
};

/** Wegwerp coördinator-testaccount dat via de Admin-API wordt aangemaakt (ST-2). */
export const COORD = { user: 'e2e_coord', pass: 'e2e_coord_pw' };

/** ISO-datum (JJJJ-MM-DD) van vandaag. */
export function vandaagIso(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Zet de seizoensgrenzen via de Admin-API (nieuw context, eigen login, daarna dicht). */
export async function zetSeizoen(
    browser: import('@playwright/test').Browser,
    begin: string,
    eind: string,
): Promise<void> {
    const ctx = await browser.newContext();
    const admin = await ctx.newPage();
    await login(admin, USERS.beheer.user, USERS.beheer.pass);
    await admin.request.put('/api/configuratie/seizoen_begin', { data: { waarde: begin } });
    await admin.request.put('/api/configuratie/seizoen_eind', { data: { waarde: eind } });
    await ctx.close();
}

/**
 * Zorg dat het coördinator-testaccount bestaat met alleen de rol Coordinator.
 * Idempotent: maakt het aan of werkt het bij. `admin` moet ingelogd zijn (Beheer).
 */
export async function provisionCoordinator(admin: Page): Promise<void> {
    const rollen = await (await admin.request.get('/api/rollen')).json();
    const coord = (rollen as Array<{ id: number; naam: string }>).find((r) => r.naam === 'Coordinator');
    if (!coord) throw new Error('Rol "Coordinator" niet gevonden via /api/rollen');

    const data = {
        voornaam: 'E2E',
        achternaam: 'Coord',
        inlognaam: COORD.user,
        wachtwoord: COORD.pass,
        rol_ids: [coord.id],
    };
    const users = await (await admin.request.get('/api/gebruikers')).json();
    const bestaand = (users as Array<{ id: number; inlognaam: string }>).find(
        (u) => u.inlognaam === COORD.user,
    );
    const res = bestaand
        ? await admin.request.put(`/api/gebruikers/${bestaand.id}`, { data })
        : await admin.request.post('/api/gebruikers', { data });
    if (!res.ok()) throw new Error(`Coördinator aanmaken/bijwerken mislukte: HTTP ${res.status()}`);
}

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
export async function kiesDatum(
    page: Page,
    iso: string,
    endpoint: string = '/api/metingen',
): Promise<void> {
    await page.waitForSelector('#centraleDatum');
    await Promise.all([
        page.waitForResponse(
            (r) => r.url().includes(`${endpoint}?datum=${iso}`) && r.request().method() === 'GET',
        ),
        page.evaluate((d) => {
            const el = document.getElementById('centraleDatum') as HTMLInputElement;
            el.value = d;
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }, iso),
    ]);
}
