<?php

declare(strict_types=1);

namespace Zwembad\Tests\Integration;

use Zwembad\Repositories\ConfiguratieRepository;
use Zwembad\Repositories\DatabaseRepository;
use Zwembad\Repositories\GebruikersRepository;
use Zwembad\Repositories\LimietenRepository;
use Zwembad\Repositories\RollenRepository;

/**
 * Integratietest voor de voorbeelddata-generator. Gebruikt een 2099-bereik zodat de
 * IntegrationTestCase-opruiming (datum >= 2099-01-01) de rijen automatisch wist.
 */
final class DatabaseVoorbeelddataTest extends IntegrationTestCase
{
    private function repo(): DatabaseRepository
    {
        return new DatabaseRepository(
            self::$pdo,
            new LimietenRepository(self::$pdo),
            new GebruikersRepository(self::$pdo),
            new RollenRepository(self::$pdo),
            new ConfiguratieRepository(self::$pdo),
        );
    }

    private function telRijen(string $tabel, string $van, string $tot): int
    {
        $stmt = self::$pdo->prepare("SELECT COUNT(*) FROM $tabel WHERE datum BETWEEN ? AND ?");
        $stmt->execute([$van, $tot]);

        return (int) $stmt->fetchColumn();
    }

    public function testGenereertDataVoorElkeDagInBereik(): void
    {
        $van = '2099-06-01';
        $tot = '2099-06-03';
        $dagen = $this->repo()->genereerVoorbeelddata($van, $tot);
        self::assertSame(3, $dagen);

        // metingen_diep_ondiep: Diep + Ondiep per dag → 6 rijen.
        self::assertSame(6, $this->telRijen('metingen_diep_ondiep', $van, $tot));

        // Diep-waarden vallen binnen de standaard grenzen; kathodische bescherming is gevuld.
        $diepId = $this->badId('Diep');
        $stmt = self::$pdo->prepare(
            'SELECT ph_waarde, flow, kathodische_bescherming_links
             FROM metingen_diep_ondiep WHERE bad_id = ? AND datum = ?',
        );
        $stmt->execute([$diepId, $van]);
        $diep = $stmt->fetch();
        self::assertGreaterThanOrEqual(6.8, (float) $diep['ph_waarde']);
        self::assertLessThanOrEqual(7.6, (float) $diep['ph_waarde']);
        self::assertGreaterThanOrEqual(250, (int) $diep['flow']);
        self::assertLessThanOrEqual(450, (int) $diep['flow']);
        self::assertNotNull($diep['kathodische_bescherming_links']);

        // Ondiep heeft geen kathodische bescherming (alleen Diep).
        $stmt->execute([$this->badId('Ondiep'), $van]);
        self::assertNull($stmt->fetch()['kathodische_bescherming_links']);

        // Verbruik: 1 rij per dag, meterstanden lopen op in de tijd.
        $eerste = self::$pdo->query("SELECT water_diep FROM verbruik_diep_ondiep WHERE datum = '$van'")->fetchColumn();
        $laatste = self::$pdo->query("SELECT water_diep FROM verbruik_diep_ondiep WHERE datum = '$tot'")->fetchColumn();
        self::assertGreaterThan((int) $eerste, (int) $laatste);

        // Overige tabellen krijgen ook data.
        self::assertSame(3, $this->telRijen('metingen_peuterbad', $van, $tot));
        self::assertSame(3, $this->telRijen('coordinatoren_daggegevens', $van, $tot));
        self::assertSame(3, $this->telRijen('verwarmings_systeem_diep_ondiep', $van, $tot));
        // Coördinator-metingen: 3 baden × 3 dagen.
        self::assertSame(9, $this->telRijen('metingen_coordinatoren', $van, $tot));
    }

    public function testIsHerhaalbaarZonderDuplicaten(): void
    {
        // Upsert: tweemaal draaien levert geen dubbele rijen of fouten op.
        $this->repo()->genereerVoorbeelddata('2099-06-01', '2099-06-02');
        $this->repo()->genereerVoorbeelddata('2099-06-01', '2099-06-02');

        self::assertSame(4, $this->telRijen('metingen_diep_ondiep', '2099-06-01', '2099-06-02'));
    }
}
