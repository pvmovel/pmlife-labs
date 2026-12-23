<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Visit;

use Spike\PublicVisit\Platform\Institution;
use Spike\PublicVisit\Platform\Institutions;
use Spike\PublicVisit\Tenant\TenantDatabaseName;

/**
 * O único caminho da visita até o banco de outra instituição: só devolve o banco depois de conferir no cadastro que
 * ela pode ser visitada. A que não existe, a não pública, a desativada e a sem banco dão o mesmo null, e o banco dela
 * nunca é citado num SQL.
 */
final class VisitResolver
{
    public function __construct(private readonly Institutions $institutions)
    {
    }

    /** @return array{institution: Institution, database: string}|null */
    public function resolve(string $slug): ?array
    {
        $institution = $this->institutions->bySlug($slug);
        if ($institution === null || !$institution->visitable()) {
            return null;
        }
        $database = TenantDatabaseName::for($institution->id);
        return TenantDatabaseName::isValid($database) ? ['institution' => $institution, 'database' => $database] : null;
    }
}
