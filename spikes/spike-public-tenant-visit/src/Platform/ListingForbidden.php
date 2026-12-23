<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Platform;

use RuntimeException;

/** Quem não é master da instituição (nem da plataforma) tentou mudar a marcação: 403 FORBIDDEN na API. */
final class ListingForbidden extends RuntimeException
{
}
