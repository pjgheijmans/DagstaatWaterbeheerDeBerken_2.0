<?php

declare(strict_types=1);

namespace Zwembad\Tests\Unit\Controllers;

use Zwembad\Services\IDatabaseService;
use Zwembad\Tests\Support\AppTestCase;

final class DatabaseControllerTest extends AppTestCase
{
    public function testTruncateOngeldigeTabelnaam400(): void
    {
        $svc = $this->createMock(IDatabaseService::class);
        $svc->expects(self::never())->method('truncate');
        $this->override(IDatabaseService::class, $svc);

        $res = $this->dispatch('POST', '/api/database/truncate/robert_drop_tables', [
            'gebruiker' => $this->gebruiker(['beheer' => 'schrijven']),
        ]);

        self::assertSame(400, $res->getStatusCode());
        self::assertSame('Ongeldige tabelnaam', $this->json($res)['error']);
    }

    public function testTruncateGeldigeTabel(): void
    {
        $svc = $this->createMock(IDatabaseService::class);
        $svc->expects(self::once())->method('truncate')->with('logboek');
        $this->override(IDatabaseService::class, $svc);

        $res = $this->dispatch('POST', '/api/database/truncate/logboek', [
            'gebruiker' => $this->gebruiker(['beheer' => 'schrijven']),
        ]);

        self::assertSame(200, $res->getStatusCode());
        self::assertSame('success', $this->json($res)['status']);
    }

    public function testExportLegeTabel404(): void
    {
        $svc = $this->createMock(IDatabaseService::class);
        $svc->method('exporteerCsv')->willReturn(null);
        $this->override(IDatabaseService::class, $svc);

        $res = $this->dispatch('GET', '/api/database/export/logboek', ['gebruiker' => $this->gebruiker(['beheer' => 'lezen'])]);

        self::assertSame(404, $res->getStatusCode());
    }

    public function testExportCsv(): void
    {
        $svc = $this->createMock(IDatabaseService::class);
        $svc->method('exporteerCsv')->willReturn("id;tekst\r\n1;hoi\r\n");
        $this->override(IDatabaseService::class, $svc);

        $res = $this->dispatch('GET', '/api/database/export/logboek', ['gebruiker' => $this->gebruiker(['beheer' => 'lezen'])]);

        self::assertSame(200, $res->getStatusCode());
        self::assertStringContainsString('text/csv', $res->getHeaderLine('Content-Type'));
        self::assertSame("id;tekst\r\n1;hoi\r\n", (string) $res->getBody());
    }

    public function testVoorbeelddataBepaaltBereikServerSide(): void
    {
        $patroon = '/^\d{4}-\d{2}-\d{2}$/';
        $svc = $this->createMock(IDatabaseService::class);
        $svc->expects(self::once())
            ->method('genereerVoorbeelddata')
            ->with(
                self::matchesRegularExpression($patroon),
                self::matchesRegularExpression($patroon),
            )
            ->willReturn(62);
        $this->override(IDatabaseService::class, $svc);

        $res = $this->dispatch('POST', '/api/database/voorbeelddata', [
            'gebruiker' => $this->gebruiker(['beheer' => 'schrijven']),
        ]);

        self::assertSame(200, $res->getStatusCode());
        $body = $this->json($res);
        self::assertSame('success', $body['status']);
        self::assertSame(62, $body['dagen']);
        // van ligt vóór tot (vandaag − 1 maand t/m vandaag + 1 maand).
        self::assertLessThan($body['tot'], $body['van']);
    }

    public function testVoorbeelddataVereistSchrijfrecht(): void
    {
        $svc = $this->createMock(IDatabaseService::class);
        $svc->expects(self::never())->method('genereerVoorbeelddata');
        $this->override(IDatabaseService::class, $svc);

        $res = $this->dispatch('POST', '/api/database/voorbeelddata', [
            'gebruiker' => $this->gebruiker(['beheer' => 'lezen']),
        ]);

        self::assertSame(403, $res->getStatusCode());
    }
}
