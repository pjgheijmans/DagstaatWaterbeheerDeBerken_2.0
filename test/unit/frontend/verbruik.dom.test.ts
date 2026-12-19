/**
 * @jest-environment jsdom
 *
 * jsdom-test voor VerbruikModule.laadEnBerekenVerbruik (Diep/Ondiep):
 * de negen verbruik-cellen krijgen (huidig − vorige dag).
 */
export {};

const VerbruikModule = require('../../../frontend/js/verbruik.js');

describe('VerbruikModule.laadEnBerekenVerbruik (Diep/Ondiep)', () => {
    it('vult alle verbruik-cellen met het verschil t.o.v. de vorige dag', async () => {
        const velden = [
            'water-diep',
            'water-ondiep',
            'water-totaal',
            'elektriciteit-nacht',
            'elektriciteit-dag',
            'gas',
            'Flocculant',
            'chemicalien-chloor',
            'chemicalien-zwavelzuur',
        ];
        document.body.innerHTML =
            `<input id="centraleDatum" value="2026-07-15">` +
            velden.map((id) => `<input id="${id}-verbruik">`).join('');

        const huidig = {
            water_diep: 1000,
            water_ondiep: 500,
            water_totaal: 1500,
            elektriciteit_nacht: 200,
            elektriciteit_dag: 300,
            gas: 80,
            Flocculant: 12,
            chemicalien_chloor: 40,
            chemicalien_zwavelzuur: 15,
        };
        const vorige = {
            water_diep: 900,
            water_ondiep: 450,
            water_totaal: 1350,
            elektriciteit_nacht: 180,
            elektriciteit_dag: 250,
            gas: 70,
            Flocculant: 10,
            chemicalien_chloor: 50,
            chemicalien_zwavelzuur: 20,
        };

        const app: any = {
            api: {
                call: jest.fn(async (url: string) => ({
                    json: async () => (url.includes('/vorige') ? vorige : huidig),
                })),
            },
        };

        await new VerbruikModule(app).laadEnBerekenVerbruik();

        const val = (id: string) =>
            (document.getElementById(`${id}-verbruik`) as HTMLInputElement).value;
        expect(val('water-diep')).toBe('100'); // 1000 − 900
        expect(val('water-totaal')).toBe('150'); // 1500 − 1350
        expect(val('gas')).toBe('10'); // 80 − 70
        expect(val('chemicalien-chloor')).toBe('-10'); // 40 − 50
        expect(val('chemicalien-zwavelzuur')).toBe('-5'); // 15 − 20
    });

    it("zet '-' wanneer de huidige stand ontbreekt", async () => {
        document.body.innerHTML = `<input id="centraleDatum" value="2026-07-15"><input id="gas-verbruik">`;
        const app: any = {
            api: { call: jest.fn(async () => ({ json: async () => ({}) })) },
        };
        await new VerbruikModule(app).laadEnBerekenVerbruik();
        expect((document.getElementById('gas-verbruik') as HTMLInputElement).value).toBe('-');
    });
});

describe('VerbruikModule verwarming-status (drietoestand OK/Niet OK)', () => {
    const radiopaar = (naam: string) =>
        `<input type="radio" name="${naam}" value="1"><input type="radio" name="${naam}" value="0">`;

    beforeEach(() => {
        document.body.innerHTML = VerbruikModule.VERWARMING_VELDEN.map((v: string) =>
            radiopaar(v.replace('verwarming_status_', 'systeem-status-').replace('verwarming_druk_ok', 'systeem-druk-ok')),
        ).join('');
    });

    it('zet/leest OK (1), Niet OK (0) en niets (null)', () => {
        VerbruikModule.zetVerwarmingStatus('systeem-status-1', 1);
        VerbruikModule.zetVerwarmingStatus('systeem-status-2', 0);
        // systeem-status-3 blijft ongemoeid (beide uit)
        expect(VerbruikModule.leesVerwarmingStatus('systeem-status-1')).toBe(1);
        expect(VerbruikModule.leesVerwarmingStatus('systeem-status-2')).toBe(0);
        expect(VerbruikModule.leesVerwarmingStatus('systeem-status-3')).toBeNull();
    });

    it('null/undefined laat beide radios uit', () => {
        VerbruikModule.zetVerwarmingStatus('systeem-status-1', 1);
        VerbruikModule.zetVerwarmingStatus('systeem-status-1', null);
        expect(VerbruikModule.leesVerwarmingStatus('systeem-status-1')).toBeNull();
    });

    it('verwarmingOnvolledig: true zolang één onderdeel nog niet gecontroleerd is', () => {
        const vol: any = {
            verwarming_status_1: 1,
            verwarming_status_2: 1,
            verwarming_status_3: 0,
            verwarming_status_4: 1,
            verwarming_druk_ok: 1,
        };
        expect(VerbruikModule.verwarmingOnvolledig(vol)).toBe(false);
        expect(VerbruikModule.verwarmingOnvolledig({ ...vol, verwarming_druk_ok: null })).toBe(true);
        expect(VerbruikModule.verwarmingOnvolledig({})).toBe(true);
    });

    it('verwarmingHeeftProbleem: alleen een expliciete Niet OK (0) telt, null niet', () => {
        expect(
            VerbruikModule.verwarmingHeeftProbleem({
                verwarming_status_1: 1,
                verwarming_status_2: 1,
                verwarming_status_3: 1,
                verwarming_status_4: 1,
                verwarming_druk_ok: 1,
            }),
        ).toBe(false);
        expect(VerbruikModule.verwarmingHeeftProbleem({ verwarming_status_3: 0 })).toBe(true);
        // Alles leeg (net geladen, niets gecontroleerd) is géén probleem.
        expect(VerbruikModule.verwarmingHeeftProbleem({})).toBe(false);
    });
});
