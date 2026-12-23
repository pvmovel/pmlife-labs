<?php
declare(strict_types=1);

// O ponto que monta as peças (Composition Root do spike): a conexão única, o cadastro, a marcação, o resolver da
// visita, o limite por IP e a API pública.
require_once __DIR__ . '/bootstrap.php';

use Spike\PublicVisit\Http\RateLimiter;
use Spike\PublicVisit\Http\VisitApi;
use Spike\PublicVisit\Platform\Institutions;
use Spike\PublicVisit\Platform\PublicListing;
use Spike\PublicVisit\Visit\PlatformCatalog;
use Spike\PublicVisit\Visit\VisitResolver;

/** @return array{institutions: Institutions, listing: PublicListing, api: VisitApi} */
function spike_public_visit(PDO $pdo, string $platformDatabase, PlatformCatalog $catalog, int $limitPerMinute, string $salt): array
{
    $institutions = new Institutions($pdo, $platformDatabase);
    $listing = new PublicListing($pdo, $institutions, $platformDatabase);
    $limiter = new RateLimiter($pdo, $platformDatabase, $limitPerMinute, $salt);
    $api = new VisitApi($pdo, $institutions, new VisitResolver($institutions), $catalog, $limiter);
    return ['institutions' => $institutions, 'listing' => $listing, 'api' => $api];
}
