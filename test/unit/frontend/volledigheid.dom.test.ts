/**
 * @jest-environment jsdom
 *
 * jsdom-tests voor de passieve "nog niet alle velden ingevuld"-markering op de
 * subtabs (MetingenModule.werkVolledigheidBij). Vervangt de oude waarschuwing-
 * na-elke-opslag: een gedempt bolletje op Meetwaarden/Verbruik zolang die subtab
 * onvolledig is, live meelopend met de invoer.
 */

export {}; // markeer als module zodat top-level consts niet botsen met andere testbestanden
const ApiClient = require('../../../frontend/js/api.js');
const OpslaanModule = require('../../../frontend/js/opslaan.js');
const VerbruikModule = require('../../../frontend/js/verbruik.js');
// In de browser zijn dit globale klassen (classic scripts); metingen.js verwijst
// er bij runtime naar. In Node moeten we ze als global beschikbaar maken.
(global as any).OpslaanModule = OpslaanModule;
(global as any).VerbruikModule = VerbruikModule;
const MetingenModule = require('../../../frontend/js/metingen.js');

function maakApp(huidigeBadPagina: string, extra: any = {}) {
    return {
        api: new ApiClient(),
        state: { huidigeRol: 'waterbeheer', huidigeBadPagina, ...extra },
    };
}

function heeftMarker(buttonId: string): boolean {
    return !!document.getElementById(buttonId)?.querySelector('.tab-onvolledig-indicator');
}

const MEET_VELDEN = ['ph', 'chloor', 'temp', 'flow', 'filter-in', 'filter-uit'];
// Kathodische bescherming hoort bij het Diepe bad (Links/Rechts), niet per bad.
const KATH_IDS = ['kath-links', 'kath-rechts'];
const VERBRUIK_IDS = [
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
const PEUTER_IDS = [
    'peuterbad-ph',
    'peuterbad-chloor',
    'peuterbad-flow',
    'peuterbad-filterdruk',
    'peuterbad-water',
    'peuterbad-chemicalien-chloor',
    'peuterbad-chemicalien-zwavelzuur',
];

function vul(velden: Record<string, string>) {
    for (const [id, val] of Object.entries(velden)) {
        (document.getElementById(id) as HTMLInputElement).value = val;
    }
}

// name-attributen van de 5 verwarmingsonderdelen (4 ketels + systeemdruk).
const VERWARMING_NAMEN = [
    'systeem-status-1',
    'systeem-status-2',
    'systeem-status-3',
    'systeem-status-4',
    'systeem-druk-ok',
];

describe('Grote baden — volledigheids-markering op subtabs', () => {
    function zetDom() {
        const meet = ['diep', 'ondiep']
            .flatMap((b) => MEET_VELDEN.map((v) => `<input id="${v}-${b}">`))
            .join('');
        const kath = KATH_IDS.map((id) => `<input id="${id}">`).join('');
        const verbruik = VERBRUIK_IDS.map((id) => `<input id="${id}">`).join('');
        const verwarming = VERWARMING_NAMEN.map(
            (n) => `<input type="radio" name="${n}" value="1"><input type="radio" name="${n}" value="0">`,
        ).join('');
        document.body.innerHTML = `
            <button id="tab-grote-baden">Diep / Ondiep</button>
            <button id="subtab-meetwaarden">Meetwaarden</button>
            <button id="subtab-verbruik">Verbruik</button>
            <button id="subtab-verwarmingssysteem">Verwarmingssysteem</button>
            ${meet}${kath}${verbruik}${verwarming}`;
    }
    const alleMeet = () =>
        Object.fromEntries([
            ...['diep', 'ondiep'].flatMap((b) => MEET_VELDEN.map((v) => [`${v}-${b}`, '1'])),
            ...KATH_IDS.map((id) => [id, '1']),
        ]);
    const alleVerbruik = () => Object.fromEntries(VERBRUIK_IDS.map((id) => [id, '1']));
    // Zet alle verwarmingsonderdelen op OK (anders houdt de pagina-tab z'n bolletje).
    const alleVerwarmingOk = () => VERWARMING_NAMEN.forEach((n) => VerbruikModule.zetVerwarmingStatus(n, 1));

    beforeEach(zetDom);

    it('alles leeg → markering op Meetwaarden, Verbruik én de Diep/Ondiep-pagina-tab', () => {
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-meetwaarden')).toBe(true);
        expect(heeftMarker('subtab-verbruik')).toBe(true);
        expect(heeftMarker('tab-grote-baden')).toBe(true);
    });

    it('alles volledig → ook de pagina-tab is schoon', () => {
        vul({ ...alleMeet(), ...alleVerbruik() });
        alleVerwarmingOk();
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('tab-grote-baden')).toBe(false);
    });

    it('alleen Verbruik onvolledig → pagina-tab houdt de markering', () => {
        vul(alleMeet());
        alleVerwarmingOk();
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-meetwaarden')).toBe(false);
        expect(heeftMarker('tab-grote-baden')).toBe(true);
    });

    it('Verwarmingssysteem onvolledig (niet gecontroleerd) → bolletje op subtab én pagina-tab', () => {
        vul({ ...alleMeet(), ...alleVerbruik() });
        // Verwarming niet ingevuld gelaten.
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-verwarmingssysteem')).toBe(true);
        expect(heeftMarker('tab-grote-baden')).toBe(true);
    });

    it('Verwarmingssysteem volledig OK → subtab schoon', () => {
        alleVerwarmingOk();
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-verwarmingssysteem')).toBe(false);
    });

    it('Een Niet OK telt als ingevuld → geen volledigheids-bolletje op de verwarming-subtab', () => {
        VERWARMING_NAMEN.forEach((n) => VerbruikModule.zetVerwarmingStatus(n, 1));
        VerbruikModule.zetVerwarmingStatus('systeem-status-2', 0); // Ketel 2 Niet OK
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-verwarmingssysteem')).toBe(false);
    });

    it('alleen Meetwaarden volledig → markering verdwijnt daar, blijft op Verbruik', () => {
        vul(alleMeet());
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-meetwaarden')).toBe(false);
        expect(heeftMarker('subtab-verbruik')).toBe(true);
    });

    it('alles volledig → geen markeringen', () => {
        vul({ ...alleMeet(), ...alleVerbruik() });
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-meetwaarden')).toBe(false);
        expect(heeftMarker('subtab-verbruik')).toBe(false);
    });

    it('kathodische Rechts leeg → Meetwaarden houdt de markering', () => {
        const velden = alleMeet();
        delete velden['kath-rechts'];
        vul(velden);
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-meetwaarden')).toBe(true);
    });

    it('0 telt als ingevuld (geen markering)', () => {
        vul({
            ...Object.fromEntries(
                ['diep', 'ondiep'].flatMap((b) => MEET_VELDEN.map((v) => [`${v}-${b}`, '0'])),
            ),
            ...Object.fromEntries(KATH_IDS.map((id) => [id, '0'])),
            ...Object.fromEntries(VERBRUIK_IDS.map((id) => [id, '0'])),
        });
        new MetingenModule(maakApp('grote-baden')).werkVolledigheidBij();
        expect(heeftMarker('subtab-meetwaarden')).toBe(false);
        expect(heeftMarker('subtab-verbruik')).toBe(false);
    });

    it('is idempotent — tweemaal aanroepen levert geen dubbele markering', () => {
        const m = new MetingenModule(maakApp('grote-baden'));
        m.werkVolledigheidBij();
        m.werkVolledigheidBij();
        expect(
            document
                .getElementById('subtab-meetwaarden')!
                .querySelectorAll('.tab-onvolledig-indicator').length,
        ).toBe(1);
    });

    it('markering verschijnt en verdwijnt weer als de velden worden aangevuld', () => {
        const m = new MetingenModule(maakApp('grote-baden'));
        m.werkVolledigheidBij();
        expect(heeftMarker('subtab-meetwaarden')).toBe(true);
        vul(alleMeet());
        m.werkVolledigheidBij();
        expect(heeftMarker('subtab-meetwaarden')).toBe(false);
    });
});

describe('Peuterbad — volledigheids-markering op subtabs', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <button id="tab-peuterbad">Peuterbad</button>
            <button id="subtab-peuterbad-meetwaarden">Meetwaarden en Verbruik</button>
            ${PEUTER_IDS.map((id) => `<input id="${id}">`).join('')}`;
    });

    it('alles leeg → markering op de gecombineerde subtab én de Peuterbad-pagina-tab', () => {
        new MetingenModule(maakApp('peuterbad')).werkVolledigheidBij();
        expect(heeftMarker('subtab-peuterbad-meetwaarden')).toBe(true);
        expect(heeftMarker('tab-peuterbad')).toBe(true);
    });

    it('alleen Meetwaarden-velden ingevuld → gecombineerde subtab nog gemarkeerd (Verbruik onvolledig)', () => {
        vul({
            'peuterbad-ph': '7.2',
            'peuterbad-chloor': '1.0',
            'peuterbad-flow': '5',
            'peuterbad-filterdruk': '0.3',
        });
        new MetingenModule(maakApp('peuterbad')).werkVolledigheidBij();
        expect(heeftMarker('subtab-peuterbad-meetwaarden')).toBe(true);
    });

    it('alle peuterbad-velden ingevuld → geen markeringen (ook niet op de pagina-tab)', () => {
        vul(Object.fromEntries(PEUTER_IDS.map((id) => [id, '1'])));
        new MetingenModule(maakApp('peuterbad')).werkVolledigheidBij();
        expect(heeftMarker('subtab-peuterbad-meetwaarden')).toBe(false);
        expect(heeftMarker('subtab-peuterbad-verbruik')).toBe(false);
        expect(heeftMarker('tab-peuterbad')).toBe(false);
    });
});

describe('Andere pagina-tab uit gecachte data (correct vanaf het laden)', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <button id="tab-grote-baden">Diep / Ondiep</button>
            <button id="tab-peuterbad">Peuterbad</button>`;
    });

    const volledigePeuterRij = {
        bad_naam: 'Peuterbad',
        ph_waarde: 7.2,
        chloor_waarde: 1.0,
        flow: 5,
        filter_druk: 0.3,
        water: 100,
        chemicalien_chloor: 8,
        chemicalien_zwavelzuur: 7,
    };
    const volledigeGroteRijen = ['Diep', 'Ondiep'].map((bad) => ({
        bad_naam: bad,
        ph_waarde: 7,
        chloor_waarde: 1,
        temperatuur: 28,
        flow: 200,
        filter_druk_in: 0.5,
        filter_druk_uit: 0.4,
        // Kathodische bescherming staat alleen op de Diep-rij (Links/Rechts).
        ...(bad === 'Diep'
            ? { kathodische_bescherming_links: 0.8, kathodische_bescherming_rechts: 0.9 }
            : {}),
    }));
    const volledigVerbruik = {
        water_diep: 1,
        water_ondiep: 1,
        water_totaal: 1,
        elektriciteit_nacht: 1,
        elektriciteit_dag: 1,
        gas: 1,
        Flocculant: '1',
        chemicalien_chloor: '1',
        chemicalien_zwavelzuur: '1',
    };
    const volledigVerwarming = {
        verwarming_status_1: 1,
        verwarming_status_2: 1,
        verwarming_status_3: 1,
        verwarming_status_4: 1,
        verwarming_druk_ok: 1,
    };

    it('op Diep/Ondiep: volledige Peuterbad-data → geen bolletje op de Peuterbad-tab', () => {
        const app = maakApp('grote-baden', { gecachteData: [volledigePeuterRij] });
        new MetingenModule(app).werkVolledigheidBij();
        expect(heeftMarker('tab-peuterbad')).toBe(false);
    });

    it('op Diep/Ondiep: ontbrekende Peuterbad-data → bolletje op de Peuterbad-tab', () => {
        const app = maakApp('grote-baden', { gecachteData: [] });
        new MetingenModule(app).werkVolledigheidBij();
        expect(heeftMarker('tab-peuterbad')).toBe(true);
    });

    it('op Peuterbad: volledige Diep/Ondiep-data + verbruik + verwarming → geen bolletje op de Diep/Ondiep-tab', () => {
        const app = maakApp('peuterbad', {
            gecachteData: volledigeGroteRijen,
            gecachteVerbruik: volledigVerbruik,
            gecachteVerwarming: volledigVerwarming,
        });
        new MetingenModule(app).werkVolledigheidBij();
        expect(heeftMarker('tab-grote-baden')).toBe(false);
    });

    it('op Peuterbad: verwarming niet gecontroleerd → bolletje op de Diep/Ondiep-tab', () => {
        const app = maakApp('peuterbad', {
            gecachteData: volledigeGroteRijen,
            gecachteVerbruik: volledigVerbruik,
            gecachteVerwarming: {},
        });
        new MetingenModule(app).werkVolledigheidBij();
        expect(heeftMarker('tab-grote-baden')).toBe(true);
    });

    it('op Peuterbad: meetwaarden compleet maar verbruik onvolledig → bolletje op de Diep/Ondiep-tab', () => {
        const app = maakApp('peuterbad', {
            gecachteData: volledigeGroteRijen,
            gecachteVerbruik: { ...volledigVerbruik, gas: null },
        });
        new MetingenModule(app).werkVolledigheidBij();
        expect(heeftMarker('tab-grote-baden')).toBe(true);
    });

    it('"0" in de data telt als ingevuld (geen bolletje)', () => {
        const peuterMetNullen = {
            ...volledigePeuterRij,
            ph_waarde: 0,
            water: 0,
            chemicalien_chloor: '0',
        };
        const app = maakApp('grote-baden', { gecachteData: [peuterMetNullen] });
        new MetingenModule(app).werkVolledigheidBij();
        expect(heeftMarker('tab-peuterbad')).toBe(false);
    });
});
