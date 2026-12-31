#!/usr/bin/env python3
"""Zet een eerder gemaakte backup (app-bestanden + database) terug op de LIVE site.

DESTRUCTIEF: de database wordt volledig vervangen (tabellen worden gedropt, opnieuw
aangemaakt en gevuld uit de backup) en de app-bestanden worden overschreven. Daarom:

    1. maakt restore.py EERST een verse veiligheidsbackup van de huidige site;
    2. vraagt een expliciete, getypte bevestiging (tenzij --yes);
    3. upload de gekozen backup-zip + een token-beveiligde restore.php die server-side
       de app/-bestanden terugzet en database.json importeert;
    4. ruimt de helper + de geüploade zip weer op.

Gebruik (config in deploy/publish.config.ini):
    python deploy/restore.py                         # herstel de nieuwste backup
    python deploy/restore.py deploy/backups/<x>.zip  # herstel een specifieke backup
    python deploy/restore.py --yes                    # sla de typbevestiging over
    python deploy/restore.py --dry-run                # toon de stappen, verander niets
"""

import argparse
import glob
import os
import zipfile

import backup as backup_mod
import publish

RESTORE_OK = "__RESTORE_OK__"

# Token-beveiligde server-helper. __TOKEN__ wordt per run ingevuld (publish._vul_token).
RESTORE_PHP_TEMPLATE = r"""<?php

declare(strict_types=1);

/**
 * TIJDELIJKE, token-beveiligde restore-helper (gegenereerd door deploy/restore.py).
 * Zet app/-bestanden terug en importeert database.json uit site-restore.zip.
 * DESTRUCTIEF voor de database. Verwijder dit bestand + site-restore.zip na gebruik.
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

$zipPad = __DIR__ . '/site-restore.zip';
if (!is_file($zipPad)) {
    http_response_code(404);
    exit("site-restore.zip niet gevonden — upload eerst de backup.\n");
}

$zip = new ZipArchive();
if ($zip->open($zipPad, ZipArchive::CHECKCONS) !== true) {
    http_response_code(500);
    exit("Zip kan niet geopend worden — waarschijnlijk onvolledig geüpload.\n");
}

$json = $zip->getFromName('database.json');
if ($json === false) {
    $zip->close();
    http_response_code(500);
    exit("database.json ontbreekt in de backup.\n");
}
$data = json_decode($json, true);
if (!is_array($data) || !isset($data['tabellen'])) {
    $zip->close();
    http_response_code(500);
    exit("Ongeldige database.json in de backup.\n");
}

// 1. App-bestanden terugzetten (alleen app/*-entries uit de zip).
$appEntries = [];
for ($i = 0; $i < $zip->numFiles; $i++) {
    $naam = $zip->getNameIndex($i);
    if (strpos($naam, 'app/') === 0) {
        $appEntries[] = $naam;
    }
}
if ($appEntries && !$zip->extractTo(__DIR__, $appEntries)) {
    $zip->close();
    http_response_code(500);
    exit("App-bestanden terugzetten mislukt (schrijfrechten?).\n");
}
$zip->close();

// 2. Database herstellen (destructief: drop + create + insert, FK-checks uit).
require __DIR__ . '/app/backend/vendor/autoload.php';

try {
    $builder = new \DI\ContainerBuilder();
    $builder->addDefinitions(require __DIR__ . '/app/backend/config/settings.php');
    $builder->addDefinitions(require __DIR__ . '/app/backend/config/dependencies.php');
    $container = $builder->build();
    /** @var PDO $pdo */
    $pdo = $container->get(PDO::class);

    $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
    $aantalRijen = 0;
    foreach ($data['tabellen'] as $tbl) {
        $naam = (string) $tbl['naam'];
        $pdo->exec('DROP TABLE IF EXISTS `' . $naam . '`');
        $pdo->exec((string) $tbl['create']);
        $rijen = $tbl['rijen'] ?? [];
        if ($rijen) {
            $cols   = array_keys($rijen[0]);
            $colSql = '`' . implode('`,`', $cols) . '`';
            $ph     = implode(',', array_fill(0, count($cols), '?'));
            $stmt   = $pdo->prepare('INSERT INTO `' . $naam . '` (' . $colSql . ') VALUES (' . $ph . ')');
            foreach ($rijen as $rij) {
                $stmt->execute(array_map(static fn ($c) => $rij[$c], $cols));
                $aantalRijen++;
            }
        }
    }
    $pdo->exec('SET FOREIGN_KEY_CHECKS=1');

    echo 'Tabellen hersteld: ' . count($data['tabellen']) . ', rijen: ' . $aantalRijen . "\n";
    echo "__RESTORE_OK__\n";
} catch (\Throwable $e) {
    http_response_code(500);
    echo 'Fout tijdens restore: ' . $e->getMessage() . "\n";
}
"""


def _kies_backup(pad_arg: str) -> str:
    """Bepaal welke backup-zip hersteld wordt: het opgegeven pad, of de nieuwste in
    deploy/backups/."""
    if pad_arg:
        if not os.path.isfile(pad_arg):
            raise SystemExit(f"Backupbestand niet gevonden: {pad_arg}")
        return pad_arg
    kandidaten = sorted(glob.glob(os.path.join(backup_mod.BACKUPS_DIR, "*.zip")), key=os.path.getmtime)
    if not kandidaten:
        raise SystemExit(f"Geen backups gevonden in {backup_mod.BACKUPS_DIR}. "
                         "Maak er eerst een met: python deploy/backup.py")
    return kandidaten[-1]


def _controleer_zip(pad: str) -> None:
    """Snelle lokale sanity-check: is het een geldige zip met database.json?"""
    try:
        with zipfile.ZipFile(pad) as z:
            if "database.json" not in z.namelist():
                raise SystemExit(f"{pad} bevat geen database.json — geen geldige backup.")
    except zipfile.BadZipFile as e:
        raise SystemExit(f"{pad} is geen geldige zip: {e}") from e


def main() -> None:
    p = argparse.ArgumentParser(description="Zet een backup terug op de live site (DESTRUCTIEF).")
    p.add_argument("backup", nargs="?", default="", help="pad naar de backup-zip (standaard: nieuwste in deploy/backups/)")
    p.add_argument("--yes", action="store_true", help="sla de getypte bevestiging over")
    p.add_argument("--dry-run", action="store_true", help="toon de stappen zonder iets te veranderen")
    args = p.parse_args()

    cfg = publish.laad_config()
    https_verify = cfg.getboolean("unzip", "https_verify", fallback=True)
    base_url = cfg.get("unzip", "base_url")
    zip_pad = _kies_backup(args.backup)
    _controleer_zip(zip_pad)

    if args.dry_run:
        print(f"-> [dry-run] zou eerst een veiligheidsbackup maken van {cfg.get('ftp', 'host')}")
        print(f"-> [dry-run] zou {zip_pad} uploaden als site-restore.zip + restore.php aanroepen")
        print("-> [dry-run] zou de database VERVANGEN en app-bestanden overschrijven")
        return

    # Stap 1 — veiligheidsbackup van de huidige (nog-niet-herstelde) staat.
    print("-> Eerst een veiligheidsbackup van de huidige site maken ...")
    veilig = backup_mod.maak_backup(cfg, https_verify, label="pre-restore")
    print(f"-> Veiligheidsbackup: {veilig}\n")

    # Stap 2 — expliciete bevestiging (restore is destructief).
    print(f"Je staat op het punt {os.path.basename(zip_pad)} terug te zetten op "
          f"{base_url}.\nDIT VERVANGT DE HUIDIGE DATABASE EN APP-BESTANDEN.")
    if not args.yes:
        try:
            antwoord = input("Typ HERSTEL om door te gaan: ").strip()
        except EOFError:
            raise SystemExit("Afgebroken (geen bevestiging mogelijk; gebruik --yes indien bewust).")
        if antwoord != "HERSTEL":
            raise SystemExit("Afgebroken — niets hersteld.")

    # Stap 3 — upload de backup + helper en voer de restore uit.
    token = publish.bepaal_token(cfg)
    restore_php = publish._vul_token(RESTORE_PHP_TEMPLATE, token, bron="restore-sjabloon").encode("utf-8")
    print(f"-> Verbinden met {cfg.get('ftp', 'host')} ...")
    ftp = publish.verbind(cfg)
    try:
        publish.upload_bestand(ftp, zip_pad, "site-restore.zip")
        publish.upload_bytes(ftp, restore_php, "restore.php")
        uitvoer = publish.roep_helper_aan(base_url, "restore.php", token, https_verify)
        if RESTORE_OK not in uitvoer:
            raise SystemExit("Restore lijkt mislukt — zie de uitvoer hierboven. Niets opgeruimd "
                             f"zodat je het kunt onderzoeken. Veiligheidsbackup: {veilig}")
        print("-> Opruimen op de server ...")
        publish.verwijder_stil(ftp, "restore.php")
        publish.verwijder_stil(ftp, "site-restore.zip", gevoelig=True)
    finally:
        try:
            ftp.quit()
        except Exception:
            try:
                ftp.close()
            except Exception:
                pass

    print(f"\nOK: hersteld vanuit {zip_pad}. Controleer {base_url.rstrip('/')}/")
    print(f"   (Veiligheidsbackup van de vorige staat: {veilig})")


if __name__ == "__main__":
    main()
