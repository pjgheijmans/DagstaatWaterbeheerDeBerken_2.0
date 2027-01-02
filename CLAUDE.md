# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Full-stack pool management web app ("Digitale Dagstaat Zwembad") — **PHP 8.0 backend (Slim 4 + PHP-DI)** in `backend/`, vanilla JS (ES6 classes) frontend, MySQL 8 database, all containerised with Docker. Code and comments are in Dutch.

> The backend was ported from TypeScript/Express to PHP so the app can run on shared Apache + MySQL hosting (PHP 8.0, `pdo_mysql`). The HTTP API and JSON shapes are unchanged, so `frontend/js/*.js` works against it as-is. The pre-port TypeScript backend is tagged `pre-php-migration` if you ever need it.

## Reference docs (`docs/`)

Living specification + architecture notes, kept in sync with the PHP backend:

- **`docs/EPS.md`** — Element Performance Specification (the requirements: functional + non-functional, grouped per role; Appendix A is the per-field input-value catalogue).
- **`docs/EDS.md`** — Element Design Specification (how the design meets the EPS: design decisions `DD-…`, interfaces, data model, deployment, test strategy, traceability).
- **`docs/TPS.md`** — Test Plan & Specification (test cases `TC-…` per requirement, referencing the automated suites, plus the manual/Demonstration procedures `ST-…`). Doesn't duplicate the test code — CI is the live evidence.
- **`docs/TAR.md`** — Test Analysis Report **template**: copy + fill per milestone (release/hand-over) to record a dated snapshot of TPS execution (suite counts + CI run, `ST-…` outcomes, anomalies, sign-off). Not a living doc — CI is the ongoing record.
- **`docs/architecture.md`** + **`docs/architecture/{backend,frontend,flows,database,testing}.md`** — architecture overview with Mermaid diagrams (request lifecycle, layering, ER diagram, sequence flows).

Update these when you change behaviour, the HTTP API, the schema or the stack (bump the version + revision-history row in EPS/EDS). The Mermaid blocks render on GitHub — keep them valid; in prose, avoid a mid-sentence `+`/`-` that can wrap to a line start (Prettier turns it into a list bullet).

## Dev commands

**Docker (preferred)** — the `web` service runs Apache + mod_php (built from `backend/`); the `db` service runs MySQL 8:

```
docker compose up -d              # start full stack (app on :8888, DB on :3306)
docker compose restart web        # apply config/Dockerfile changes (code is mounted, so most edits are live)
docker compose down               # stop
docker compose down -v && docker compose up -d   # full reset — wipes DB
docker logs -f zwembad_web        # stream app logs
docker exec -it zwembad_db mysql -u root -pgeheim_wachtwoord zwembad_status  # DB shell
```

On first start the `web` container runs `composer install` (when `vendor/autoload.php` is missing) and `php bin/init-db.php` to provision the schema.

**Performance — `vendor/` volume + opcache**: `vendor/` is a named volume (`vendor_data`, container-ext4), **not** on the bind-mount. Serving the ~1300 dependency files per request off the OneDrive bind-mount cost seconds of bootstrap per request; on the volume it's milliseconds. `opcache` is enabled (`backend/docker/opcache.ini`, `validate_timestamps=1`/`revalidate_freq=2` so live edits still reload). Consequences:
- The install-guard checks `vendor/autoload.php`, not the `vendor/` dir (the volume mount-point always exists), so don't revert it.
- `docker compose down -v` wipes `vendor_data` too → next `up` reinstalls it. Reinstall just deps: `docker volume rm dagstaatwaterbeheerdebercken_vendor_data`.
- Install extracts onto the fast volume, so the old 300 s Composer process-timeout problem is largely gone; if it ever half-installs, finish with `docker compose exec -e COMPOSER_PROCESS_TIMEOUT=0 web composer install`.

**Local (no Docker; requires a reachable MySQL with `init.sql` loaded):**

```
cd backend
composer install
DB_HOST=127.0.0.1 DB_USER=root DB_PASSWORD=geheim_wachtwoord DB_NAME=zwembad_status \
  php -S localhost:8888 -t public
```

Note: the PHP built-in server short-circuits requests for known extensions (`.js`/`.css`/…) and never hits Slim, so `/js/*.js` 404s there. That's a built-in-server limitation, not an app bug — on Apache `.htaccess` routes those to `FrontendController::serveAsset`. See `backend/README.md` for the workaround.

## Function tracing (opt-in, dev only)

Both layers can log every function call with its input arguments and return value. **Off by default** (no overhead); turn it on only while debugging.

- **Backend — Xdebug function trace.** Xdebug 3.3 is baked into the image (`backend/docker/xdebug.ini`, `xdebug.mode=off`). Enable per run without editing files: `TRACE=1 docker compose up -d web` (the CMD translates `TRACE=1` → `XDEBUG_MODE=trace` and prepares a writable `backend/logs/xdebug/`). One human-readable `.xt` trace file per request lands there (args shown as `func($a = 2)`, returns as `>=> 5`); traces are `.gitignore`d. Turn off again with `docker compose up -d web` (default `TRACE=0`). Note: Xdebug segfaults if it can't open the trace dir, hence the CMD's `chmod 777` on the bind-mounted `logs/xdebug`.
- **Frontend — `frontend/js/tracer.js`.** Wraps every `app.*` module method and logs `→ module.method(args)` / `← … => return` (async-aware) to the browser console. Enable via the **Configuratie (admin) page → "Functietracing" checkbox** (sets `localStorage.trace` and reloads), or directly via `?trace=1` in the URL (persists in `localStorage`; `?trace=0` clears) / `localStorage.trace='1'`. Loaded just before `app.js` and installed in `app.js` right after the container is built, so startup calls are traced too.

## Architecture

### Backend (PHP 8.0, `backend/`)

- **OO with DI**: every domain has a repository interface (`src/Repositories/I*.php`), a PDO implementation (`src/Repositories/*Repository.php`), a service interface + implementation (`src/Services/I*Service.php` + `*Service.php`), and a controller (`src/Controllers/*Controller.php`). Add new domains by following this pattern.
- **DI container**: PHP-DI bindings live in `config/dependencies.php`; routes are registered in `config/routes.php`; runtime settings (incl. DB env-vars) in `config/settings.php`. The app is bootstrapped from `public/index.php`.
- **PDO per request**: there is no connection pool — each request opens its own PDO connection (shared-hosting reality).
- **DB init**: `init.sql` is applied via `runInitSql()` (per-statement, with try/catch) — idempotent. Provision it with `php bin/init-db.php`, **not** `mysql < init.sql` (see gotcha). Schema changes go in `init.sql` only; there is no migrations tool.
- **Frontend delivery**: `FrontendController` assembles HTML partials from `frontend/partials/` into a single page at runtime and serves `/js`, `/css`, `/images` from the frontend folder — no build step. It is public (no auth).
- **Errors**: throw `new AppError($message, $httpStatus)` for known HTTP errors; `src/Errors/JsonErrorHandler.php` turns them into JSON responses with the right status.
- **Validation**: `src/Validation/Validator.php` (the equivalent of the old Zod schemas).
- **Support helpers** (`src/Support/`): `Optimistisch` (version-checked upsert → 409 conflict), `Historie` (history-edit permission check), `Wachtwoord` (bcrypt), `Frontend` (partial assembly/asset paths), `Auteur`, `Json`.
- **RBAC**: `src/Middleware/AuthMiddleware.php` (401 when not logged in) + `RechtenMiddleware($domein, 'lezen'|'schrijven')` (403 without the right) sit on the routes.

### Frontend (vanilla JS ES6 classes, `frontend/js/`)

- **Application container**: `app.js` creates one `Application` instance that holds all module singletons (`app.state`, `app.api`, `app.ui`, `app.metingen`, …).
- **Dependency injection**: each module class receives `app` as its constructor argument and calls other modules via `this.app.moduleName.methode()`.
- **Global functions**: only the ~25 functions needed by HTML `onclick` handlers are exposed on `window.*` (defined at the bottom of `app.js`). All other cross-module calls go through `this.app`.
- **No bundler**: scripts are loaded sequentially via `<script>` tags; no build step.
- **Autosave**: 1.2 s debounce in `OpslaanModule`. Do not add direct `change` listeners that bypass it.

## Code style

- Class, method, and variable names are in Dutch (e.g. `laadMetingen()`, `opslaan()`).
- **PHP 8.0 only**: the code avoids 8.1-only syntax (no `readonly` promoted properties, no string-keyed array unpacking) so it runs on the PHP 8.0 host. Do not introduce 8.1+ features.
- Backend: PSR-4 under `Zwembad\` (see `composer.json` autoload), constructor injection, typed properties/params.
- Frontend: private helpers use the `_` prefix; static lookup tables use `static get`; JSDoc on public methods; decimal input normalises `,` → `.` (keep this in any new input handling).
- Frontend has Prettier + ESLint configured (`npm run format`, `npm run lint`); the backend has no formatter — keep style consistent manually.

## Non-obvious gotchas

- **CSV export**: semicolon-delimited (`;`) for EU Excel compatibility.
- **Sessions**: native `$_SESSION` via `src/Middleware/SessionMiddleware.php`, started **only on `/api` paths** — the public page and assets open no DB connection. It enforces a sliding idle timeout (`sessie_timeout_minuten` from config); on expiry the session is cleared (next `AuthMiddleware` → 401 → frontend shows "sessie verlopen"). The middleware gets the **container** injected (not the service) so the config/PDO chain is built lazily, per `/api` request only. There is no `SESSION_SECRET` (that was a Node concern).
- **Passwords**: bcrypt (`PASSWORD_DEFAULT`) via `src/Support/Wachtwoord.php` — Argon2 isn't guaranteed on shared hosting. `Wachtwoord::verifieer()` upgrades legacy plaintext on login; the seed accounts in `init.sql` are plaintext until first login. That plaintext branch may be removed once all accounts are hashed.
- **Action generation**: fire-and-forget after a measurement save (`ActiesRepository`) — no transactional guarantee between the save and the generated action.
- **Coordinator visitor count**: cumulative since the last resolved `filter_spoelen_spoelbeurt` action.
- **Logboek length cap**: free-text logboek entries are hard-capped at **500 characters** on both layers — the textarea `maxlength` (`frontend/js/logboek.js`) and the server-side `Validator::LOGBOEK_MAX_TEKEN` (`src/Validation/Validator.php`, shared by the Waterbeheer and Coördinator logs; over-length input → 400). Keep the two in sync if you change the limit; the column itself stays `TEXT`.
- **init.sql + `bin/init-db.php`**: the per-column migrations use a plain `ALTER TABLE … ADD COLUMN`/`DROP COLUMN` (no `IF [NOT] EXISTS` — that's MariaDB syntax and a hard error on MySQL 8). The mysql client aborts on the resulting `Duplicate column`/`Can't DROP` errors, so **`mysql < init.sql` does not work** — always provision via `php bin/init-db.php`, whose `runInitSql()` wraps each statement in try/catch (warnings are non-fatal by design). Do **not** re-add `IF NOT EXISTS`.

## Git workflow

Feature branches → PR → merge to `master`. Branch names should describe the feature or fix.

## Deployment

Production is **shared Apache + MySQL hosting** (`waterbeheer.debercken.nl`, PHP 8.0, no Docker, no SSH — FTP only). Full reference: **`docs/deployment.md`**; the tooling lives in **`deploy/`** (`deploy/README.md`).

**One-command publish** — `deploy/publish.py` (Python stdlib only) does the whole thing: build `dist/site-upload.zip` (via `deploy/build-payload.py`) → FTP-upload the zip + `unzip.php` → call `unzip.php?token=…` over HTTPS so PHP's `ZipArchive` extracts it into the web-root → clean up the helpers.

```
python deploy/publish.py              # build + upload + extract + cleanup
python deploy/publish.py --skip-build # reuse existing dist/site-upload.zip
python deploy/publish.py --init       # also run init-web.php (first deploy only: empty DB → schema + seed accounts)
python deploy/publish.py --dry-run    # print the plan; connect/upload nothing
python deploy/publish.py --no-cleanup # leave unzip.php + zip on the server
```

- **Config**: FTP credentials + options live in `deploy/publish.config.ini` (gitignored; copy from `publish.config.ini.example`). The run-token is generated per run and injected into both the uploaded `unzip.php`/`init-web.php` and the call URL — no fixed secret needed.
- **`vendor/` must be prebuilt** before a publish (the host has no Composer): `cd backend && composer install --no-dev --optimize-autoloader` (or copy it out of the `web` container — see `docs/deployment.md`). `build-payload.py` aborts if `backend/vendor/autoload.php` is missing.
- **Host quirks** (each a config toggle, all currently set in the real config): `tls_verify = false` (self-signed FTPS cert), `data_tls = false` (host resets the encrypted data channel on larger uploads → PROT C, so login stays encrypted but file bytes go clear), `https_verify = false` (site cert chain doesn't verify from Python). The defaults in the example are the secure ones; only this host needs them relaxed.
- ⚠️ With `data_tls = false` the zip — which contains `settings.local.php` with the DB password — travels over an unencrypted data channel. Accepted for this host; keep it in mind.
- **Schema changes** ship via `init.sql`; apply them in prod with the in-app "database initialiseren" button (admin-logged-in) or, for the first-ever deploy, `--init`. Never run `mysql < init.sql` (see the gotcha above).

**Backup & restore** — `deploy/backup.py` / `deploy/restore.py` (also stdlib-only, sharing `publish.py`'s FTP/token/HTTP helpers). Same no-SSH pattern: a token-guarded PHP helper does the work server-side and one zip moves over FTP.

```
python deploy/backup.py               # app/ + full DB dump -> deploy/backups/<versie>_<ts>.zip
python deploy/publish.py --backup     # back up the live site right before deploying
python deploy/restore.py [zip]        # restore a backup (DESTRUCTIVE); newest if no path given
```

- A backup is one zip: `app/` tree + `database.json` (full dump of **all** tables incl. password hashes — unlike the in-app CSV export, which is per-table and omits hashes) + `manifest.json`. The DB helper reuses the deployed app's DB config via the container (`PDO::class`), like `init-web.php`.
- `restore.py` is destructive (drops/recreates/reloads every table): it first takes a fresh `pre-restore` safety backup, then requires typing `HERSTEL` (skip with `--yes`).
- Backups live in `deploy/backups/` (gitignored — they contain the DB password and hashes).

## Testing

Four suites, in two tiers. **After every code change run the fast tier; the slow
browser E2E runs on request.** One orchestrator, `test/qualify.py`, runs them; it writes
a TAR **only** with `--tar`. Every test is specified in `docs/TPS.md` §4, and `qualify`
fails if a test file is missing there.

- **Fast (every change):** backend unit + backend integration + frontend (jsdom) +
  ESLint. → `python test/qualify.py --fast` (or `npm run qualify:fast`).
- **Full (on request):** the fast tier **plus** the Playwright E2E suite (incl. the slow
  ST-9; add `--destructive` for ST-8). → `python test/qualify.py` (or `npm run qualify`).
  **No TAR** unless you ask for one.
- **Full + TAR (on request):** add `--tar` to also write `docs/tar/TAR-<datum>.md`
  (gitignored; force-add a milestone one to keep it). → `python test/qualify.py --tar`
  (or `npm run qualify:tar`).

`qualify` starts the Docker stack if needed. You can still run each suite directly
(below). **Do not run the E2E suite on every edit** — it's slow and needs the running app.

### Backend — PHPUnit 9.6 (`backend/`)

PHPUnit 9.6 is the last series supporting PHP 8.0. The unit suite needs no database; the integration suite needs MySQL.

```
docker compose exec web composer test              # unit (no DB) — 87 tests
docker compose exec web composer test:integration  # integration (real DB) — 18 tests
# or locally: cd backend && composer test   (set DB_* env-vars for the integration suite)
```

Structure (`backend/test/`):

```
test/
  Support/AppTestCase.php          # full-stack harness (boots the Slim app + container)
  Integration/IntegrationTestCase.php   # real-DB base; cleans up via future-date(2099)/itest_/ITest prefixes (repos open their own transactions — no outer wrapping)
  Unit/{Controllers,Services,Validation,Support}/   # 22 files
  Integration/*RepositoryTest.php, OptimistischTest.php   # 6 files
```

**Pattern for new controller tests**: mock the repository/service interface, inject it into the controller, dispatch a request through the Slim app (via `AppTestCase`), and assert on status + JSON body. No database needed.

### Frontend — Jest + jsdom (`test/unit/frontend/`, Node)

The frontend tests run under Node and exercise `frontend/js/*.js` via jsdom.

```
npm test               # frontend jsdom tests
npm run test:coverage  # with coverage (frontend/js only)
```

### End-to-end — Playwright (`test/e2e/`, Node)

Headless browser tests that automate the TPS demonstration procedures (`ST-…`), run
unattended (no Claude/MCP). They need the **running app** (`docker compose up -d`, on
`:8888`). See `test/e2e/README.md`.

```
npm run test:e2e       # all E2E (ST-1/2/3/4/6/7); ST-8/9 behind E2E_DESTRUCTIVE/E2E_SLOW
```

`test/e2e/*.spec.ts` are Playwright, not Jest — `jest.config.js` ignores `test/e2e/`
(Jest only picks up `*.test.ts`). E2E tests write real data to the dev/CI DB; never run
them against production.

### CI

Three GitHub Actions workflows run on push/PR (paths-filtered):

- **`.github/workflows/php-tests.yml`** — both PHP suites on PHP 8.0 (unit: no DB; integration: MySQL 8 service). The badge is in `backend/README.md`.
- **`.github/workflows/frontend-tests.yml`** — frontend under Node: `npm test` (Jest + jsdom) + `npm run lint` (ESLint).
- **`.github/workflows/e2e-tests.yml`** — boots the Docker stack and runs `npm run test:e2e` with `E2E_DESTRUCTIVE=1` + `E2E_SLOW=1` (throwaway DB); uploads the Playwright report.
