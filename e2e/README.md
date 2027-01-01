# End-to-end tests (Playwright)

Geautomatiseerde versies van de handmatige/demonstratie-procedures uit
`docs/TPS.md` (`MP-…`). Ze draaien **headless en onbemand** via Playwright — geen
Claude, MCP of browserextensie nodig.

## Dekking

- **`mp1-dagstaat.spec.ts`** — MP-1: meetwaarde opslaan + na herladen behouden, en
  het optimistische-concurrency-conflict (twee sessies, stale save → 409 + popup).
- **`mp4-limieten.spec.ts`** — MP-4: limiet wijzigen (autosave), persistentie na
  herladen, en "Standaardwaarden" herstellen (zelf-opruimend).
- **`mp6-csv.spec.ts`** — MP-6: CSV-export en -import van dezelfde tabel (round-trip).
- **`mp7-rbac.spec.ts`** — MP-7: zichtbare navigatie per rol matcht de API-guards
  (Administrator vs Waterbeheerder; verboden endpoint → 403).

Nog te automatiseren: **MP-2** (coördinator — vereist een coördinator-testaccount),
**MP-3** (actie afhandelen — vereist nog de juiste meetwaarde-trigger), **MP-8**
(destructieve DB-reset, achter een vlag) en **MP-9** (sessie-time-out, traag). **MP-5**
(deploy-smoke op de gedeelde host) blijft handmatig.

## Draaien

Vereist een **draaiende app** (de stack op `:8888`):

```bash
docker compose up -d                      # app + DB
npx playwright install chromium            # eenmalig: browser binary
npm run test:e2e                           # alle e2e-tests
npx playwright test mp7-rbac.spec.ts       # één bestand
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
