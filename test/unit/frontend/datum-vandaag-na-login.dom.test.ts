/**
 * @jest-environment jsdom
 *
 * Tests voor #122: na inloggen (dashboard-activatie) staat de centrale datum weer op
 * vandaag — ook als er daarvoor naar een andere dag was genavigeerd (opnieuw inloggen
 * zonder herladen).
 */

export {};
const AppState = require('../../../frontend/js/state.js');
const AuthModule = require('../../../frontend/js/auth.js');

function vandaagIso(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

beforeEach(() => {
    document.body.innerHTML = `
        <div id="scherm-login" style="display:block"></div>
        <div id="scherm-dashboard" style="display:none"></div>
        <div id="welkom-tekst"></div>
        <input type="date" id="centraleDatum" value="2000-01-01" max="2000-01-01">`;
});

const datumVeld = () => document.getElementById('centraleDatum') as HTMLInputElement;

describe('AppState.zetDatumVandaag (#122)', () => {
    it('overschrijft een verouderde waarde met vandaag en begrenst max op vandaag', () => {
        const state = new AppState();
        state.centraleDatum = '2000-01-01'; // doe alsof er naar een oude dag was genavigeerd

        state.zetDatumVandaag();

        expect(state.centraleDatum).toBe(vandaagIso());
        expect(datumVeld().value).toBe(vandaagIso());
        expect(datumVeld().max).toBe(vandaagIso());
    });

    it('crasht niet als het datumveld (nog) niet bestaat', () => {
        document.body.innerHTML = '';
        const state = new AppState();
        expect(() => state.zetDatumVandaag()).not.toThrow();
        expect(state.centraleDatum).toBe(vandaagIso());
    });
});

describe('Inloggen zet de datum op vandaag (#122)', () => {
    it('_activeerDashboard herstelt een oude datum naar vandaag', () => {
        const app: any = {
            state: new AppState(),
            api: { call: jest.fn() },
        };
        app.auth = new AuthModule(app);
        // wisselRol laadt data/DOM die hier niet aanwezig is — stub het weg.
        app.auth.wisselRol = jest.fn();

        datumVeld().value = '2000-01-01'; // gebruiker had naar een oude dag genavigeerd

        app.auth._activeerDashboard({ voornaam: 'Test', rechten: {}, rolNamen: [] });

        expect(datumVeld().value).toBe(vandaagIso());
        expect(app.auth.wisselRol).toHaveBeenCalled();
    });
});
