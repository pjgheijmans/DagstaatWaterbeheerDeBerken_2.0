# End-to-end tests (Playwright)

Geautomatiseerde versies van de handmatige/demonstratie-procedures uit
`docs/TPS.md` (`ST-…`). Ze draaien **headless en onbemand** via Playwright — geen
Claude, MCP of browserextensie nodig.

## Dekking

Standaard mee in `npm run test:e2e`:

- **`st1-dagstaat.spec.ts`** — ST-1: meetwaarde opslaan + na herladen behouden, en
  het optimistische-concurrency-conflict (twee sessies, stale save → 409 + popup).
- **`st2-coordinator.spec.ts`** — ST-2: een via de Admin-API geprovisioned
  coördinator-account vult daggegevens in die na herladen bewaard blijven.
- **`st3-actie.spec.ts`** — ST-3: meting buiten de drempel roept een actie op die in
  Taken wordt afgevinkt.
- **`st4-limieten.spec.ts`** — ST-4: limiet wijzigen (autosave), persistentie na
  herladen, en "Standaardwaarden" herstellen (zelf-opruimend).
- **`st6-csv.spec.ts`** — ST-6: CSV-export en -import van dezelfde tabel (round-trip).
- **`st7-rbac.spec.ts`** — ST-7: zichtbare navigatie per rol matcht de API-guards
  (Administrator vs Waterbeheerder; verboden endpoint → 403).

Achter een vlag (standaard overgeslagen; draaien in CI met een wegwerp-DB):

- **`st8-db-reset.spec.ts`** — ST-8: volledige DB-reset met dubbele bevestiging →
  uitgelogd. **Destructief**; alleen met `E2E_DESTRUCTIVE=1`.
- **`st9-sessie-timeout.spec.ts`** — ST-9: sessie verloopt na inactiviteit. Traag
  (~70 s); alleen met `E2E_SLOW=1`.

**ST-5** (deploy-smoke op de gedeelde host) blijft handmatig.

## CI

`.github/workflows/e2e-tests.yml` start de Docker-stack (web + db), wacht tot de app
antwoordt en draait `npm run test:e2e` met `E2E_DESTRUCTIVE=1` en `E2E_SLOW=1` (de DB
is daar een wegwerp-exemplaar). Het Playwright-rapport wordt als artefact bewaard.

## Draaien

Vereist een **draaiende app** (de stack op `:8888`):

```bash
docker compose up -d                      # app + DB
npx playwright install chromium            # eenmalig: browser binary
npm run test:e2e                           # alle e2e-tests
npx playwright test st7-rbac.spec.ts       # één bestand
npx playwright show-report                 # het HTML-rapport van de laatste run
```

Andere doel-URL: `E2E_BASE_URL=https://… npm run test:e2e`.

## Let op

- De suite deelt één database en draait daarom serieel (`workers: 1`).
- Tests kiezen een **vaste dag binnen het seizoen** (bv. 2026-07-15), niet "vandaag" —
  zo hangen ze niet af van de systeemdatum of de seizoensklem.
- De dev-app is traag bij de eerste paginalaad (partials + ~20 JS-bestanden via de
  OneDrive-bind-mount); vandaar de ruime timeouts in `playwright.config.ts`.
- E2E-tests schrijven echte data naar de dev-DB (voor de gekozen testdagen) — draai
  ze niet tegen productie.
- Deze tests vullen de snelle unit-/integratiesuites (PHPUnit + Jest) aan, ze
  vervangen ze niet.
