/**
 * Pure-functie tests voor LimietenModule: normalisatie (achterwaartse
 * compatibiliteit van hernoemde parameters) en een consistentie-invariant tussen
 * GROEPEN en LABELS.
 */
export {};

const LimietenModule = require('../../../frontend/js/limieten.js');

const mod = new LimietenModule({}); // _-helpers gebruiken this.app niet

describe('LimietenModule._normaliseer', () => {
    it('mapt hernoemde parameters naar hun nieuwe namen en verwijdert de oude', () => {
        const g = mod._normaliseer({
            temperatuur: { min: 20, max: 30 },
            flow: { min: 3, max: 4 },
            filter_druk: { min: 0.2, max: 1.5 },
        });
        expect(g.watertemperatuur).toEqual({ min: 20, max: 30 });
        expect(g.flow_diep).toEqual({ min: 3, max: 4 });
        expect(g.flow_ondiep).toEqual({ min: 3, max: 4 });
        expect(g.flow_peuterbad).toEqual({ min: 3, max: 4 });
        expect(g.filter_druk_in).toEqual({ min: 0.2, max: 1.5 });
        expect(g.filter_druk_peuterbad).toEqual({ min: 0.2, max: 1.5 });
        // Oude sleutels zijn opgeruimd
        expect(g.temperatuur).toBeUndefined();
        expect(g.flow).toBeUndefined();
        expect(g.filter_druk).toBeUndefined();
    });

    it('overschrijft bestaande specifieke waarden niet', () => {
        const g = mod._normaliseer({
            flow: { min: 3, max: 4 },
            flow_diep: { min: 9, max: 9 },
        });
        expect(g.flow_diep).toEqual({ min: 9, max: 9 }); // blijft staan
        expect(g.flow_ondiep).toEqual({ min: 3, max: 4 }); // afgeleid van flow
    });
});

describe('LimietenModule GROEPEN/LABELS consistentie', () => {
    it('elke parameter in een groep heeft een label', () => {
        const labels = LimietenModule.LABELS;
        const ontbrekend: string[] = [];
        [...LimietenModule.GROEPEN, ...LimietenModule.DREMPEL_GROEPEN].forEach((groep: any) => {
            groep.params.forEach((p: string) => {
                if (!labels[p]) ontbrekend.push(p);
            });
        });
        expect(ontbrekend).toEqual([]);
    });

    it('de actie-drempels staan in DREMPEL_GROEPEN (niet meer in GROEPEN)', () => {
        const drempelParams = LimietenModule.DREMPEL_GROEPEN.flatMap((g: any) => g.params);
        expect(drempelParams).toEqual(
            expect.arrayContaining([
                'actie_chloor_min',
                'actie_zwavelzuur_min',
                'actie_gebonden_chloor_max',
                'actie_chloor_peuterbad_min',
                'actie_zwavelzuur_peuterbad_min',
            ]),
        );
        // De Limieten-groepen bevatten geen actie_*-drempels meer.
        const limietParams = LimietenModule.GROEPEN.flatMap((g: any) => g.params);
        expect(limietParams.some((p: string) => p.startsWith('actie_'))).toBe(false);
    });

    it('splitst de drempelwaarden in Diep/Ondiep en Peuterbad', () => {
        const titels = LimietenModule.DREMPEL_GROEPEN.map((g: any) => g.titel);
        expect(titels).toEqual(['Diep / Ondiep', 'Peuterbad']);
    });

    it('bevat geen seizoensparameters meer (#115: verhuisd naar configuratie)', () => {
        const alleParams = [...LimietenModule.GROEPEN, ...LimietenModule.DREMPEL_GROEPEN].flatMap(
            (g: any) => g.params,
        );
        expect(alleParams).not.toContain('seizoen_begin');
        expect(alleParams).not.toContain('seizoen_eind');
        expect(LimietenModule.LABELS.seizoen_begin).toBeUndefined();
    });
});
