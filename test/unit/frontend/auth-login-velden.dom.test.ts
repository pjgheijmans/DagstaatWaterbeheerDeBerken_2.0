/**
 * @jest-environment jsdom
 *
 * Tests voor het leegmaken van de login-invoervelden (issue #106):
 * - na uitloggen staan inlognaam én wachtwoord leeg (via _toonLoginscherm);
 * - bij een foute login blijft de inlognaam staan en wordt alleen het
 *   wachtwoord gewist (en gefocust);
 * - bij een verlopen sessie worden de velden geleegd maar blijft de uitleg staan.
 */

export {};
const AuthModule = require('../../../frontend/js/auth.js');

function zetDom() {
    document.body.innerHTML = `
        <div id="scherm-login" style="display:none">
            <div id="login-fout"></div>
            <input type="text" id="loginUsername">
            <input type="password" id="loginPassword">
        </div>
        <div id="scherm-dashboard" style="display:block"></div>
        <div id="gebruiker-dropdown" style="display:block"></div>`;
}

function maakApp(apiCall: any) {
    const app: any = {
        state: { ingelogdeGebruiker: { id: 1 } },
        api: { call: apiCall },
    };
    app.auth = new AuthModule(app);
    return app;
}

const username = () => document.getElementById('loginUsername') as HTMLInputElement;
const password = () => document.getElementById('loginPassword') as HTMLInputElement;

beforeEach(zetDom);

describe('Uitloggen — velden leegmaken (#106)', () => {
    it('wist inlognaam én wachtwoord en toont het loginscherm', async () => {
        username().value = 'pheijmans';
        password().value = 'geheim';
        const app = maakApp(jest.fn(async () => ({ ok: true, json: async () => ({}) })));

        await app.auth.verwerkLogout();

        expect(app.api.call).toHaveBeenCalledWith('/api/logout', { method: 'POST' });
        expect(username().value).toBe('');
        expect(password().value).toBe('');
        expect(document.getElementById('scherm-login')!.style.display).toBe('block');
        expect(document.getElementById('scherm-dashboard')!.style.display).toBe('none');
        expect(app.state.ingelogdeGebruiker).toBeNull();
    });
});

describe('Foute login — inlognaam behouden, wachtwoord wissen', () => {
    it('laat de inlognaam staan en wist alleen het wachtwoord bij een afgewezen login', async () => {
        username().value = 'pheijmans';
        password().value = 'fout';
        const app = maakApp(
            jest.fn(async () => ({ ok: false, json: async () => ({ error: 'Onjuiste inloggegevens' }) })),
        );

        await app.auth.verwerkLogin();

        expect(username().value).toBe('pheijmans'); // blijft staan
        expect(password().value).toBe(''); // gewist
        expect(document.getElementById('login-fout')!.innerText).toBe('Onjuiste inloggegevens');
    });
});

describe('Sessie verlopen — velden leeg, uitleg blijft', () => {
    it('wist de velden maar houdt de verloopmelding', () => {
        username().value = 'pheijmans';
        password().value = 'geheim';
        const app = maakApp(jest.fn());

        app.auth.sessieVerlopen();

        expect(username().value).toBe('');
        expect(password().value).toBe('');
        expect(document.getElementById('login-fout')!.innerText).toContain('verlopen');
    });
});
