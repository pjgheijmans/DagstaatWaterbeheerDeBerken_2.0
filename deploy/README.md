# deploy/

Kant-en-klare bestanden om de app op de gedeelde webserver
(`waterbeheer.debercken.nl`, Apache + MySQL, vaste web-root `htdocs`) te zetten.

De map `deploy/htdocs/` spiegelt exact wat er in de web-root van de server komt te
staan. De volledige stappen staan in **[`docs/deployment.md`](../docs/deployment.md)**.

## Vooraf: `vendor/` bouwen

De host heeft geen Composer; bouw `backend/vendor/` lokaal en upload het mee. Dit
installeert uit de vastgelegde `composer.lock` (reproduceerbaar), alleen
productie-deps:

```bash
cd backend && composer install --no-dev --optimize-autoloader
```

## In één run publiceren (aanbevolen)

`deploy/publish.py` doet de hele upload in één keer: zip bouwen → ZIP + `unzip.php`
via FTP uploaden → `unzip.php?token=…` over HTTP aanroepen (PHP pakt uit) → de
twee hulpbestanden weer opruimen. Alleen Python-stdlib (`ftplib`/`urllib`), geen
extra pakketten.

```bash
# eenmalig: FTP-gegevens invullen (staat in .gitignore)
cp deploy/publish.config.ini.example deploy/publish.config.ini   # en invullen

python deploy/publish.py              # bouw + upload + uitpakken + opruimen
python deploy/publish.py --skip-build # bestaande dist/site-upload.zip hergebruiken
python deploy/publish.py --no-cleanup # unzip.php + zip op de server laten staan
python deploy/publish.py --init       # ook init-web.php draaien (eerste keer, lege DB)
python deploy/publish.py --dry-run    # toon de stappen zonder te verbinden/uploaden
```

Het script genereert per run zelf een vers token (datum + willekeurig, bijv.
`20261231-Ab3xK9zq`) en zet dat in zowel de geüploade `unzip.php`/`init-web.php`
als de aanroep-URL — bestand en URL matchen dus altijd, en er is geen vaste sleutel
nodig. Wil je toch een vaste waarde, vul dan `token` in `publish.config.ini` in.
⚠️ De zip bevat je `settings.local.php` mét DB-wachtwoord — deel 'm niet.

## Backup & restore

`deploy/backup.py` en `deploy/restore.py` (zelfde aanpak: token-beveiligde
PHP-helper + één zip over FTP; alleen Python-stdlib).

```bash
python deploy/backup.py               # app/ + volledige DB -> deploy/backups/<versie>_<ts>.zip
python deploy/backup.py --label vooraf # extra label in de bestandsnaam
python deploy/publish.py --backup     # back-up de live site vlak vóór een deploy
python deploy/restore.py [zip]        # zet een backup terug (DESTRUCTIEF); nieuwste als geen pad
python deploy/restore.py --yes        # sla de getypte bevestiging over
```

Een backup is één zip met de `app/`-boom + `database.json` (volledige dump van
**alle** tabellen, inclusief wachtwoord-hashes — anders dan de CSV-export in de app,
die per tabel is en de hashes weglaat) + `manifest.json`. De DB-helper hergebruikt
de DB-config van de gedeployde app (via de container), net als `init-web.php`.

`restore.py` is **destructief** (dropt/herbouwt/vult elke tabel): het maakt eerst een
verse `pre-restore`-veiligheidsbackup en vraagt dan om `HERSTEL` te typen (overslaan
met `--yes`). ⚠️ Backups bevatten het DB-wachtwoord en de hashes — ze staan in
`.gitignore` (`deploy/backups/`); bewaar ze veilig.

## Alleen de payload-zip bouwen (handmatig uploaden)

Eén zip met de volledige web-root, dev-rommel er al uit (geen `docker/`,
`Dockerfile`, `test/`, `phpunit*`, `.example`, en géén oude root-restanten):

```bash
python deploy/build-payload.py        # schrijft dist/site-upload.zip
```

Upload `dist/site-upload.zip` naar de web-root en pak uit (File Manager → Extract,
of `unzip`). ⚠️ Bevat je `settings.local.php` mét DB-wachtwoord — niet delen.

## Indeling

```
htdocs/                 ← vaste web-root van de host
├── index.php           ← deploy/htdocs/index.php      (lader)
├── .htaccess           ← deploy/htdocs/.htaccess      (rewrite)
├── init-web.php        ← deploy/htdocs/init-web.php    (EENMALIG; daarna verwijderen)
└── app/                ← NIET de hele repo — alleen deze drie + de .htaccess:
    ├── .htaccess       ← deploy/htdocs/app/.htaccess   (blokkeert directe toegang)
    ├── backend/        (incl. vooraf gebouwde vendor/ en config/settings.local.php)
    ├── frontend/
    └── init.sql
```

De repo-root bevat verder veel dat NIET op de host hoort (`docker-compose.yml`,
`docs/`, `deploy/`, `dist/`, Node-tooling en oude Node/TS-restanten als `js/`,
`php/`, `public/`, `routes/`). De payload-zip hierboven laat dat allemaal weg.
