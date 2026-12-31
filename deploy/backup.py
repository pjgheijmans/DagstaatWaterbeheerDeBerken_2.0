#!/usr/bin/env python3
"""Maak een backup van de LIVE site (app-bestanden + volledige database) en haal die
als één zip lokaal op.

De host heeft geen SSH; net als publish.py werkt dit via een token-beveiligde
PHP-helper (backup.php) die server-side het zware werk doet:

    1. dumpt de hele database (alle tabellen, alle kolommen — incl. wachtwoord-hashes)
       naar database.json (volledig round-trip-baar, anders dan de CSV-export in de app);
    2. zipt de app/-boom (backend/ incl. vendor/, frontend/, init.sql) erbij;
    3. voegt manifest.json toe (tijdstip, databasenaam, tabelaantal).

backup.py upload de helper, roept 'm over HTTPS aan, downloadt de zip naar
deploy/backups/<versie>_<JJJJMMDD-UUMMSS>.zip en ruimt de helper + serverzip weer op.

Gebruik (config in deploy/publish.config.ini, net als publish.py):
    python deploy/backup.py                 # maak + download een backup
    python deploy/backup.py --label vooraf   # extra label in de bestandsnaam
    python deploy/backup.py --dry-run        # toon de stappen zonder te verbinden

LET OP: de backup bevat settings.local.php (DB-wachtwoord) en de wachtwoord-hashes
van gebruikers. Bewaar de bestanden in deploy/backups/ veilig; ze staan in .gitignore.
"""

import argparse
import datetime
import json
import os

import publish  # herbruik config/FTP/token/HTTP-helpers

BACKUP_OK = "__BACKUP_OK__"
BACKUPS_DIR = os.path.join(publish.DEPLOY, "backups")

# Token-beveiligde server-helper. __TOKEN__ wordt per run ingevuld (publish._vul_token).
BACKUP_PHP_TEMPLATE = r"""<?php

declare(strict_types=1);

/**
 * TIJDELIJKE, token-beveiligde backup-helper (gegenereerd door deploy/backup.py).
 * Dumpt de database naar database.json en zipt de app/-boom erbij. Verwijder dit
 * bestand + site-backup.zip na gebruik; backup.py doet dat normaal automatisch.
 */

$token = '__TOKEN__';

header('Content-Type: text/plain; charset=utf-8');

if (!hash_equals($token, (string) ($_GET['token'] ?? ''))) {
    http_response_code(403);
    exit("Verboden: ongeldig of ontbrekend token.\n");
}
if (!class_exists('ZipArchive')) {
    http_response_code(500);
    exit("ZipArchive niet beschikbaar op deze host (ext-zip ontbreekt).\n");
}

$appDir   = __DIR__ . '/app';
$autoload = $appDir . '/backend/vendor/autoload.php';
if (!is_file($autoload)) {
    http_response_code(500);
    exit("app/backend/vendor ontbreekt op de server.\n");
}
require $autoload;

try {
    $builder = new \DI\ContainerBuilder();
    $builder->addDefinitions(require $appDir . '/backend/config/settings.php');
    $builder->addDefinitions(require $appDir . '/backend/config/dependencies.php');
    $container = $builder->build();
    /** @var PDO $pdo */
    $pdo = $container->get(PDO::class);

    $tabellen = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
    $dump = ['tabellen' => []];
    foreach ($tabellen as $t) {
        $create    = $pdo->query('SHOW CREATE TABLE `' . $t . '`')->fetch(PDO::FETCH_ASSOC);
        $createSql = $create['Create Table'] ?? ($create['Create View'] ?? '');
        $rijen     = $pdo->query('SELECT * FROM `' . $t . '`')->fetchAll(PDO::FETCH_ASSOC);
        $dump['tabellen'][] = ['naam' => $t, 'create' => $createSql, 'rijen' => $rijen];
    }

    $manifest = [
        'gemaakt_op' => gmdate('c'),
        'database'   => $pdo->query('SELECT DATABASE()')->fetchColumn(),
        'tabellen'   => count($tabellen),
        'formaat'    => 'json-v1',
    ];

    $zipPad = __DIR__ . '/site-backup.zip';
    @unlink($zipPad);
    $zip = new ZipArchive();
    if ($zip->open($zipPad, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
        http_response_code(500);
        exit("Kan backup-zip niet aanmaken (schrijfrechten doelmap?).\n");
    }
    $zip->addFromString('database.json', json_encode($dump, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $zip->addFromString('manifest.json', json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

    $aantalBestanden = 0;
    if (is_dir($appDir)) {
        $it = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($appDir, FilesystemIterator::SKIP_DOTS)
        );
        foreach ($it as $bestand) {
            if ($bestand->isFile()) {
                $rel = 'app/' . str_replace('\\', '/', substr($bestand->getPathname(), strlen($appDir) + 1));
                $zip->addFile($bestand->getPathname(), $rel);
                $aantalBestanden++;
            }
        }
    }
    $zip->close();

    echo 'Tabellen: ' . count($tabellen) . ', app-bestanden: ' . $aantalBestanden . "\n";
    echo "__BACKUP_OK__\n";
    echo basename($zipPad) . "\n";
} catch (\Throwable $e) {
    http_response_code(500);
    echo 'Fout tijdens backup: ' . $e->getMessage() . "\n";
}
"""


def _versie() -> str:
    """App-versie uit package.json voor de bestandsnaam; valt terug op '0'."""
    try:
        with open(os.path.join(publish.ROOT, "package.json"), encoding="utf-8") as fh:
            return str(json.load(fh).get("version", "0")).strip().replace(" ", "") or "0"
    except Exception:
        return "0"


def _doelpad(label: str = "") -> str:
    stempel = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    achtervoegsel = f"_{label}" if label else ""
    return os.path.join(BACKUPS_DIR, f"{_versie()}_{stempel}{achtervoegsel}.zip")


def maak_backup(cfg, https_verify: bool, label: str = "", token: str = "") -> str:
    """Maak server-side een backup en download die. Geeft het lokale pad terug.

    Herbruikbaar vanuit publish.py (--backup) en restore.py (veiligheidsbackup).
    """
    token = token or publish.bepaal_token(cfg)
    base_url = cfg.get("unzip", "base_url")
    doel = _doelpad(label)
    backup_php = publish._vul_token(BACKUP_PHP_TEMPLATE, token, bron="backup-sjabloon").encode("utf-8")

    print(f"-> Backup maken via {cfg.get('ftp', 'host')} ...")
    ftp = publish.verbind(cfg)
    try:
        publish.upload_bytes(ftp, backup_php, "backup.php")
        uitvoer = publish.roep_helper_aan(base_url, "backup.php", token, https_verify)
        if BACKUP_OK not in uitvoer:
            raise SystemExit("Backup lijkt mislukt — zie de uitvoer hierboven. "
                             "backup.php is niet opgeruimd zodat je het kunt onderzoeken.")
        publish.download_bestand(ftp, "site-backup.zip", doel)
        print("-> Opruimen op de server ...")
        publish.verwijder_stil(ftp, "backup.php")
        publish.verwijder_stil(ftp, "site-backup.zip", gevoelig=True)
    finally:
        try:
            ftp.quit()
        except Exception:
            try:
                ftp.close()
            except Exception:
                pass
    return doel


def main() -> None:
    p = argparse.ArgumentParser(description="Backup de live site (app + database).")
    p.add_argument("--label", default="", help="extra label in de bestandsnaam (bijv. 'vooraf')")
    p.add_argument("--dry-run", action="store_true", help="toon de stappen zonder te verbinden")
    args = p.parse_args()

    cfg = publish.laad_config()
    https_verify = cfg.getboolean("unzip", "https_verify", fallback=True)

    if args.dry_run:
        print(f"-> [dry-run] zou backup.php uploaden naar {cfg.get('ftp', 'host')} en aanroepen")
        print(f"-> [dry-run] zou site-backup.zip downloaden naar {_doelpad(args.label)}")
        print("-> [dry-run] zou backup.php + site-backup.zip op de server opruimen")
        return

    pad = maak_backup(cfg, https_verify, label=args.label)
    grootte = os.path.getsize(pad) / 1024 / 1024
    print(f"\nOK: backup opgeslagen: {pad}  ({grootte:.2f} MB)")


if __name__ == "__main__":
    main()
