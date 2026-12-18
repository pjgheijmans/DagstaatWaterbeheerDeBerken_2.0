<?php

declare(strict_types=1);

namespace Zwembad\Controllers;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Zwembad\Support\Json;

/**
 * Port van backend/routes/versie.ts + versie.ts. Publieke versie-endpoint:
 * code-versie + git-commit (uit GIT_COMMIT). Geen auth — de frontend toont de
 * versie in de kop nog vóór het inloggen.
 *   GET /api/versie → { versie, commit }
 *
 * De versie komt primair uit backend/composer.json ("version"): dat bestand hoort
 * bij de backend en wordt dus altijd mee-gedeployed naar de host. package.json
 * (repo-root) wordt níét naar gedeelde hosting geüpload (zie docs/deployment.md),
 * dus dat blijft enkel een dev-fallback.
 */
class VersieController
{
    public function get(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::write($response, [
            'versie' => self::leesVersie(),
            'commit' => getenv('GIT_COMMIT') ?: 'onbekend',
        ]);
    }

    private static function leesVersie(): string
    {
        $bronnen = [
            dirname(__DIR__, 2) . '/composer.json', // backend/composer.json — altijd aanwezig op de host
            dirname(__DIR__, 3) . '/package.json',  // repo-root (dev/Docker)
            dirname(__DIR__, 2) . '/package.json',  // dev-fallback
        ];
        foreach ($bronnen as $pad) {
            if (is_file($pad)) {
                $pkg = json_decode((string) file_get_contents($pad), true);
                if (is_array($pkg) && isset($pkg['version']) && $pkg['version'] !== '') {
                    return (string) $pkg['version'];
                }
            }
        }

        return 'onbekend';
    }
}
