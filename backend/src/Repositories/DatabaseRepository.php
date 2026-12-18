<?php

declare(strict_types=1);

namespace Zwembad\Repositories;

use PDO;
use Zwembad\Errors\AppError;

/**
 * Port van backend/repositories/DatabaseRepository.ts. Databasebeheer: export-
 * queries, init.sql uitvoeren, truncaten en standaardwaarden zaaien.
 */
class DatabaseRepository implements IDatabaseRepository
{
    /** Datatabellen voor truncateAll (volgorde respecteert FK-afhankelijkheden). */
    private const ALL_DATA_TABLES = [
        'logboek', 'coordinatoren_logboek', 'acties', 'metingen_diep_ondiep',
        'metingen_coordinatoren', 'coordinatoren_checklist', 'coordinatoren_daggegevens',
        'metingen_peuterbad', 'verbruik_diep_ondiep', 'verwarmings_systeem_diep_ondiep',
        'waterbeheer_dienst', 'limieten', 'gebruiker_rollen', 'gebruikers',
    ];

    /** Expliciete export-queries (bad_id → bad_naam, kolomvolgorde); fallback = SELECT *. */
    private const EXPORT_QUERIES = [
        'logboek' => 'SELECT id, datum, tijdstip, auteur, tekst FROM logboek ORDER BY datum DESC, tijdstip ASC',
        'coordinatoren_logboek' => 'SELECT id, datum, tijdstip, auteur, tekst FROM coordinatoren_logboek ORDER BY datum DESC, tijdstip ASC',
        'metingen_diep_ondiep' => 'SELECT m.id, b.naam AS bad_naam, m.datum, m.ph_waarde, m.chloor_waarde, m.temperatuur, m.flow, m.filter_druk_in, m.filter_druk_uit, m.kathodische_bescherming_links, m.kathodische_bescherming_rechts FROM metingen_diep_ondiep m JOIN baden b ON m.bad_id = b.id ORDER BY m.datum DESC',
        'metingen_peuterbad' => 'SELECT m.id, b.naam AS bad_naam, m.datum, m.ph_waarde, m.chloor_waarde, m.flow, m.filter_druk_in, m.water, m.chemicalien_chloor, m.chemicalien_zwavelzuur FROM metingen_peuterbad m JOIN baden b ON m.bad_id = b.id ORDER BY m.datum DESC',
        'metingen_coordinatoren' => 'SELECT mc.id, b.naam AS bad_naam, mc.datum, mc.tijdstip, mc.ph_waarde, mc.chloor_vrij, mc.chloor_totaal, mc.watertemperatuur, mc.bodem_zichtbaar, mc.bad_gebruikt FROM metingen_coordinatoren mc JOIN baden b ON mc.bad_id = b.id ORDER BY mc.datum DESC, mc.tijdstip ASC',
        'coordinatoren_checklist' => 'SELECT datum, proef_waterspeel, proef_spraypark, proef_douches, proef_glijbaan, auteur FROM coordinatoren_checklist ORDER BY datum DESC',
        'coordinatoren_daggegevens' => 'SELECT datum, lucht_temperatuur, bezoekers_vandaag, auteur FROM coordinatoren_daggegevens ORDER BY datum DESC',
        'waterbeheer_dienst' => 'SELECT datum, dienst_1, dienst_2 FROM waterbeheer_dienst ORDER BY datum DESC',
        'verbruik_diep_ondiep' => 'SELECT datum, Flocculant, water_diep, water_ondiep, water_totaal, elektriciteit_nacht, elektriciteit_dag, gas, chemicalien_chloor, chemicalien_zwavelzuur FROM verbruik_diep_ondiep ORDER BY datum DESC',
        'verwarmings_systeem_diep_ondiep' => 'SELECT datum, verwarming_status_1, verwarming_status_2, verwarming_status_3, verwarming_status_4, verwarming_druk_ok, verwarming_visuele_controle FROM verwarmings_systeem_diep_ondiep ORDER BY datum DESC',
        'acties' => 'SELECT a.id, b.naam AS bad_naam, a.datum, a.beschrijving, a.actie_type, a.opgelost, a.opgelost_op, a.created_at FROM acties a JOIN baden b ON a.bad_id = b.id ORDER BY a.datum DESC',
        // Expliciete kolomlijst: NOOIT de wachtwoord-hash exporteren (de SELECT *-fallback
        // zou dat wél doen). Rollen zitten in gebruiker_rollen, niet hier.
        'gebruikers' => 'SELECT id, voornaam, achternaam, inlognaam FROM gebruikers ORDER BY id',
    ];

    /** Standaardbaden (bekkens) — de vaste referentiedata waar metingen naar verwijzen. */
    private const DEFAULT_BADEN = ['Diep', 'Ondiep', 'Peuterbad'];

    public function __construct(
        private PDO $pdo,
        private ILimietenRepository $limietenRepo,
        private IGebruikersRepository $gebruikersRepo,
        private IRollenRepository $rollenRepo,
        private IConfiguratieRepository $configuratieRepo,
    ) {
    }

    public function exportRows(string $tabel): array
    {
        $query = self::EXPORT_QUERIES[$tabel] ?? "SELECT * FROM $tabel";

        return $this->pdo->query($query)->fetchAll();
    }

    public function runInitSql(): void
    {
        $sql = file_get_contents($this->vindInitSql());

        // Commentaarregels (-- ...) eruit, daarna naïef op ';' splitsen — exact zoals Node.
        $regels = [];
        foreach (preg_split('/\n/', $sql) as $line) {
            if (strncmp(ltrim($line), '--', 2) !== 0) {
                $regels[] = $line;
            }
        }
        foreach (explode(';', implode("\n", $regels)) as $stmt) {
            $stmt = trim($stmt);
            if ($stmt === '') {
                continue;
            }
            try {
                $this->pdo->exec($stmt);
            } catch (\Throwable $e) {
                error_log('init.sql statement warning: ' . substr($e->getMessage(), 0, 120));
            }
        }
    }

    public function truncate(string $tabel): void
    {
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        $this->pdo->exec("TRUNCATE TABLE $tabel");
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    }

    public function truncateAll(): void
    {
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        foreach (self::ALL_DATA_TABLES as $tabel) {
            try {
                $this->pdo->exec("TRUNCATE TABLE $tabel");
            } catch (\Throwable $e) {
                error_log("truncateAll: skipping $tabel: " . substr($e->getMessage(), 0, 80));
            }
        }
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    }

    public function seedAllDefaults(): void
    {
        // Volgorde respecteert afhankelijkheden: baden bestaat vóór metingen-FK's, en
        // rollen worden gezaaid vóór gebruikers (die koppelen aan rollen op naam).
        $this->seedBaden();
        $this->rollenRepo->seedDefaults();
        $this->configuratieRepo->seedDefaults();
        $this->limietenRepo->seedDefaults();
        $this->gebruikersRepo->seedDefaults();
    }

    /**
     * Genereer realistische voorbeelddata voor elke dag in [$van, $tot] (test-hulp).
     * Upsert per dag (ON DUPLICATE KEY UPDATE) zodat het veilig herhaalbaar is en op
     * bestaande data gedraaid kan worden. Waarden variëren vloeiend (sinus) en blijven
     * binnen de standaard grenswaarden, zodat de trendgrafieken er zinvol uitzien.
     * Alle rijen krijgen auteur 'Voorbeelddata' zodat ze herkenbaar zijn.
     *
     * @return int het aantal gezaaide dagen
     */
    public function genereerVoorbeelddata(string $van, string $tot): int
    {
        $this->seedBaden();
        $diepId = $this->getBadId('Diep');
        $ondiepId = $this->getBadId('Ondiep');
        $peuterId = $this->getBadId('Peuterbad');

        $upsert = function (string $tabel, array $kolommen): \PDOStatement {
            $cols = implode(', ', $kolommen);
            $ph = implode(', ', array_fill(0, count($kolommen), '?'));
            $upd = implode(', ', array_map(static fn (string $c): string => "$c = VALUES($c)", $kolommen));

            return $this->pdo->prepare("INSERT INTO $tabel ($cols) VALUES ($ph) ON DUPLICATE KEY UPDATE $upd");
        };

        $groot = $upsert('metingen_diep_ondiep', [
            'bad_id', 'datum', 'ph_waarde', 'chloor_waarde', 'temperatuur', 'flow',
            'filter_druk_in', 'filter_druk_uit', 'kathodische_bescherming_links',
            'kathodische_bescherming_rechts', 'auteur',
        ]);
        $peuter = $upsert('metingen_peuterbad', [
            'bad_id', 'datum', 'ph_waarde', 'chloor_waarde', 'flow', 'filter_druk_in',
            'water', 'chemicalien_chloor', 'chemicalien_zwavelzuur', 'auteur',
        ]);
        $verbruik = $upsert('verbruik_diep_ondiep', [
            'datum', 'Flocculant', 'water_diep', 'water_ondiep', 'water_totaal',
            'elektriciteit_nacht', 'elektriciteit_dag', 'gas', 'chemicalien_chloor',
            'chemicalien_zwavelzuur', 'auteur',
        ]);
        $verwarming = $upsert('verwarmings_systeem_diep_ondiep', [
            'datum', 'verwarming_status_1', 'verwarming_status_2', 'verwarming_status_3',
            'verwarming_status_4', 'verwarming_druk_ok', 'verwarming_visuele_controle', 'auteur',
        ]);
        $coord = $upsert('metingen_coordinatoren', [
            'bad_id', 'datum', 'tijdstip', 'auteur', 'ph_waarde', 'chloor_waarde',
            'chloor_vrij', 'chloor_totaal', 'chloor_gebonden', 'watertemperatuur',
            'bodem_zichtbaar', 'bad_gebruikt',
        ]);
        $daggegevens = $upsert('coordinatoren_daggegevens', [
            'datum', 'lucht_temperatuur', 'bezoekers_vandaag', 'auteur',
        ]);
        $checklist = $upsert('coordinatoren_checklist', [
            'datum', 'proef_waterspeel', 'proef_spraypark', 'proef_douches', 'proef_glijbaan', 'auteur',
        ]);
        $dienst = $upsert('waterbeheer_dienst', ['datum', 'dienst_1', 'dienst_2']);
        $logboek = $upsert('logboek', ['datum', 'tijdstip', 'auteur', 'tekst']);
        $coordLogboek = $upsert('coordinatoren_logboek', ['datum', 'tijdstip', 'auteur', 'tekst']);

        // Vloeiende variatie rond een basiswaarde, afgekapt binnen [min,max].
        $golf = static function (float $basis, float $amp, int $i, float $periode, float $faseStap, float $min, float $max, int $decimalen = 2): float {
            $w = $basis + $amp * sin($i / $periode + $faseStap);

            return round(max($min, min($max, $w)), $decimalen);
        };

        $auteur = 'Voorbeelddata';
        $start = new \DateTimeImmutable($van);
        $eind = new \DateTimeImmutable($tot);
        $dagen = 0;

        for ($d = $start, $i = 0; $d <= $eind; $d = $d->modify('+1 day'), $i++) {
            $datum = $d->format('Y-m-d');

            // ── Metingen Diep / Ondiep ──────────────────────────────────────
            $groot->execute([
                $diepId, $datum,
                $golf(7.2, 0.18, $i, 4, 0, 7.0, 7.6),
                $golf(1.0, 0.28, $i, 3, 0, 0.5, 1.5),
                $golf(28.0, 0.8, $i, 6, 0, 20, 30, 1),
                (int) $golf(350, 70, $i, 5, 0, 250, 450, 0),
                $golf(0.8, 0.25, $i, 4, 0, 0.2, 1.5),
                $golf(0.6, 0.2, $i, 4, 0.5, 0.2, 1.5),
                $golf(1.2, 0.4, $i, 7, 0, 0.2, 2.5),
                $golf(1.3, 0.35, $i, 7, 1, 0.2, 2.5),
                $auteur,
            ]);
            $groot->execute([
                $ondiepId, $datum,
                $golf(7.25, 0.15, $i, 4, 1, 7.0, 7.6),
                $golf(0.95, 0.25, $i, 3, 1, 0.5, 1.5),
                $golf(27.5, 0.7, $i, 6, 1, 20, 30, 1),
                (int) $golf(85, 20, $i, 5, 1, 50, 120, 0),
                $golf(0.75, 0.22, $i, 4, 1, 0.2, 1.5),
                $golf(0.55, 0.18, $i, 4, 1.5, 0.2, 1.5),
                null, null, // kathodische bescherming hoort alleen bij Diep
                $auteur,
            ]);

            // ── Metingen Peuterbad ──────────────────────────────────────────
            $peuter->execute([
                $peuterId, $datum,
                $golf(7.2, 0.15, $i, 4, 2, 7.0, 7.6),
                $golf(1.0, 0.2, $i, 3, 2, 0.5, 1.5),
                (int) $golf(6, 2, $i, 5, 2, 3, 10, 0),
                $golf(0.8, 0.2, $i, 4, 2, 0.2, 1.5),
                2000 + $i * 8,          // watermeter (cumulatief)
                10 + (int) round(2 * sin($i / 6)), // chloorvat (L)
                5 + (int) round(1 * sin($i / 6)),  // zwavelzuurvat (L)
                $auteur,
            ]);

            // ── Verbruik (cumulatieve meterstanden, oplopend) ───────────────
            $waterDiep = 100000 + $i * 45;
            $waterOndiep = 60000 + $i * 28;
            $verbruik->execute([
                $datum,
                15 + (int) round(3 * sin($i / 8)),   // Flocculant (L)
                $waterDiep, $waterOndiep, $waterDiep + $waterOndiep,
                200000 + $i * 85,                     // elektra nacht (kWh)
                300000 + $i * 120,                    // elektra dag (kWh)
                50000 + $i * 30,                      // gas (m³)
                180 + (int) round(15 * sin($i / 6)),  // chloor (L)
                45 + (int) round(8 * sin($i / 6)),    // zwavelzuur (L)
                $auteur,
            ]);

            // ── Verwarmingssysteem (meestal alles ok) ───────────────────────
            $ok = ($i % 11 === 0) ? 0 : 1; // af en toe een storing
            $verwarming->execute([$datum, 1, 1, $ok, 1, 1, 1, $auteur]);

            // ── Coördinatoren-metingen (één blok per dag, per bad) ──────────
            foreach ([$diepId, $ondiepId, $peuterId] as $k => $badId) {
                $vrij = $golf(1.0, 0.25, $i, 3, $k * 0.5, 0.5, 1.5);
                $totaal = round(min(3.5, $vrij + 0.4 + 0.1 * sin($i / 5)), 2);
                $coord->execute([
                    $badId, $datum, '10:00:00', $auteur,
                    $golf(7.2, 0.18, $i, 4, $k * 0.5, 7.0, 7.6),
                    $golf(1.0, 0.2, $i, 3, $k * 0.5, 0.5, 1.5),
                    $vrij, $totaal, round($totaal - $vrij, 2),
                    $golf(28.0, 0.8, $i, 6, $k * 0.5, 20, 30, 1),
                    // bodem_zichtbaar alleen voor Diep/Ondiep, bad_gebruikt alleen voor Peuterbad.
                    $badId === $peuterId ? null : 1,
                    $badId === $peuterId ? 1 : null,
                ]);
            }

            // ── Dag-gegevens + checklist + dienst ───────────────────────────
            $daggegevens->execute([
                $datum,
                $golf(22, 6, $i, 10, 0, 5, 35, 1),
                max(0, (int) round(200 + 150 * sin($i / 9))),
                $auteur,
            ]);
            $checklist->execute([$datum, 1, 1, 1, ($i % 7 === 0) ? 0 : 1, $auteur]);
            $dienst->execute([$datum, 'Paul Heijmans', 'Jan Jansen']);

            // ── Logboekregels (niet elke dag) ───────────────────────────────
            if ($i % 5 === 0) {
                $logboek->execute([$datum, "$datum 09:30:00", $auteur, "Voorbeeld-logboekregel waterbeheer voor $datum."]);
            }
            if ($i % 7 === 0) {
                $coordLogboek->execute([$datum, "$datum 11:00:00", $auteur, "Voorbeeld-logboekregel coördinatoren voor $datum."]);
            }

            $dagen++;
        }

        return $dagen;
    }

    /** Zaai de standaardbaden (idempotent, niet-destructief). */
    private function seedBaden(): void
    {
        $stmt = $this->pdo->prepare('INSERT IGNORE INTO baden (naam) VALUES (?)');
        foreach (self::DEFAULT_BADEN as $naam) {
            $stmt->execute([$naam]);
        }
    }

    public function herstelStandaardGebruikers(): void
    {
        // Ruim eerst verweesde rolkoppelingen op: bij een losse TRUNCATE van
        // `gebruikers` blijven die staan (TRUNCATE voert de ON DELETE CASCADE niet
        // uit). Daarna zaaien we de standaardgebruikers opnieuw; rollen/rol_rechten
        // blijven bij truncateAll ongemoeid, dus de rolkoppeling slaagt.
        $this->pdo->exec('DELETE FROM gebruiker_rollen');
        $this->gebruikersRepo->seedDefaults();
    }

    public function getBadId(string $badNaam): ?int
    {
        $stmt = $this->pdo->prepare('SELECT id FROM baden WHERE naam = ?');
        $stmt->execute([$badNaam]);
        $rij = $stmt->fetch();

        return $rij !== false ? (int) $rij['id'] : null;
    }

    public function importRow(string $actualTabel, array $columns, array $values): void
    {
        $cols = implode(', ', $columns);
        $plaatshouders = implode(', ', array_fill(0, count($columns), '?'));
        $updates = implode(', ', array_map(static fn (string $c): string => "$c = VALUES($c)", $columns));
        $this->pdo->prepare(
            "INSERT INTO $actualTabel ($cols) VALUES ($plaatshouders) ON DUPLICATE KEY UPDATE $updates",
        )->execute($values);
    }

    public function setForeignKeyChecks(bool $on): void
    {
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = ' . ($on ? '1' : '0'));
    }

    /** Zoek init.sql: repo-root (dev/Docker) of meegeleverd in php/ (deploy). */
    private function vindInitSql(): string
    {
        $kandidaten = [
            dirname(__DIR__, 3) . '/init.sql', // repo-root
            dirname(__DIR__, 2) . '/init.sql', // php/init.sql (kopieer hierheen bij deploy)
        ];
        foreach ($kandidaten as $pad) {
            if (is_file($pad)) {
                return $pad;
            }
        }
        throw new AppError('init.sql niet gevonden (verwacht in de project-root of in php/).', 500);
    }
}
