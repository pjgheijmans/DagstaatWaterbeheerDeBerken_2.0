# Test Plan & Specification (TPS)

**Document ID:** TPS-DDZ-0.1
**Element:** Digitale Dagstaat Zwembad — full web application
**Version:** 0.1
**Status:** DRAFT
**Date:** 2026-06-29
**Author:** P. Heijmans
**Parent EPS:** EPS-DDZ-0.6
**Parent EDS:** EDS-DDZ-0.5

> This TPS specifies _how_ the requirements in the EPS are verified. It does **not**
> duplicate the automated tests — those are the executable specification and the live
> evidence (run in CI on every push). Instead it maps each requirement to its
> verification (an automated suite or a manual procedure §4) and spells out the
> **manual / demonstration** procedures that are not automated. Results of a given run
> are recorded separately in a TAR (Test Analysis Report), with CI as the ongoing
> record. Requirement IDs (AUTH-, GEN-, WB-, CO-, ACT-, LIM-, ADM-, TRD-, CFG-, KPP-)
> are defined in the EPS.

---

## Revision History

| Version | Date       | Author      | Description                                                                                          |
| ------- | ---------- | ----------- | ---------------------------------------------------------------------------------------------------- |
| 0.1     | 2026-06-29 | P. Heijmans | Initial test specification (PHP backend); references PHPUnit + Jest suites and the manual procedures |

---

## 1. Introduction

### 1.1 Purpose

Define the test approach, the test cases per requirement and the manual procedures,
so that verification is repeatable and traceable to the EPS.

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
| —       | `.github/workflows/` — CI definitions | current |

### 1.4 Conventions

- **Verification methods** (per EPS §8): **T** Test (automated), **D** Demonstration,
  **I** Inspection, **A** Analysis.
- **Test-case IDs:** `TC-<area>-<n>`. A TC is either **automated** (cites the test
  file that realises it) or **manual** (cites a procedure `MP-n` in §4).
- A requirement is **verified** when its automated TCs pass in CI and any manual TCs
  are executed and recorded (in the TAR).

---

## 2. Test approach & environment

### 2.1 Test levels

| Level                  | Tool                | Where                       | DB            |
| ---------------------- | ------------------- | --------------------------- | ------------- |
| Backend unit           | PHPUnit 9.6         | `backend/test/Unit/`        | none (mocked) |
| Backend integration    | PHPUnit 9.6 + MySQL | `backend/test/Integration/` | real MySQL 8  |
| Frontend unit/DOM      | Jest + jsdom (Node) | `test/unit/frontend/`       | none          |
| Manual / demonstration | Browser + host      | §4 procedures               | dev/staging   |

Each automated layer mocks the layer below (controller↔IService, service↔IRepository);
repositories are exercised against a real MySQL in the integration suite. Frontend DOM
flows run under jsdom via a browser-ignored `module.exports` guard.

### 2.2 How to run

```
# Backend (in the running container, or locally from backend/)
docker compose exec web composer test              # unit
docker compose exec web composer test:integration  # integration (needs MySQL)

# Frontend (repo root, Node)
npm test

# End-to-end (Playwright, vereist een draaiende app op :8888 — zie test/e2e/README.md)
npm run test:e2e
```

CI runs the unit/integration/frontend suites on every push/PR (`php-tests.yml`,
`frontend-tests.yml`). The Playwright E2E-suite (`test/e2e/`) automatiseert een deel van de
demonstratieprocedures (§4) en draait lokaal/handmatig; een CI-workflow die de stack
opstart volgt nog.

### 2.3 Test data & isolation

- Unit tests use in-memory mocks; no fixtures.
- Integration tests open their own transactions (no outer rollback) and clean up via
  the agreed markers: a far-future date (2099) and `itest_` / `ITest` prefixes
  (`IntegrationTestCase`).
- Manual procedures run on a disposable dev/staging DB (or `docker compose down -v`
  to reset).

---

## 3. Test cases (per requirement)

> **T** = automated test (file cited); **D/I** = manual procedure (`MP-n`, §4).
> Pass criterion for automated TCs: green in CI.

| TC-ID      | Req(s)                | Method | Verification                                                                                                                                    |
| ---------- | --------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-AUTH-01 | AUTH-001/002/004      | T      | `Unit/Controllers/AuthControllerTest`, `Unit/Services/AuthServiceTest`; login/logout/ingelogd + session                                         |
| TC-AUTH-02 | AUTH-003 (RBAC)       | T + D  | `RechtenMiddleware` via the controller tests (401/403); access matrix demo `MP-7`                                                               |
| TC-AUTH-03 | AUTH-005              | T      | `Unit/Support/WachtwoordTest` (bcrypt, verify, legacy upgrade); `Integration/GebruikersRepositoryTest` (hash on write)                          |
| TC-AUTH-04 | AUTH-006/007, CFG-001 | T + D  | `Unit/Controllers/ConfiguratieControllerTest` (validate 1–1440); `auth-sessie.dom.test`, `configuratie.dom.test`; idle demo `MP-9`              |
| TC-RBAC-05 | AUTH-003 (read-only)  | T      | `test/unit/frontend/leesmodus-knoppen.dom.test` — write-action buttons disabled without `schrijven`; `actualiseerLeesmodus` flips section fields to `readonly`/`disabled` (computed fields untouched) with the `.alleen-lezen` styling |
| TC-GEN-01  | GEN-001/002/005       | T + D  | `Integration/MetingenRepositoryTest` (date-keyed upserts); season/date scoping demo in `MP-1`                                                   |
| TC-GEN-02  | GEN-003/004           | T      | frontend save-flow + validation: `grotebaden.dom.test`, `peuterbad.dom.test`, `verbruik.dom.test`, `Unit/Validation/ValidatorTest`              |
| TC-GEN-03  | GEN-006 (author)      | T      | `Unit/Support/AuteurTest`; attribution asserted in repo/integration tests                                                                       |
| TC-GEN-04  | GEN-007 (concurrency) | T + D  | `Integration/OptimistischTest` (all conflict branches); frontend 409 round-trip; load→save→stale-save demo `MP-1`                               |
| TC-GEN-05  | GEN-008/009           | T      | completeness dots + version label: `volledigheid.dom.test`, `badge-volledigheid-coexistentie.dom.test`, `Unit/Controllers/VersieControllerTest` |
| TC-HIST-06 | GEN-006 (historie)    | T      | `Unit/Support/HistorieTest` — past-date edit right                                                                                              |
| TC-WB-01   | WB-001..004, WB-006   | T + D  | `Unit/Controllers/{Metingen,Verbruik}ControllerTest`, `Integration/MetingenRepositoryTest`; save & reload demo `MP-1`                           |
| TC-WB-02   | WB-005 (deltas)       | T      | `test/unit/frontend/verbruik.dom.test` (today − previous)                                                                                       |
| TC-WB-03   | WB-007 (visitors)     | T + D  | `Unit/Controllers/MetingenControllerTest` (bezoekers); cumulative-since-backwash demo `MP-2`                                                    |
| TC-WB-04   | WB-008 (logboek)      | T      | `Unit/Controllers/LogboekControllerTest`; add/cap/delete (`leesmodus-knoppen.dom.test` for the add button)                                      |
| TC-WB-05   | WB-009 (duty)         | T + D  | `Unit/Controllers/DienstControllerTest`; chip pre-fill demo `MP-1`                                                                              |
| TC-CO-01   | CO-001..004           | T + D  | `Unit/Controllers/CoordinatorenControllerTest`, `coordinatorBlok.dom.test`; rounds/checklist/daggegevens demo `MP-2`                            |
| TC-ACT-01  | ACT-001/005           | T      | `Unit/Services/TakenServiceTest`, `Integration/ActiesRepositoryTest` — every action type, per-bath thresholds, regeneration                     |
| TC-ACT-02  | ACT-002 (grouping)    | T      | `test/unit/frontend/taken.test` — backwash reasons folded per bath                                                                              |
| TC-ACT-03  | ACT-003/004           | T + D  | `Unit/Controllers/{Taken,Rondetaken}ControllerTest`; resolve/reopen + field/badge markers demo `MP-3`                                           |
| TC-ACT-04  | ACT-006 (texts)       | T + D  | `Unit/Controllers/ActieTekstenControllerTest`, `actieteksten.test`; placeholder preview demo                                                    |
| TC-LIM-01  | LIM-001/002/003       | T + D  | `Unit/Controllers/LimietenControllerTest`, `Integration/LimietenRepositoryTest`, `limieten.test`; edit/restore demo `MP-4`                      |
| TC-ADM-01  | ADM-001               | T + D  | `Unit/Controllers/GebruikersControllerTest`, `Integration/GebruikersRepositoryTest`; CRUD demo                                                  |
| TC-ADM-02  | ADM-002/003 (CSV)     | D      | semicolon CSV export/import — `MP-6`                                                                                                            |
| TC-ADM-03  | ADM-004 (reset)       | D + I  | double-confirm + forced logout — `MP-8`; `Unit/Controllers/DatabaseControllerTest` for the guards                                               |
| TC-ROL-01  | AUTH-003 (rollen)     | T      | `Unit/Controllers/RollenControllerTest`, `Integration/RollenRepositoryTest` — role/rights management                                            |
| TC-TRD-01  | TRD-001               | T + D  | `Unit/Controllers/TrendControllerTest` (waterbeheerder-only 403s); chart demo over a range                                                      |
| TC-KPP-01  | KPP-001               | D / A  | autosave round-trip < 1.5 s — `MP-1` (observe status)                                                                                           |
| TC-KPP-02  | KPP-002               | T      | covered by TC-ACT-01 (action raised/cleared on threshold save)                                                                                  |
| TC-KPP-03  | KPP-003               | T      | covered by TC-WB-02 (delta correctness)                                                                                                         |
| TC-KPP-04  | KPP-004 (durability)  | T + D  | integration save+reload; `MP-1`/`MP-2` reload-after-relogin                                                                                     |

---

## 4. Manual / demonstration procedures

Each procedure lists **preconditions → steps → expected result**. Record the outcome
(pass/fail + notes) in the TAR.

> **Geautomatiseerd (Playwright, `test/e2e/`)** — deze procedures draaien onbemand via
> `npm run test:e2e` (geen Claude/MCP nodig) en in CI (`e2e-tests.yml`, start de
> Docker-stack):
>
> - Standaard mee: **MP-1** (`mp1-dagstaat.spec.ts`, incl. concurrency-conflict),
>   **MP-2** (`mp2-coordinator.spec.ts`, coördinator via de Admin-API geprovisioned),
>   **MP-3** (`mp3-actie.spec.ts`), **MP-4** (`mp4-limieten.spec.ts`), **MP-6**
>   (`mp6-csv.spec.ts`), **MP-7** (`mp7-rbac.spec.ts`).
> - Achter een vlag (draait in CI met wegwerp-DB): **MP-8** (`mp8-db-reset.spec.ts`,
>   `E2E_DESTRUCTIVE=1`) en **MP-9** (`mp9-sessie-timeout.spec.ts`, `E2E_SLOW=1`).
> - Blijft handmatig: **MP-5** (deploy-smoke op de gedeelde host). Zie `test/e2e/README.md`.

### MP-1 — Daily water log happy path (EPS W1)

- **Pre:** logged in as Waterbeheerder; today's date selected.
- **Steps:** Waterbeheer → Diep/Ondiep → enter pH/chloor/temp/flow/filterdruk →
  observe inline validation and the autosave status reaching "opgeslagen" → open
  Verbruik and enter meters → open Peuterbad and repeat.
- **Expected:** values persist (reload the date → identical); per-meter daily
  consumption shows today − previous; out-of-limit values raise an action marker;
  autosave confirms within ~1.5 s (KPP-001). _(WB-001..006, GEN-001/003/004, ACT-001/004)_
- **Concurrency check (GEN-007):** open the same date in a second browser, save in
  one, then save the stale one → the stale save is rejected with a conflict message
  and reloads.

### MP-2 — Coordinator round (EPS W2)

- **Pre:** logged in as Coördinator; today's date.
- **Steps:** Coördinatoren → Metingen → "+ Nieuw blok toevoegen" → enter per-bath
  values (combined chlorine shown read-only) → check "Gebruikt" for Peuterbad →
  enter Daggegevens (air temp, visitors, visitors-since-backwash) → tick the checklist.
- **Expected:** block saves; combined-chlorine and "toddler pool used" rules evaluate
  (actions raised where applicable); deleting a block regenerates actions (ACT-005);
  data reloads identically. _(CO-001..004, ACT-001/005, WB-007)_

### MP-3 — Resolve an action (EPS W3)

- **Pre:** an open action exists (raise one via MP-1).
- **Steps:** Waterbeheer → Taken → review "Verplicht" grouped per bath with reasons →
  perform the work → tick to resolve → untick to reopen.
- **Expected:** resolving records name + time and clears the field/badge markers; a
  filter-backwash tick clears all folded `filter_spoelen_*` actions; a resolved
  required item stays in "Verplicht" (struck-through, reason kept). _(ACT-002/003/004)_

### MP-4 — Adjust limits (EPS W4)

- **Pre:** logged in as Administrator.
- **Steps:** Limieten → edit a min/max, an action threshold and a season date →
  observe autosave → "Standaardwaarden" → confirm.
- **Expected:** edits persist and immediately affect validation/action thresholds;
  restore repopulates the defaults. _(LIM-001/002)_

### MP-5 — Deployment smoke test (shared host)

- **Pre:** `backend/` (incl. `vendor/`), `frontend/` and `init.sql` uploaded; docroot
  → `backend/public/`; DB env set; `php bin/init-db.php` run once.
- **Steps:** open the site → log in with a seed account → load a date → save a value →
  reload.
- **Expected:** page assembles (HTML + `/js` + `/css`), login works, save persists.
  Confirms the host runs PHP 8.0 with `pdo_mysql` and `.htaccess` routing.

### MP-6 — CSV export / import (ADM-002/003)

- **Steps:** Database Beheer → export a table → open in EU-Excel (`;`-delimited) →
  import the file back into the matching table.
- **Expected:** export opens with correct columns; import round-trips without data
  loss (metingen tables map `bad_naam` → `bad_id`).

### MP-7 — Role-based access matrix (AUTH-003)

- **Steps:** log in as each role (Waterbeheerder / Coördinator / Administrator) and
  confirm the visible nav and allowed/denied actions:

| Area                             | Waterbeheerder | Coördinator | Administrator |
| -------------------------------- | -------------- | ----------- | ------------- |
| Waterbeheer                      | ✓              | —           | ✓             |
| Coördinatoren                    | ✓ (read of CO) | ✓           | ✓             |
| Trendanalyse                     | ✓              | —           | — (403)       |
| Limieten (read)                  | ✓              | ✓           | ✓             |
| Limieten (edit)                  | — (403)        | — (403)     | ✓             |
| Gebruikers/Database/Configuratie | —              | —           | ✓             |

- **Expected:** hidden nav matches the API guards; a forbidden API call returns 403.

### MP-8 — Full database reset (ADM-004)

- **Steps:** Database Beheer → danger zone → delete-all / recreate-with-defaults →
  pass the double confirmation.
- **Expected:** action requires two confirmations; on full reset the user is logged
  out; the DB returns to the seeded defaults.

### MP-9 — Session idle time-out (AUTH-006/007)

- **Pre:** set `sessie_timeout_minuten` to a small value in Configuratie.
- **Steps:** stay idle past the time-out → trigger any `/api` action.
- **Expected:** the request is rejected and the UI returns to the login screen with a
  persistent "session expired due to inactivity" message; activity before the time-out
  slides the expiry forward.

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

> EPS R-004 (browser-E2E) — **gesloten**: de demonstratieprocedures zijn nu
> geautomatiseerd met Playwright (`test/e2e/`, zie Appendix A §E2E en §4).

---

## Appendix A — Volledige test-inventaris

Alle geautomatiseerde tests, per suite. Samen dekken ze de functionaliteit uit de EPS
(zie de traceability in §3/§5). Draai ze via `python qualify.py` (alles) of
`python qualify.py --fast` (zonder de trage E2E).

### Backend — PHPUnit unit (`backend/test/Unit/`)

Controllers:

- `Controllers/ActieTekstenControllerTest` — actie-tekstsjablonen ophalen/opslaan/validatie.
- `Controllers/AuthControllerTest` — login / logout / ingelogd.
- `Controllers/ConfiguratieControllerTest` — configuratie ophalen/bijwerken + `/api/seizoen`.
- `Controllers/CoordinatorenControllerTest` — coördinator metingen/checklist/daggegevens/logboek.
- `Controllers/DatabaseControllerTest` — export/import/truncate/reset + guards.
- `Controllers/DienstControllerTest` — waterbeheer-dienst (wie op dienst).
- `Controllers/GebruikersControllerTest` — gebruikersbeheer (CRUD, rollen).
- `Controllers/LimietenControllerTest` — limieten ophalen/defaults/opslaan.
- `Controllers/LogboekControllerTest` — waterbeheer-logboek toevoegen/cap/verwijderen.
- `Controllers/MetingenControllerTest` — meetwaarden opslaan/laden, acties, bezoekers, gebonden chloor.
- `Controllers/RollenControllerTest` — rollen- en rechtenbeheer.
- `Controllers/RondetakenControllerTest` — rondetaken voltooien/heropenen.
- `Controllers/TakenControllerTest` — samengestelde takenlijst (acties + rondetaken).
- `Controllers/TrendControllerTest` — trend metingen/verbruik (waterbeheer-only, 403s).
- `Controllers/VerbruikControllerTest` — verbruik diep/ondiep + verwarmingssysteem.
- `Controllers/VersieControllerTest` — `/api/versie` (versie + commit).

Services:

- `Services/AuthServiceTest` — weergavenaam-tiebreak.
- `Services/ConfiguratieServiceTest` — seizoen/validatie/allowlist (#115).
- `Services/DatabaseServiceTest` — CSV-export/-import-logica (bad_naam↔bad_id).
- `Services/TakenServiceTest` — actie-generatie per drempelwaarde.

Support + validatie:

- `Support/AuteurTest` — auteur-/attributiebepaling.
- `Support/HistorieTest` — recht om dagen in het verleden te bewerken (`mag_historie`).
- `Support/WachtwoordTest` — bcrypt hash/verify + legacy-plaintext-upgrade.
- `Validation/ValidatorTest` — invoervalidatie (alle schema's).

### Backend — PHPUnit integratie (`backend/test/Integration/`, echte MySQL)

- `ActiesRepositoryTest` — actie-generatie per drempel + regeneratie.
- `DatabaseVoorbeelddataTest` — voorbeelddata-generatie + seed-defaults.
- `GebruikersRepositoryTest` — gebruikers-CRUD + hash-bij-opslaan.
- `LimietenRepositoryTest` — limieten upsert/defaults.
- `MetingenRepositoryTest` — date-keyed upserts.
- `OptimistischTest` — optimistische concurrency (alle 409-takken).
- `RollenRepositoryTest` — rollen/rechten-persistentie.

### Frontend — Jest + jsdom (`test/unit/frontend/`)

- `actieteksten.test` — actie-tekstenmodule.
- `api.dom.test` — API-module (fetch, sessie-afhandeling).
- `auth-login-velden.dom.test` — login-velden wissen (#106).
- `auth-sessie.dom.test` — afhandeling sessie-verloop.
- `badge-volledigheid-coexistentie.dom.test` — volledigheidsbadges naast actie-markers.
- `bezoekers-display.dom.test` — bezoekersweergave.
- `configuratie.dom.test` — configuratiescherm render/opslaan (incl. datum-type #115).
- `coordinatorBlok.dom.test` — coördinator-meetblok render.
- `datum-vandaag-na-login.dom.test` — datum standaard op vandaag na login (#122).
- `gebonden-chloor-zichtbaarheid.dom.test` — zichtbaarheid gebonden-chloorveld.
- `grotebaden.dom.test` — diep/ondiep meetwaarden-save-flow + validatie.
- `helpers.test` — pure helperfuncties.
- `laadmetingen-taken.dom.test` — `laadMetingen` + taken-veldmarkers.
- `leesmodus-knoppen.dom.test` — read-only modus zonder schrijfrecht.
- `limieten.test` — limieten GROEPEN/LABELS + normalisatie (seizoen verhuisd #115).
- `logboek-race.dom.test` — logboek-autosave race.
- `nav.test` — datumnavigatie + seizoensgrenzen uit configuratie (#115).
- `peuterbad.dom.test` — peuterbad meetwaarden-save-flow.
- `subtab-actie.dom.test` — subtab-wissel op het acties-scherm.
- `taken.test` — takengroepering (drempels per bad).
- `verbruik.dom.test` — verbruik-delta's (vandaag − vorige).
- `volledigheid.dom.test` — volledigheidsindicatoren.

### E2E — Playwright (`test/e2e/`, onbemand, geen Claude/MCP)

Automatiseren de demonstratieprocedures uit §4 (standaard mee, tenzij anders vermeld):

- `mp1-dagstaat.spec` — MP-1 (dagstaat + concurrency-conflict).
- `mp2-coordinator.spec` — MP-2 (coördinator, account via Admin-API geprovisioned).
- `mp3-actie.spec` — MP-3 (actie opgeroepen + afgevinkt).
- `mp4-limieten.spec` — MP-4 (limiet wijzigen + standaardwaarden).
- `mp6-csv.spec` — MP-6 (CSV-export/-import round-trip).
- `mp7-rbac.spec` — MP-7 (RBAC nav ↔ API-guards).
- `mp8-db-reset.spec` — MP-8 (DB-reset) — achter `E2E_DESTRUCTIVE=1`.
- `mp9-sessie-timeout.spec` — MP-9 (sessie-time-out) — achter `E2E_SLOW=1`.

> **MP-5** (deploy-smoke op de gedeelde host) blijft handmatig — het is een
> host/FTP-controle, geen app-UI-scenario.

---

_End of Document_
