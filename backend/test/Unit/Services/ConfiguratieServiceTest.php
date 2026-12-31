<?php

declare(strict_types=1);

namespace Zwembad\Tests\Unit\Services;

use PHPUnit\Framework\TestCase;
use Zwembad\Errors\AppError;
use Zwembad\Repositories\IConfiguratieRepository;
use Zwembad\Services\ConfiguratieService;

/**
 * Test de seizoens- en validatielogica van ConfiguratieService (#115) met een
 * gemockte repository.
 */
final class ConfiguratieServiceTest extends TestCase
{
    private function service(array $rijen = []): ConfiguratieService
    {
        $repo = $this->createMock(IConfiguratieRepository::class);
        $repo->method('getAll')->willReturn($rijen);

        return new ConfiguratieService($repo);
    }

    public function testGetSeizoenValtTerugOpDefaults(): void
    {
        $seizoen = $this->service()->getSeizoen();

        self::assertSame('2026-04-25', $seizoen['begin']);
        self::assertSame('2026-09-01', $seizoen['eind']);
    }

    public function testGetSeizoenLeestOpgeslagenWaarden(): void
    {
        $seizoen = $this->service([
            ['sleutel' => 'seizoen_begin', 'waarde' => '2027-05-01', 'omschrijving' => null, 'type' => 'datum'],
            ['sleutel' => 'seizoen_eind', 'waarde' => '2027-08-31', 'omschrijving' => null, 'type' => 'datum'],
        ])->getSeizoen();

        self::assertSame('2027-05-01', $seizoen['begin']);
        self::assertSame('2027-08-31', $seizoen['eind']);
    }

    public function testUpdateSeizoenAccepteertGeldigeDatum(): void
    {
        $repo = $this->createMock(IConfiguratieRepository::class);
        $repo->method('getAll')->willReturn([]);
        $repo->expects(self::once())->method('upsert')->with('seizoen_begin', '2026-05-01');

        (new ConfiguratieService($repo))->update('seizoen_begin', '2026-05-01');
    }

    public function testUpdateSeizoenWeigertFormaat(): void
    {
        $this->expectException(AppError::class);
        $this->expectExceptionCode(400);
        $this->service()->update('seizoen_eind', '01-05-2026');
    }

    public function testUpdateSeizoenWeigertOngeldigeKalenderdatum(): void
    {
        $this->expectException(AppError::class);
        $this->expectExceptionCode(400);
        $this->service()->update('seizoen_begin', '2026-02-30');
    }

    public function testUpdateOnbekendeSleutelGeeft404(): void
    {
        $this->expectException(AppError::class);
        $this->expectExceptionCode(404);
        $this->service()->update('onbekend', 'x');
    }
}
