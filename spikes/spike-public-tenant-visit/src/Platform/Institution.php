<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Platform;

/** Uma instituição do cadastro da plataforma. */
final class Institution
{
    public function __construct(
        public readonly int $id,
        public readonly string $slug,
        public readonly string $name,
        public readonly bool $active,
        public readonly bool $publicListed,
        public readonly bool $databaseActive,
    ) {
    }

    /** Pode ser visitada: pública, ativa e com o banco ligado. Qualquer outro caso é igual a não existir. */
    public function visitable(): bool
    {
        return $this->publicListed && $this->active && $this->databaseActive;
    }
}
