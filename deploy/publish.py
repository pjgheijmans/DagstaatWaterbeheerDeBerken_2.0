#!/usr/bin/env python3
"""Publiceer de app in één run naar de gedeelde host (waterbeheer.debercken.nl).

De host heeft GEEN SSH — alleen FTP. Honderden losse vendor-bestanden via FTP
uploaden is onbetrouwbaar (afgekapte bestanden -> "class not found"). Daarom:

    1. bouw dist/site-upload.zip          (deploy/build-payload.py)
    2. upload ZIP + unzip.php via FTP      (binair; twee bestanden, betrouwbaar)
    3. open unzip.php?token=... over HTTP  (PHP ZipArchive pakt uit in de web-root)
    4. ruim unzip.php + de zip weer op      (via FTP)

Dit script doet stap 1–4 achter elkaar. Stap 5 (schema aanmaken met init-web.php)
is éénmalig bij een nieuwe/lege database — draai daarvoor:  python deploy/publish.py --init

CONFIGURATIE (geheimen, NIET in git):
    Kopieer deploy/publish.config.ini.example -> deploy/publish.config.ini en vul in.
    Beide ini-varianten staan in .gitignore.

GEBRUIK (vanuit de repo-root of waar dan ook):
    python deploy/publish.py                 # bouw + upload + uitpakken + opruimen
    python deploy/publish.py --skip-build     # gebruik bestaande dist/site-upload.zip
    python deploy/publish.py --no-cleanup     # laat unzip.php + zip op de server staan
    python deploy/publish.py --init           # ook init-web.php uploaden + draaien (eerste keer)
    python deploy/publish.py --dry-run        # toon wat er zou gebeuren, upload niets
"""

import argparse
import configparser
import datetime
import ftplib
import io
import os
import re
import secrets
import ssl
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEPLOY = os.path.join(ROOT, "deploy")
ZIP_PATH = os.path.join(ROOT, "dist", "site-upload.zip")
UNZIP_PHP = os.path.join(DEPLOY, "htdocs", "unzip.php")
INITWEB_PHP = os.path.join(DEPLOY, "htdocs", "init-web.php")
CONFIG_PATH = os.path.join(DEPLOY, "publish.config.ini")
CONFIG_EXAMPLE = os.path.join(DEPLOY, "publish.config.ini.example")

# Sentinel die unzip.php bij succes print; publish.py checkt hierop i.p.v. op prozatekst.
UNZIP_OK = "__UNZIP_OK__"

# Ingebouwde unzip.php — fallback als deploy/htdocs/unzip.php ontbreekt (die staat in
# .gitignore, dus is afwezig op een verse clone). Token wordt door _vul_token gevuld.
# Raw string: PHP-escapes als \n blijven letterlijk staan.
UNZIP_PHP_TEMPLATE = r"""<?php

declare(strict_types=1);

/**
 * EENMALIGE server-side uitpakker (gegenereerd door deploy/publish.py).
 * Pakt site-upload.zip uit in de web-root. Verwijder dit bestand + de zip na gebruik;
 * publish.py doet dat normaal automatisch.
 */

$token  = '__TOKEN__';
$zipPad = __DIR__ . '/site-upload.zip';
$doel   = __DIR__;

header('Content-Type: text/plain; charset=utf-8');

if (!hash_equals($token, (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit("Verboden: ongeldig of ontbrekend token.\n");
}
if (!class_exists('ZipArchive')) {
    http_response_code(500);
    exit("ZipArchive niet beschikbaar op deze host (ext-zip ontbreekt).\n");
}
if (!is_file($zipPad)) {
    http_response_code(404);
    exit("Zip niet gevonden: $zipPad\n");
}

$zip = new ZipArchive();
$res = $zip->open($zipPad, ZipArchive::CHECKCONS);
if ($res !== true) {
    http_response_code(500);
    exit("Zip kan niet geopend worden (code $res) - upload opnieuw in binaire modus.\n");
}
echo "Bestanden in zip: {$zip->numFiles}\n";
if (!$zip->extractTo($doel)) {
    $zip->close();
    http_response_code(500);
    exit("Uitpakken mislukt - controleer de schrijfrechten van de doelmap.\n");
}
$zip->close();
echo "Uitgepakt naar: $doel\n";
echo "__UNZIP_OK__\n";
echo "Klaar.\n";
"""


# --------------------------------------------------------------------------- #
# Configuratie
# --------------------------------------------------------------------------- #
def laad_config() -> configparser.ConfigParser:
    if not os.path.isfile(CONFIG_PATH):
        raise SystemExit(
            f"Config ontbreekt: {CONFIG_PATH}\n"
            f"Kopieer {os.path.basename(CONFIG_EXAMPLE)} -> "
            f"{os.path.basename(CONFIG_PATH)} en vul je FTP-gegevens in."
        )
    cfg = configparser.ConfigParser()
    cfg.read(CONFIG_PATH, encoding="utf-8")
    # token is NIET verplicht: wordt per run gegenereerd als hij ontbreekt.
    for sectie, sleutel in [("ftp", "host"), ("ftp", "user"), ("ftp", "password"),
                            ("unzip", "base_url")]:
        if not cfg.has_option(sectie, sleutel) or not cfg.get(sectie, sleutel).strip():
            raise SystemExit(f"Config mist [{sectie}] {sleutel} in {CONFIG_PATH}")
    return cfg


def bepaal_token(cfg: configparser.ConfigParser) -> str:
    """Gebruik een vast token uit de config als dat is ingevuld; genereer anders een
    vers token per run: leesbare datum-prefix + willekeurig achtervoegsel. De helper
    staat maar seconden online, en publish.py zet hetzelfde token in zowel het
    geuploade bestand als de aanroep-URL — dus het hoeft niet vooraf gedeeld te zijn,
    en willekeurig is veiliger dan een raadbare datum."""
    uit_config = cfg.get("unzip", "token", fallback="").strip()
    if uit_config and uit_config != "KIES-EEN-LANG-GEHEIM-TOKEN":
        return uit_config
    datum = datetime.date.today().strftime("%Y%m%d")
    return f"{datum}-{secrets.token_urlsafe(9)}"


# --------------------------------------------------------------------------- #
# Stap 1 — zip bouwen
# --------------------------------------------------------------------------- #
def bouw_zip() -> None:
    print("-> Bouw dist/site-upload.zip ...")
    subprocess.run([sys.executable, os.path.join(DEPLOY, "build-payload.py")], check=True)


# --------------------------------------------------------------------------- #
# Helper — unzip.php/init-web.php met het juiste token inladen
# --------------------------------------------------------------------------- #
def _php_met_token(pad: str, token: str) -> bytes:
    """Lees een PHP-helper en vervang de $token-regel door het config-token,
    zodat het geüploade bestand en de aangeroepen URL gegarandeerd matchen."""
    with open(pad, "r", encoding="utf-8") as fh:
        bron = fh.read()
    return _vul_token(bron, token, bron=pad).encode("utf-8")


def _vul_token(php: str, token: str, bron: str = "PHP") -> str:
    """Vervang precies de `$token = '...';`-toewijzing door het run-token. Matcht op
    `$token` + `=` (niet alleen de prefix), zodat een eventuele variabele als
    `$tokenHash` niet per ongeluk wordt geraakt."""
    nieuw, n = re.subn(
        r"\$token\s*=\s*'[^']*'\s*;",
        f"$token = '{token}';",
        php,
        count=1,
    )
    if n != 1:
        raise SystemExit(f"Geen `$token = '...';`-regel gevonden in {bron}")
    return nieuw


def maak_unzip_php(token: str) -> bytes:
    """Lever de unzip.php-bron met het run-token erin. Gebruikt een eigen kopie op
    schijf (deploy/htdocs/unzip.php) als die bestaat — handig als je 'm hebt aangepast
    — en valt anders terug op de ingebouwde sjabloon, zodat publish.py ook op een
    verse clone werkt (unzip.php staat in .gitignore)."""
    if os.path.isfile(UNZIP_PHP):
        return _php_met_token(UNZIP_PHP, token)
    return _vul_token(UNZIP_PHP_TEMPLATE, token, bron="ingebouwde sjabloon").encode("utf-8")


# --------------------------------------------------------------------------- #
# FTP
# --------------------------------------------------------------------------- #
class TolerantFTP_TLS(ftplib.FTP_TLS):
    """FTP_TLS waarvan storbinary een ontbrekende TLS-afsluiting tolereert.

    Veel FTPS-servers sluiten de LOS data-verbinding na een upload zonder nette
    TLS close_notify. ftplib's storbinary roept dan conn.unwrap() aan, wat een
    ssl.SSLEOFError oplevert terwijl de bytes al correct verstuurd zijn. We slikken
    die afsluit-fout in (alleen rond unwrap) en lezen daarna gewoon het 226-antwoord.
    """

    def storbinary(self, cmd, fp, blocksize=8192, callback=None, rest=None):
        self.voidcmd("TYPE I")
        with self.transfercmd(cmd, rest) as conn:
            while True:
                buf = fp.read(blocksize)
                if not buf:
                    break
                conn.sendall(buf)
                if callback:
                    callback(buf)
            if isinstance(conn, ssl.SSLSocket):
                try:
                    conn.unwrap()
                except (ssl.SSLError, OSError):
                    pass  # server sloot datakanaal zonder nette TLS-shutdown
        return self.voidresp()


def verbind(cfg: configparser.ConfigParser) -> ftplib.FTP:
    host = cfg.get("ftp", "host")
    user = cfg.get("ftp", "user")
    pwd = cfg.get("ftp", "password")
    port = cfg.getint("ftp", "port", fallback=21)
    use_tls = cfg.getboolean("ftp", "tls", fallback=True)
    verify = cfg.getboolean("ftp", "tls_verify", fallback=True)
    data_tls = cfg.getboolean("ftp", "data_tls", fallback=True)

    if use_tls:
        ctx = ssl.create_default_context()
        # ftplib hergebruikt de TLS-sessie van de control-verbinding op de LOS data-
        # verbinding. Onder TLS 1.3 lukt dat sessie-hergebruik vaak niet, waarna de
        # server het datakanaal midden in de overdracht afbreekt (WinError 10053).
        # Max op TLS 1.2 pinnen maakt het hergebruik betrouwbaar (zoals FileZilla).
        ctx.maximum_version = ssl.TLSVersion.TLSv1_2
        if not verify:
            # Veel shared hosts gebruiken een self-signed FTPS-certificaat. Verificatie
            # uitzetten houdt het kanaal nog steeds VERSLEUTELD (wachtwoord + data), maar
            # authenticeert de server niet. Zet tls_verify=true zodra de host een geldig
            # (CA-ondertekend) certificaat heeft.
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        ftp: ftplib.FTP = TolerantFTP_TLS(context=ctx)
    else:
        ftp = ftplib.FTP()
    ftp.connect(host, port, timeout=30)
    try:
        ftp.login(user, pwd)
    except ssl.SSLCertVerificationError as e:
        raise SystemExit(
            "FTPS-certificaat afgewezen: " + str(e) + "\n"
            "De host gebruikt waarschijnlijk een self-signed certificaat. Zet in "
            "deploy/publish.config.ini onder [ftp]:  tls_verify = false\n"
            "(kanaal blijft versleuteld; alleen de certificaatcontrole vervalt)."
        ) from e
    if isinstance(ftp, ftplib.FTP_TLS):
        if data_tls:
            ftp.prot_p()  # versleutel ook het datakanaal (aanbevolen)
        else:
            # Noodventiel: sommige hosts weigeren een versleuteld datakanaal. PROT C
            # houdt login/wachtwoord versleuteld (control-kanaal), maar stuurt de
            # BESTANDSINHOUD onversleuteld. De zip bevat settings.local.php met het
            # DB-wachtwoord, dus gebruik dit alleen als data_tls=true blijft falen.
            ftp.prot_c()
    ftp.set_pasv(cfg.getboolean("ftp", "passive", fallback=True))

    web_root = cfg.get("ftp", "web_root", fallback="").strip()
    if web_root:
        ftp.cwd(web_root)
    return ftp


def upload_bytes(ftp: ftplib.FTP, data: bytes, remote_naam: str) -> None:
    print(f"  >> {remote_naam}  ({len(data) / 1024:.0f} KB)")
    ftp.storbinary(f"STOR {remote_naam}", io.BytesIO(data))


def upload_bestand(ftp: ftplib.FTP, pad: str, remote_naam: str) -> None:
    grootte = os.path.getsize(pad)
    print(f"  >> {remote_naam}  ({grootte / 1024 / 1024:.2f} MB)")
    with open(pad, "rb") as fh:
        ftp.storbinary(f"STOR {remote_naam}", fh)


def download_bestand(ftp: ftplib.FTP, remote_naam: str, lokaal_pad: str) -> int:
    """Haal één bestand van de server op via FTP (binair). Geeft de bytegrootte terug."""
    os.makedirs(os.path.dirname(lokaal_pad) or ".", exist_ok=True)
    with open(lokaal_pad, "wb") as fh:
        ftp.retrbinary(f"RETR {remote_naam}", fh.write)
    grootte = os.path.getsize(lokaal_pad)
    print(f"  << {remote_naam} -> {lokaal_pad}  ({grootte / 1024 / 1024:.2f} MB)")
    return grootte


def verwijder_stil(ftp: ftplib.FTP, remote_naam: str, gevoelig: bool = False) -> None:
    """Verwijder een bestand van de server. Mislukken mag het opruimen nooit laten
    crashen; bij een echte fout (niet 'bestond niet') waarschuwen we juist luid —
    zeker voor de zip, die settings.local.php met het DB-wachtwoord bevat."""
    try:
        ftp.delete(remote_naam)
        print(f"  xx verwijderd: {remote_naam}")
    except ftplib.error_perm:
        pass  # bestond al niet (meer)
    except ftplib.all_errors as e:  # verbinding weg, error_temp, enz.
        print(f"  ! LET OP: kon {remote_naam} NIET verwijderen ({e}).")
        if gevoelig:
            print(f"    Verwijder {remote_naam} HANDMATIG van de server: het bevat "
                  "settings.local.php met je DB-wachtwoord en is nu publiek opvraagbaar.")


# --------------------------------------------------------------------------- #
# HTTP — helper aanroepen
# --------------------------------------------------------------------------- #
def roep_helper_aan(base_url: str, bestand: str, token: str, https_verify: bool = True) -> str:
    url = f"{base_url.rstrip('/')}/{bestand}?token={urllib.parse.quote(token)}"
    print(f"-> Aanroepen: {base_url.rstrip('/')}/{bestand}?token=***")
    ctx = None
    if url.startswith("https") and not https_verify:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    try:
        with urllib.request.urlopen(url, timeout=180, context=ctx) as resp:  # noqa: S310 (eigen host)
            tekst = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        tekst = e.read().decode("utf-8", "replace")
        print("".join(f"    {r}\n" for r in tekst.splitlines()))
        raise SystemExit(f"{bestand} gaf HTTP {e.code}. Zie de uitvoer hierboven.") from e
    except urllib.error.URLError as e:
        # urllib verpakt een SSL-certificaatfout in een URLError.reason; herken die
        # en geef een gerichte hint i.p.v. een rauwe traceback.
        reden = getattr(e, "reason", e)
        if isinstance(reden, ssl.SSLCertVerificationError):
            raise SystemExit(
                "HTTPS-certificaat van de site afgewezen: " + str(reden) + "\n"
                "Zet in deploy/publish.config.ini onder [unzip]:  https_verify = false"
            ) from e
        raise SystemExit(f"Kan {url.split('?')[0]} niet bereiken: {reden}") from e
    print("".join(f"    {r}\n" for r in tekst.splitlines()))
    return tekst


# --------------------------------------------------------------------------- #
# Hoofdstroom
# --------------------------------------------------------------------------- #
def main() -> None:
    p = argparse.ArgumentParser(description="Publiceer de app naar de gedeelde host.")
    p.add_argument("--skip-build", action="store_true", help="bestaande dist/site-upload.zip gebruiken")
    p.add_argument("--no-cleanup", action="store_true", help="unzip.php + zip op de server laten staan")
    p.add_argument("--init", action="store_true", help="ook init-web.php uploaden + draaien (eerste keer)")
    p.add_argument("--backup", action="store_true", help="eerst een backup (app + database) van de live site maken")
    p.add_argument("--dry-run", action="store_true", help="toon stappen, verbind/upload niet")
    args = p.parse_args()

    cfg = laad_config()
    token = bepaal_token(cfg)
    base_url = cfg.get("unzip", "base_url")
    https_verify = cfg.getboolean("unzip", "https_verify", fallback=True)
    print(f"-> Token voor deze run: {token}")

    # Stap 1 — zip
    if not args.skip_build:
        if not args.dry_run:
            bouw_zip()
        else:
            print("-> [dry-run] zou dist/site-upload.zip bouwen")

    # Dry-run toont alleen het plan — geen vereiste zip, geen verbinding.
    if args.dry_run:
        zip_info = (f"{os.path.getsize(ZIP_PATH) / 1024 / 1024:.2f} MB"
                    if os.path.isfile(ZIP_PATH) else "nog niet gebouwd")
        print(f"-> [dry-run] zou via FTP naar {cfg.get('ftp', 'host')} uploaden:")
        print(f"      site-upload.zip  ({zip_info})")
        print("      unzip.php (met run-token)")
        if args.init:
            print("      init-web.php (met run-token)")
        print(f"-> [dry-run] zou {base_url}/unzip.php?token=*** aanroepen")
        if args.init:
            print(f"-> [dry-run] zou {base_url}/init-web.php?token=*** aanroepen")
        if args.backup:
            print("-> [dry-run] zou eerst een backup (app + database) maken")
        print(f"-> [dry-run] opruimen: {'nee' if args.no_cleanup else 'ja'}")
        return

    if not os.path.isfile(ZIP_PATH):
        raise SystemExit(f"Zip ontbreekt: {ZIP_PATH} (laat --skip-build weg om te bouwen)")
    unzip_bytes = maak_unzip_php(token)

    # Stap 0 (optioneel) — backup van de huidige live site vóór we iets overschrijven.
    if args.backup:
        from backup import maak_backup  # lazy import: vermijdt circulaire import

        pad = maak_backup(cfg, https_verify, label="pre-publish")
        print(f"-> Backup klaar: {pad}\n")

    # Stap 2 — upload
    print(f"-> Verbinden met {cfg.get('ftp', 'host')} ...")
    ftp = verbind(cfg)
    try:
        upload_bestand(ftp, ZIP_PATH, "site-upload.zip")
        upload_bytes(ftp, unzip_bytes, "unzip.php")

        # Stap 3 — uitpakken
        uitvoer = roep_helper_aan(base_url, "unzip.php", token, https_verify)
        if UNZIP_OK not in uitvoer and "Klaar" not in uitvoer:
            raise SystemExit("Uitpakken lijkt mislukt — zie de uitvoer hierboven. "
                             "Niets opgeruimd zodat je het kunt onderzoeken.")

        # Stap 5 (optioneel) — schema initialiseren
        if args.init:
            init_bytes = _php_met_token(INITWEB_PHP, token)
            upload_bytes(ftp, init_bytes, "init-web.php")
            roep_helper_aan(base_url, "init-web.php", token, https_verify)

        # Stap 4 — opruimen
        if not args.no_cleanup:
            print("-> Opruimen op de server ...")
            verwijder_stil(ftp, "unzip.php")
            verwijder_stil(ftp, "site-upload.zip", gevoelig=True)
            if args.init:
                verwijder_stil(ftp, "init-web.php")
        else:
            print("-> --no-cleanup: VERWIJDER unzip.php + site-upload.zip straks zelf "
                  "(de zip bevat je DB-wachtwoord)!")
    finally:
        # quit() kan op een half-gesloten FTPS-verbinding gooien en zo de echte fout
        # maskeren; sluiten mag de melding hierboven nooit overschrijven.
        try:
            ftp.quit()
        except Exception:
            try:
                ftp.close()
            except Exception:
                pass

    print("\nOK: Publicatie afgerond. Controleer " + base_url.rstrip("/") + "/")


if __name__ == "__main__":
    main()
