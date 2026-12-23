<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Visit;

/**
 * Os documentos da plataforma (no PMLife, os arquivos do build): a sede padrão e os cursos-modelo por versão. Aqui
 * são inventados, só com o que o spike precisa conferir.
 */
final class PlatformCatalog
{
    /** @param array<string, array<int, array<string, mixed>>> $courses id ➔ versão ➔ documento */
    public function __construct(private readonly array $headquarters, private readonly array $courses)
    {
    }

    /** @return array<string, mixed> */
    public function headquarters(): array
    {
        return $this->headquarters;
    }

    /** @return array<string, mixed>|null */
    public function course(string $id, int $version): ?array
    {
        return $this->courses[$id][$version] ?? null;
    }
}
