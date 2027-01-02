# Changelog

Alle noemenswaardige wijzigingen aan dit project worden hier bijgehouden. Het formaat
volgt losjes [Keep a Changelog](https://keepachangelog.com/nl/1.1.0/); versies volgen
`major.minor` en corresponderen met de git-tags `vX.Y` en de GitHub-releases.

De versie in de app (kop, `/api/versie`) komt uit `backend/composer.json`
(`package.json` is de dev-fallback) — houd die gelijk aan de nieuwste regel hieronder.

## [Niet uitgebracht]

### Toegevoegd
- **Geautomatiseerde testsuite & kwaliteitsscript** — alle demonstratie-procedures
  draaien nu als Playwright-systeemtests (`test/e2e/`, ST-1…ST-9) onbeheerd (zonder
  Claude). `test/qualify.py` draait de suites in twee niveaus (snel / volledig) en
  schrijft optioneel een TAR (`--tar`); de TPS is herschreven als volledige
  testspecificatie met een dekkingscontrole. Eigen CI-workflow voor de E2E-suite.
  (#126)

### Opgelost
- **E2E-CI kon de stack nooit starten.** De Docker-build brak op end-of-life Debian
  bullseye (apt 404) → apt-bronnen nu naar `archive.debian.org`. En `init.sql` werd
  via `/docker-entrypoint-initdb.d/` door de kale mysql-client gedraaid ("Duplicate
  column" → db-container unhealthy) → die mount verwijderd; het schema komt van
  `php bin/init-db.php`. Repareert ook een verse lokale `docker compose up --build`.
  (#128, PR #129)
- **Systeemtest ST-8** (database-reset) klikte door de modal-uit-animatie soms de
  verkeerde knop, waardoor de uitlog-/loginstap niet echt werd getest; nu gericht op
  de unieke knoptekst per modal. (#128, PR #129)
- **Systeemtest ST-3** (actie afhandelen) was flaky: de `waitForResponse` op het
  resolve-response racete met de her-render van de takenlijst. Nu wordt op
  serverstatus gepolld (`/api/acties`). (#131, PR #130)

## [1.1] - 2026-12-31

### Toegevoegd
- **Deploy-tooling** — `deploy/publish.py` publiceert de app in één commando naar de
  gedeelde Apache/MySQL-host (geen SSH): zip bouwen → FTP-upload → server-side
  uitpakken → opruimen. Met config in `deploy/publish.config.ini`, een per-run token
  en host-specifieke FTPS-schakelaars (`tls_verify`, `data_tls`, `https_verify`).
  (#116, PR #114)
- **Backup & restore** — `deploy/backup.py`, `deploy/restore.py` en
  `deploy/publish.py --backup`: volledige database-dump (alle tabellen, incl.
  wachtwoord-hashes) + app-bestanden in één zip; restore met verplichte
  veiligheidsbackup en bevestiging. (#117, PR #121)
- **Deployment-documentatie** in `CLAUDE.md`, `deploy/README.md` en
  `docs/deployment.md`. (PR #118, #120)

### Gewijzigd
- **Seizoensdatums** (begin/eind) verplaatst van het Limieten-scherm naar
  Configuratie; opgeslagen in de `configuratie`-tabel als ISO-datum, leesbaar voor
  elke rol via `GET /api/seizoen`, met een waarde-behoudende migratie uit `init.sql`.
  (#115, PR #119)

### Opgelost
- Na inloggen staat de centrale datum weer standaard op **vandaag** — ook na opnieuw
  inloggen zonder herladen of met de app open over middernacht. (#122, PR #123)

## [1.0]

Eerste release. Volledige full-stack "Digitale Dagstaat Zwembad":

- PHP 8.0-backend (Slim 4 + PHP-DI) in `backend/`, geport vanaf de oorspronkelijke
  TypeScript/Express-backend (tag `pre-php-migration`), geschikt voor gedeelde
  Apache + MySQL-hosting.
- Vanilla-JS frontend (ES6-klassen, geen bundler), MySQL 8-database, Docker voor de
  lokale ontwikkelomgeving.
- Dagstaat voor waterbeheer en coördinatoren, acties, limieten/drempelwaarden,
  trendanalyse, gebruikers- en rollenbeheer, configuratie en databasebeheer.
