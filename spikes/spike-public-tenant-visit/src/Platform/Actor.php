<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Platform;

/** Quem pede a mudança, como a sessão do PMLife diria: a pessoa, o papel e a instituição da sessão. */
final class Actor
{
    public function __construct(
        public readonly int $id,
        public readonly string $role,
        public readonly string $tenantSlug,
    ) {
    }
}
