# Test Plan & Specification (TPS)

**Document ID:** TPS-DDZ-0.2
**Element:** Digitale Dagstaat Zwembad — full web application
**Version:** 0.2
**Status:** DRAFT
**Date:** 2027-01-02
**Author:** P. Heijmans
**Parent EPS:** EPS-DDZ-0.6
**Parent EDS:** EDS-DDZ-0.5

> This TPS specifies _how_ the requirements in the EPS are verified. Chapter §3 maps each
> requirement to its test case(s); chapter §4 is the **detailed test specification** —
> every automated test, per suite, with what exactly it verifies. The tests themselves
> remain the executable specification and the live evidence (run in CI on every push);
> §4 mirrors them so the coverage is readable without opening the code. Results of a
> given run are recorded in a TAR (Test Analysis Report) — generate one with
> `python test/qualify.py`. Requirement IDs (AUTH-, GEN-, WB-, CO-, ACT-, LIM-, ADM-, TRD-,
> CFG-, KPP-) are defined in the EPS.

---

## Revision History

| Version | Date       | Author      | Description                                                                                                       |
| ------- | ---------- | ----------- | ---------------------------------------------------------------------------------------------------------------- |
| 0.1     | 2026-06-29 | P. Heijmans | Initial test specification (PHP backend); references PHPUnit + Jest suites and the manual procedures              |
| 0.2     | 2027-01-02 | P. Heijmans | Demonstratieprocedures geautomatiseerd (Playwright); §4 herschreven als volledige test-spec per suite; qualify/TAR |

---

## 1. Introduction

### 1.1 Purpose

Define the test approach and specify, per test, exactly what is verified, so that
verification is repeatable, complete and traceable to the EPS.

### 1.2 Scope

Covers functional verification of the API and UI behaviour, the data model, the
cross-cutting concerns (auth/RBAC, validation, optimistic concurrency, action
generation) and the key performance points (KPP). Out of scope: load/performance
testing beyond the KPP targets, security penetration testing, and accessibility
auditing (tracked as EPS risks).

### 1.3 Reference documents

| ID      | Title                                 | Version |
| ------- | ------------------------------------- | ------- |
| EPS-DDZ | Element Performance Specification     | 0.6     |
| EDS-DDZ | Element Design Specification          | 0.5     |
| —       | `backend/test/` — PHPUnit suites      | current |
| —       | `test/unit/frontend/` — Jest/jsdom    | current |
| —       | `test/e2e/` — Playwright E2E          | current |
| —       | `.github/workflows/` — CI definitions | current |

### 1.4 Conventions

- **Verification methods** (per EPS §8): **T** Test (automated), **D** Demonstration,
  **I** Inspection, **A** Analysis. Nagenoeg alles is nu **T**: de vroegere
  demonstratieprocedures (ST-1..ST-9) zijn geautomatiseerd als E2E-tests (§4.4). Alleen
  ST-5 (deploy-smoke op de gedeelde host) blijft een handmatige check (§5 van de EPS-risico's).
- **Test-case IDs:** `TC-<area>-<n>` (§3) verwijzen naar de requirement-dekking; de
  concrete tests staan per suite in §4.
- A requirement is **verified** when its automated tests pass (in CI / via `qualify.py`)
  and any remaining manual check is executed and recorded (in the TAR).

---

## 2. Test approach & environment

### 2.1 Test levels

| Level                      | Tool                | Where                       | DB            |
| -------------------------- | ------------------- | --------------------------- | ------------- |
| Backend unit               | PHPUnit 9.6         | `backend/test/Unit/`        | none (mocked) |
| Backend integration        | PHPUnit 9.6 + MySQL | `backend/test/Integration/` | real MySQL 8  |
| Frontend unit/DOM          | Jest + jsdom (Node) | `test/unit/frontend/`       | none          |
| System / end-to-end (E2E)  | Playwright (Node)   | `test/e2e/`                 | dev/CI (real) |

De onderste laag is het **systeemtestniveau**: de E2E-tests (§4.4) oefenen het volledig
geïntegreerde systeem via zijn echte externe interface (browser → Apache/PHP → MySQL,
niets gemockt) en dekken de EPS-workflows (W1–W4). De drie bovenste lagen zijn unit- en
integratieniveau.

Each automated layer mocks the layer below (controller↔IService, service↔IRepository);
repositories are exercised against a real MySQL in the integration suite. Frontend DOM
flows run under jsdom via a browser-ignored `module.exports` guard. The E2E suite drives
the real application (Apache + PHP + MySQL) through a headless browser.

### 2.2 How to run

Snel (na elke wijziging) en volledig (op aanvraag) via één script; de TAR wordt alleen
met `--tar` geschreven:

```
python test/qualify.py --fast   # backend-unit + integratie + frontend + ESLint (geen E2E)
python test/qualify.py          # bovenstaande + Playwright-E2E (geen TAR)
python test/qualify.py --tar    # volledige run + schrijft docs/tar/TAR-<datum>.md
```

Of per suite:

```
docker compose exec web composer test              # backend unit
docker compose exec web composer test:integration  # backend integration (needs MySQL)
npm test                                            # frontend (Jest + jsdom)
npm run test:e2e                                     # E2E (Playwright; app moet draaien op :8888)
```

CI draait alle suites op elke push/PR: `php-tests.yml` (PHPUnit), `frontend-tests.yml`
(Jest + ESLint) en `e2e-tests.yml` (start de Docker-stack en draait Playwright, incl.
de achter-een-vlag ST-8/ST-9).

### 2.3 Test data & isolation

- Unit tests use in-memory mocks; no fixtures.
- Integration tests open their own transactions (no outer rollback) and clean up via
  the agreed markers: a far-future date (2099) and `itest_` / `ITest` prefixes
  (`IntegrationTestCase`).
- E2E tests kiezen vaste dagen binnen het seizoen en schrijven echte data naar de
  dev/CI-database (nooit tegen productie). Het coördinator-testaccount wordt via de
  Admin-API aangemaakt.

---

## 3. Requirement coverage (EPS → test cases)

> **T** = automated test (suite cited); the concrete tests per suite are specified in §4.

| TC-ID      | Req(s)                | Method | Verification                                                                                                                                    |
| ---------- | --------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-AUTH-01 | AUTH-001/002/004      | T      | §4.1.1 AuthController, §4.1.2 AuthService; login/logout/ingelogd + session                                                                      |
| TC-AUTH-02 | AUTH-003 (RBAC)       | T      | §4.1.1 (401/403 op de controllers), §4.4 ST-7 (access-matrix E2E)                                                                               |
| TC-AUTH-03 | AUTH-005              | T      | §4.1.3 WachtwoordTest (bcrypt/verify/legacy), §4.2 GebruikersRepositoryTest (hash on write)                                                     |
| TC-AUTH-04 | AUTH-006/007, CFG-001 | T      | §4.1.1 ConfiguratieController + §4.1.2 ConfiguratieService (validatie), §4.3 auth-sessie/configuratie, §4.4 ST-9 (idle-timeout)                  |
| TC-RBAC-05 | AUTH-003 (read-only)  | T      | §4.3 leesmodus-knoppen (write-knoppen uit zonder schrijfrecht)                                                                                  |
| TC-GEN-01  | GEN-001/002/005       | T      | §4.2 MetingenRepositoryTest (date-keyed upserts), §4.4 ST-1                                                                                      |
| TC-GEN-02  | GEN-003/004           | T      | §4.3 grotebaden/peuterbad/verbruik + §4.1.4 ValidatorTest                                                                                        |
| TC-GEN-03  | GEN-006 (author)      | T      | §4.1.3 AuteurTest; attributie in repo-/integratietests                                                                                           |
| TC-GEN-04  | GEN-007 (concurrency) | T      | §4.2 OptimistischTest (alle 409-takken), §4.3 grotebaden (409 round-trip), §4.4 ST-1 (concurrency)                                               |
| TC-GEN-05  | GEN-008/009           | T      | §4.3 volledigheid/badge-coexistentie, §4.1.1 VersieController                                                                                    |
| TC-HIST-06 | GEN-006 (historie)    | T      | §4.1.3 HistorieTest; §4.1.1 (historie-403 op Metingen/Logboek/Rondetaken)                                                                        |
| TC-WB-01   | WB-001..004, WB-006   | T      | §4.1.1 Metingen/Verbruik-controllers, §4.2 MetingenRepositoryTest, §4.4 ST-1                                                                      |
| TC-WB-02   | WB-005 (deltas)       | T      | §4.3 verbruik/helpers (vandaag − vorige)                                                                                                         |
| TC-WB-03   | WB-007 (visitors)     | T      | §4.1.1 MetingenController (bezoekers), §4.3 bezoekers-display, §4.4 ST-2                                                                          |
| TC-WB-04   | WB-008 (logboek)      | T      | §4.1.1 LogboekController; §4.3 leesmodus (add-knop)                                                                                               |
| TC-WB-05   | WB-009 (duty)         | T      | §4.1.1 DienstController                                                                                                                           |
| TC-CO-01   | CO-001..004           | T      | §4.1.1 CoordinatorenController, §4.3 coordinatorBlok, §4.4 ST-2                                                                                   |
| TC-ACT-01  | ACT-001/005           | T      | §4.1.2 TakenService, §4.2 ActiesRepositoryTest (elk actietype + regeneratie)                                                                     |
| TC-ACT-02  | ACT-002 (grouping)    | T      | §4.3 taken/subtab-actie (gevouwen per bad)                                                                                                       |
| TC-ACT-03  | ACT-003/004           | T      | §4.1.1 Taken/RondetakenController, §4.4 ST-3 (resolve/reopen)                                                                                     |
| TC-ACT-04  | ACT-006 (texts)       | T      | §4.1.1 ActieTekstenController, §4.3 actieteksten (plaatshouders)                                                                                 |
| TC-LIM-01  | LIM-001/002/003       | T      | §4.1.1 LimietenController, §4.2 LimietenRepositoryTest, §4.3 limieten, §4.4 ST-4                                                                  |
| TC-ADM-01  | ADM-001               | T      | §4.1.1 GebruikersController, §4.2 GebruikersRepositoryTest                                                                                        |
| TC-ADM-02  | ADM-002/003 (CSV)     | T      | §4.1.1 DatabaseController (export/import), §4.1.2 DatabaseService, §4.4 ST-6                                                                      |
| TC-ADM-03  | ADM-004 (reset)       | T      | §4.1.1 DatabaseController (guards), §4.4 ST-8 (dubbele bevestiging + uitloggen)                                                                   |
| TC-ROL-01  | AUTH-003 (rollen)     | T      | §4.1.1 RollenController, §4.2 RollenRepositoryTest                                                                                                |
| TC-TRD-01  | TRD-001               | T      | §4.1.1 TrendController (waterbeheer-only 403s)                                                                                                    |
| TC-KPP-01  | KPP-001 (autosave)    | T      | §4.3 configuratie/grotebaden (debounce-autosave), §4.4 ST-1                                                                                       |
| TC-KPP-02  | KPP-002               | T      | gedekt door TC-ACT-01 (actie bij drempel-save)                                                                                                   |
| TC-KPP-03  | KPP-003               | T      | gedekt door TC-WB-02 (delta-correctheid)                                                                                                         |
| TC-KPP-04  | KPP-004 (durability)  | T      | §4.2 integratie save+reload; §4.4 ST-1/ST-2 (persistentie na herladen)                                                                           |

---

## 4. Detailed test specification

Dit hoofdstuk beschrijft per suite en per onderdeel wat élke geautomatiseerde test
controleert. Zo is de dekking leesbaar zonder de testcode te openen. De vier suites
volgen de testniveaus uit §2.1.

### 4.1 Backend unit (PHPUnit, `backend/test/Unit/`, zonder DB)

Deze tests isoleren de backend-lagen: controllers worden via de Slim-app aangeroepen met
een gemockte service (status-codes, RBAC-guards, validatie en JSON-vorm), services en
support-helpers worden rechtstreeks aangeroepen. Geen database nodig.

#### 4.1.1 Controllers

Per endpoint worden de HTTP-status, de rechtencontrole (401 niet ingelogd / 403 zonder
recht), de invoervalidatie (400) en de JSON-uitvoer gecontroleerd met een gemockte service.

- **AuthController** (`AuthControllerTest`)
  - Login met juiste gegevens geeft 200 en zet de sessie.
  - Login met verkeerde gegevens geeft 401.
  - Login met ontbrekende velden geeft 400 (validatie).
  - `/api/ingelogd` geeft `false` vóór en `true` ná login.
  - Logout beëindigt de sessie.
- **ConfiguratieController** (`ConfiguratieControllerTest`)
  - Ophalen van alle configuratie (beheer, lezen).
  - `/api/seizoen` geeft de seizoensgrenzen (voor elke ingelogde gebruiker).
  - Bijwerken van een instelling (beheer, schrijven).
  - Onbekende configuratiesleutel geeft een 404 door.
- **MetingenController** (`MetingenControllerTest`)
  - Ophalen van meetwaarden vereist waterbeheer-leesrecht.
  - Ophalen van meetwaarden voor een datum.
  - Opslaan van een meting geeft de versie-meta terug.
  - Opslaan voor een datum in het verleden geeft 403 zonder historie-recht.
  - Opslaan met ongeldige invoer geeft 400.
  - Een actie afhandelen (resolve).
- **CoordinatorenController** (`CoordinatorenControllerTest`)
  - Een blok verwijderen vereist datum én tijdstip.
  - Logboek opslaan geeft id en auteur terug.
  - Een meting opslaan vereist coördinator-schrijfrecht.
- **VerbruikController** (`VerbruikControllerTest`)
  - Verbruik ophalen.
  - Verbruik opslaan geeft de versie-meta terug.
- **DienstController** (`DienstControllerTest`)
  - Dienst ophalen mag elke ingelogde gebruiker.
  - Lijst van waterbeheerders ophalen.
  - Dienst opslaan vereist waterbeheer-schrijfrecht.
- **LogboekController** (`LogboekControllerTest`)
  - Opslaan geeft id en auteur terug.
  - Opslaan voor een verleden datum geeft 403 (historie).
- **TakenController** (`TakenControllerTest`)
  - De samengestelde takenlijst (acties + rondetaken) ophalen.
- **RondetakenController** (`RondetakenControllerTest`)
  - Een rondetaak voltooien.
  - Voltooien voor een verleden datum geeft 403 (historie).
- **LimietenController** (`LimietenControllerTest`)
  - Ophalen vereist login.
  - De actieve limieten zijn leesbaar voor elke ingelogde gebruiker.
  - Opslaan vereist beheer-schrijfrecht.
  - Opslaan met beheerrecht bewaart de waarde.
  - Ongeldige invoer geeft 400.
- **ActieTekstenController** (`ActieTekstenControllerTest`)
  - Alle sjablonen ophalen.
  - Sjablonen opslaan.
  - Ongeldige invoer geeft 400.
- **GebruikersController** (`GebruikersControllerTest`)
  - Ophalen vereist beheer-leesrecht.
  - Alle gebruikers ophalen.
  - Een gebruiker aanmaken.
  - Aanmaken met ongeldige invoer geeft 400.
  - Een gebruiker verwijderen.
- **RollenController** (`RollenControllerTest`)
  - Alle rollen ophalen.
  - Een rol aanmaken / bijwerken.
  - Aanmaken vereist beheer-schrijfrecht.
- **TrendController** (`TrendControllerTest`)
  - Trend-metingen ophalen.
  - Trend vereist waterbeheer-leesrecht (anders 403).
- **DatabaseController** (`DatabaseControllerTest`)
  - Truncate met een ongeldige tabelnaam geeft 400; met een geldige tabel slaagt.
  - Export van een lege tabel geeft 404; export van een gevulde tabel geeft CSV.
  - Voorbeelddata bepaalt het bereik server-side en vereist schrijfrecht.
- **VersieController** (`VersieControllerTest`)
  - `/api/versie` is publiek (zonder login).

#### 4.1.2 Services (bedrijfslogica)

- **AuthService** (`AuthServiceTest`)
  - Null bij verkeerde inloggegevens.
  - Weergavenaam: unieke voornaam blijft de voornaam.
  - Weergavenaam: dubbele voornaam krijgt een initiaal.
  - Weergavenaam: botsende initiaal krijgt de volledige achternaam.
- **ConfiguratieService** (`ConfiguratieServiceTest`) — #115
  - Seizoen valt terug op de defaults als er niets is opgeslagen.
  - Seizoen leest opgeslagen waarden.
  - Een geldige seizoensdatum wordt geaccepteerd.
  - Een verkeerd datumformaat wordt geweigerd (400).
  - Een ongeldige kalenderdatum (bv. 30-02) wordt geweigerd (400).
  - Een onbekende sleutel geeft 404.
- **DatabaseService** (`DatabaseServiceTest`)
  - Het legen van `gebruikers` herstelt de standaardgebruikers.
  - Het legen van een andere tabel herstelt géén gebruikers.
  - "Alles wissen" herstelt de standaardgebruikers.
- **TakenService** (`TakenServiceTest`) — actie-/takencategorisatie
  - Een normale rondetaak zonder alarm is categorie "overig".
  - Een kritieke rondetaak is "belangrijk".
  - Een filter-rondetaak neemt het filter-spoelen-alarm over.
  - Een overige actie wordt een los alarm-item.
  - Een verwarmingsservice is een algemeen alarm.

#### 4.1.3 Support-helpers

- **AuteurTest** — auteurbepaling: volledige naam, alleen voornaam, terugval op inlognaam,
  terugval op gebruikersnaam.
- **HistorieTest** — recht om te bewerken: vandaag/toekomst mag altijd; het verleden
  vereist het historie-recht; `magHistorie`-check; vandaag (Amsterdam) in ISO-formaat.
- **WachtwoordTest** — bcrypt: een hash is verifieerbaar; een hash wordt herkend; legacy
  plaintext wordt geaccepteerd (en opgewaardeerd); verifiëren met lege opslag is `false`.

#### 4.1.4 Validatie (`ValidatorTest`)

Controleert alle invoerschema's: login (geldig / verplichte velden); meting (laat extra
velden staan, datumformaat, bad-naam verplicht, datum niet in de toekomst, vandaag
toegestaan); logboek (geldig, tijdstip verplicht, tekst max. 500 tekens); limiet (geldig
+ getalnormalisatie, parameter en getal verplicht); rol-update (geldig, ongeldig niveau
geweigerd); gebruiker (create eist wachtwoord, update mag leeg wachtwoord, rol-ids moeten
getallen zijn); configuratie (waarde verplicht).

### 4.2 Backend integration (PHPUnit + echte MySQL, `backend/test/Integration/`)

Deze tests draaien tegen een echte MySQL 8 en verifiëren de repositories en de
database-gedreven logica (upserts, seed-defaults, optimistische concurrency). Ze ruimen
zichzelf op via de afgesproken markers (datum 2099 / `itest_`-prefixes).

- **ActiesRepositoryTest** — actie-generatie: een actie wordt aangemaakt en weer
  verwijderd bij een gewijzigde meting; resolve/unresolve; een verwarmingsservice-actie
  wordt gegenereerd; niet-gecontroleerde verwarmingsonderdelen worden genegeerd.
- **MetingenRepositoryTest** — `getBadId` (en 400 bij een onbekend bad); opslaan+ophalen
  voor een groot bad; opslaan voor het peuterbad. Date-keyed upserts.
- **LimietenRepositoryTest** — opslaan en ophalen als float-map; opslaan is een upsert;
  `getDefaults` + `seedDefaults`.
- **GebruikersRepositoryTest** — aanmaken + `findByLogin` geeft de effectieve rechten;
  verkeerd wachtwoord; `getAll` bevat rol-ids en het recht; update en verwijderen.
- **RollenRepositoryTest** — aanmaken geeft de complete rechtenmatrix; update zet naam,
  historie-recht en rechten; verwijderen.
- **OptimistischTest** — optimistische concurrency: insert/update en een stale conflict;
  een verwachte versie op een ontbrekend record is óók een conflict (alle 409-takken).
- **DatabaseVoorbeelddataTest** — voorbeelddata wordt voor elke dag in het bereik
  gegenereerd en is herhaalbaar zonder duplicaten.

### 4.3 Frontend unit & DOM (Jest + jsdom, `test/unit/frontend/`)

Deze tests laden de vanilla-JS-modules (`frontend/js/*.js`) in jsdom en controleren pure
helpers én het DOM-gedrag (render, autosave, markeringen) zonder echte backend — API-calls
worden gemockt. Gegroepeerd per thema.

- **Auth & sessie**
  - `auth-login-velden.dom.test` — uitloggen wist inlognaam én wachtwoord; een foute login
    behoudt de inlognaam en wist alleen het wachtwoord; bij sessie-verloop worden de velden
    geleegd maar blijft de uitleg staan (#106).
  - `auth-sessie.dom.test` — een 401 op een gewone call brengt terug naar login met
    blijvende uitleg; een 401 op de login-call zelf niet; een 200 verandert niets;
    `sessieVerlopen` is idempotent; de ApiClient crasht niet zonder app-referentie.
  - `datum-vandaag-na-login.dom.test` — `zetDatumVandaag` overschrijft een oude datum met
    vandaag en begrenst max; crasht niet zonder datumveld; inloggen zet de datum op vandaag (#122).
- **Dagstaat: opslaan & volledigheid (grote baden + peuterbad)**
  - `grotebaden.dom.test` — autosave waarschuwt niet meer over onvolledige velden; ververst
    na opslaan de veld-indicatoren én tab-badges; Verbruik/Verwarming opslaan waarschuwt niet;
    optimistische concurrency (versie meesturen, 409 → `behandelConflict`).
  - `peuterbad.dom.test` — lege velden worden als `null` opgeslagen (#1); autosave markeert
    passief i.p.v. te waarschuwen (#2); peuterbad-verbruik (vandaag − vorige dag).
  - `volledigheid.dom.test` — volledigheids-bolletjes op subtabs en pagina-tabs in alle
    combinaties (leeg/volledig, per subtab, verwarming gecontroleerd, kathodische velden,
    0 telt als ingevuld, idempotent, andere pagina-tab uit gecachte data).
  - `badge-volledigheid-coexistentie.dom.test` — actie-badge en volledigheids-markering
    blijven naast elkaar bestaan, ongeacht de volgorde van updaten.
  - `gebonden-chloor-zichtbaarheid.dom.test` — het gebonden-chloorblok verschijnt alleen bij
    een relevante actie (Diep/Ondiep of Peuterbad) en gaat veilig om met niet-array input.
- **Verbruik**
  - `helpers.test` — `berekenVerbruik` (verschil van twee standen, negatief, ontbrekende
    vorige = 0, afronding); `verbruikOnvolledig`; `peuterbadOnvolledig` /
    `meetwaardenOnvolledig` (welke velden tellen mee; 0 telt als ingevuld — #2-fix).
  - `verbruik.dom.test` — verbruik-cellen vullen met het verschil t.o.v. de vorige dag;
    verwarmings-status als drietoestand OK/Niet OK/niets; `verwarmingOnvolledig` /
    `verwarmingHeeftProbleem`.
  - `bezoekers-display.dom.test` — ontbrekende bezoekerswaarde toont een em-dash; 0 en echte
    waarden blijven staan.
- **Taken & acties**
  - `taken.test` — categorie-tint (rood/amber/geen) per categorie.
  - `subtab-actie.dom.test` — een subtabknop krijgt ⚠ bij een open actie op een veld in die
    subtab; opgeloste acties tellen niet; de markering verdwijnt bij herladen en blijft naast
    de veld-indicator bestaan.
  - `laadmetingen-taken.dom.test` — bij datumnavigatie wordt de Taken-inhoud herladen (niet
    alleen de badge) op de juiste combinatie van pagina/subtab.
  - `actieteksten.test` — plaatshouders invullen (bekende/onbekende/zonder); voorbeeld
    renderen; groepsindeling peuterbad vs. Diep/Ondiep/algemeen.
- **Coördinator**
  - `coordinatorBlok.dom.test` — per bad de juiste payload bouwen en posten; `bad_gebruikt`
    en `bodem_zichtbaar` volgen de vinkjes; `false` als het blok niet bestaat.
- **Limieten, configuratie, navigatie, leesmodus, diversen**
  - `limieten.test` — normalisatie van hernoemde parameters; consistentie GROEPEN/LABELS;
    actie-drempels in DREMPEL_GROEPEN; geen seizoensparameters meer (#115).
  - `configuratie.dom.test` — autosave zonder knop: render, opslaan na 1,2 s, debounce,
    foutmelding bij weigering.
  - `nav.test` — seizoensgrenzen uit `state.seizoen`; datum begrenzen binnen het seizoen;
    ongemoeid laten zonder grenzen (#115).
  - `leesmodus-knoppen.dom.test` — geen meetblok/tekstblok toevoegen zonder schrijfrecht;
    `actualiseerLeesmodus` zet velden read-only zonder recht en draait dat terug mét recht.
  - `logboek-race.dom.test` — de logboekpagina tekent geen meetwaardentabel; een verouderde
    `laadMetingen`-respons rendert niet.
  - `api.dom.test` — `parseNumberValue`: null bij onbekend/leeg veld, geheel getal, komma→punt,
    0 als 0, null bij niet-numeriek, negatieve waarden (kern van de peuterbad-opslagfix).

### 4.4 System / end-to-end (Playwright, `test/e2e/`) — geautomatiseerde scenario's

Dit is het **systeemtestniveau**: de tests oefenen het volledig geïntegreerde systeem
via de echte UI + HTTP-API + database. Het waren de handmatige demonstratieprocedures
(ST-1..ST-9); ze draaien nu **onbemand** via Playwright tegen de echte applicatie
(headless browser), zonder Claude/MCP. Elk
scenario beschrijft de rol, de handelingen en wat geverifieerd wordt. ST-8 en ST-9 staan
standaard uit (te traag/destructief) en draaien met `E2E_DESTRUCTIVE=1` resp. `E2E_SLOW=1`
(o.a. in CI, met een wegwerp-DB).

- **ST-1 — Dagstaat waterbeheer** (`st1-dagstaat.spec`, EPS W1)
  - Een meetwaarde opslaan en na herladen terugvinden (persistentie).
  - Gelijktijdige bewerking vanuit twee sessies geeft een optimistisch-concurrency-conflict
    (409 + conflictpopup).
- **ST-2 — Coördinator** (`st2-coordinator.spec`, EPS W2)
  - Een via de Admin-API geprovisioned coördinator vult de daggegevens (luchttemperatuur +
    bezoekers) van vandaag in; die blijven na herladen bewaard.
- **ST-3 — Actie afhandelen** (`st3-actie.spec`, EPS W3)
  - Een meting onder de actie-drempel (lage flow) roept een verplichte taak op, die in Taken
    wordt afgevinkt (resolve).
- **ST-4 — Limieten** (`st4-limieten.spec`, EPS W4)
  - Een limiet wijzigen (autosave) en daarna "Standaardwaarden" herstellen; persistentie via
    `/api/limieten` geverifieerd.
- **ST-6 — CSV export/import** (`st6-csv.spec`, ADM-002/003)
  - Een tabel exporteren en hetzelfde bestand weer importeren (round-trip).
- **ST-7 — RBAC** (`st7-rbac.spec`, AUTH-003)
  - Administrator: beheer-navigatie zichtbaar, geen dagstaat; trend-endpoint → 403.
  - Waterbeheerder: dagstaat-navigatie zichtbaar, geen beheer; configuratie-endpoint → 403.
- **ST-8 — Volledige database-reset** (`st8-db-reset.spec`, ADM-004) — `E2E_DESTRUCTIVE=1`
  - Een nieuwe database aanmaken met dubbele bevestiging logt de gebruiker uit.
- **ST-9 — Sessie-time-out** (`st9-sessie-timeout.spec`, AUTH-006/007) — `E2E_SLOW=1`
  - Na inactiviteit langer dan de ingestelde time-out verloopt de sessie en verschijnt het
    loginscherm.

---

## 5. Traceability summary (EPS → TC)

| EPS block | Requirements | Test case(s)                          |
| --------- | ------------ | ------------------------------------- |
| AUTH      | 001..007     | TC-AUTH-01..04, TC-RBAC-05, TC-ROL-01 |
| CFG       | 001/002      | TC-AUTH-04                            |
| GEN       | 001..009     | TC-GEN-01..05, TC-HIST-06             |
| WB        | 001..009     | TC-WB-01..05                          |
| CO        | 001..004     | TC-CO-01                              |
| ACT       | 001..006     | TC-ACT-01..04                         |
| LIM       | 001..003     | TC-LIM-01                             |
| ADM       | 001..004     | TC-ADM-01..03                         |
| TRD       | 001          | TC-TRD-01                             |
| KPP       | 001..004     | TC-KPP-01..04                         |

> EPS R-004 (browser-E2E) — **gesloten**: de demonstratieprocedures ST-1..ST-9 zijn
> geautomatiseerd met Playwright (§4.4). Alleen ST-5 (deploy-smoke op de gedeelde host)
> blijft een handmatige check.

---

_End of Document_
