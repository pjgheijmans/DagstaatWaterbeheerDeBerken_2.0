/**
 * Pure-functie tests voor NavModule: de seizoensgrenzen komen sinds #115 uit
 * state.seizoen (ISO-datums uit de configuratie) i.p.v. uit de limieten.
 */
export {};

const NavModule = require('../../../frontend/js/nav.js');

function maakNav(seizoen: { begin: string; eind: string }) {
    return new NavModule({ state: { seizoen } });
}

describe('NavModule seizoensgrenzen', () => {
    it('leest begin/eind rechtstreeks uit state.seizoen', () => {
        const nav = maakNav({ begin: '2026-04-25', eind: '2026-09-01' });
        expect(nav._seizoenBeginIso()).toBe('2026-04-25');
        expect(nav._seizoenEindIso()).toBe('2026-09-01');
    });

    it('begrenst een datum tot binnen het seizoen', () => {
        const nav = maakNav({ begin: '2026-04-25', eind: '2026-09-01' });
        expect(nav.begrensSeizoenDatum('2026-01-01')).toBe('2026-04-25'); // vóór begin
        expect(nav.begrensSeizoenDatum('2026-12-31')).toBe('2026-09-01'); // na eind
        expect(nav.begrensSeizoenDatum('2026-06-15')).toBe('2026-06-15'); // binnen
    });

    it('laat de datum ongemoeid als er geen grenzen zijn ingesteld', () => {
        const nav = maakNav({ begin: '', eind: '' });
        expect(nav.begrensSeizoenDatum('2026-01-01')).toBe('2026-01-01');
    });
});
