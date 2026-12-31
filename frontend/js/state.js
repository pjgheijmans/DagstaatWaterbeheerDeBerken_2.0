/**
 * Centrale applicatiestatus — één instantie gedeeld via de Application container.
 */
class AppState {
    constructor() {
        /** @type {string} ISO datumstring van de geselecteerde dag */
        this.centraleDatum = AppState.vandaagIso();

        this.huidigeRol = 'waterbeheer';
        this.huidigeBadPagina = 'grote-baden';
        this.huidigeSubtab = 'meetwaarden';
        this.huidigeCoordSubtab = 'metingen';
        this.huidigePeuterbadSubtab = 'meetwaarden';
        this.huidigeTrendSubtab = 'meetwaarden';

        /** @type {Object.<string,Chart>} Actieve Chart.js instanties per canvas-id */
        this.trendCharts = {};
        /** @type {Array} Gecachte metingendata van de laatste laadMetingen aanroep */
        this.gecachteData = [];
        /** @type {Object} Actieve limieten geladen van de server */
        this.actieveLimieten = {};
        /** @type {{begin:string,eind:string}} Seizoensgrenzen (ISO) uit de configuratie */
        this.seizoen = { begin: '', eind: '' };
        /** @type {Object|null} Ingelogde gebruiker of null */
        this.ingelogdeGebruiker = null;

        // Timers — beheerd per module maar centraal opgeslagen
        this.berichtTimer = null;
        this.autoSaveTimer = null;
        this.blokTimers = {};
        this.checklistAutoSaveTimer = null;
        this.daggegevensAutoSaveTimer = null;
        this.limietenAutoSaveTimer = null;
        this.actieTekstenAutoSaveTimer = null;
        this.dienstAutoSaveTimer = null;
        this.logboekTimers = {};
        this.gebruikersSaveTimers = {};
        this.rollenSaveTimers = {};
        this.configuratieSaveTimers = {};

        // Optimistische concurrency: per record (sleutel → {versie, auteur, bijgewerkt_op}).
        // Sleutels: 'meting:Diep' | 'meting:Ondiep' | 'meting:Peuterbad' | 'verbruik' | 'verwarming'.
        this.versies = {};
    }

    /** ISO datumstring (JJJJ-MM-DD) van vandaag, in lokale tijd. */
    static vandaagIso() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    /** Schrijf de begindatum naar het datum-invoerveld in de pagina. */
    initDatumInput() {
        const el = document.getElementById('centraleDatum');
        if (el) {
            el.value = this.centraleDatum;
            // Datums in de toekomst hebben geen zin: begrens de kiezer op vandaag.
            el.max = this.centraleDatum;
        }
    }

    /**
     * (Her)bereken 'vandaag' en schrijf die naar het datumveld. Wordt bij elke
     * dashboard-activatie (login) aangeroepen, zodat de dagstaat standaard op de
     * huidige dag staat — ook na opnieuw inloggen zonder herladen of over middernacht
     * heen (#122).
     */
    zetDatumVandaag() {
        this.centraleDatum = AppState.vandaagIso();
        this.initDatumInput();
    }
}

// Node/Jest: exporteer de klasse zodat hij in jsdom-tests gebruikt kan worden.
// In de browser bestaat `module` niet en wordt dit genegeerd.
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AppState;
}
