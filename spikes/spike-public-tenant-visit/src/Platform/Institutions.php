<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Platform;

use PDO;

/** O cadastro das instituições, no banco da plataforma (tabelas qualificadas: a conexão serve a todos os bancos). */
final class Institutions
{
    /** O slug como no PMLife: letra minúscula no começo, depois letras, números e hífen (2 a 20). */
    public const SLUG_PATTERN = '/^[a-z][a-z0-9-]{1,19}$/';

    public function __construct(private readonly PDO $pdo, private readonly string $platform)
    {
    }

    public function bySlug(string $slug): ?Institution
    {
        if (preg_match(self::SLUG_PATTERN, $slug) !== 1) {
            return null;
        }
        $st = $this->pdo->prepare("SELECT id, slug, name, active, public_listed, db_state FROM `{$this->platform}`.`tenants` WHERE slug = ?");
        $st->execute([$slug]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : self::institution($row);
    }

    /**
     * As instituições que o visitante pode visitar, por nome. Só o slug e o nome saem daqui: nada de contagem de
     * pessoas, datas ou id (o id não aparece em nenhuma resposta pública).
     *
     * @return list<array{slug: string, name: string}>
     */
    public function visitable(): array
    {
        $st = $this->pdo->query("SELECT slug, name FROM `{$this->platform}`.`tenants` WHERE public_listed = 1 AND active = 1 AND db_state = 'active' ORDER BY name, slug");
        return array_map(static fn (array $r): array => ['slug' => (string) $r['slug'], 'name' => (string) $r['name']], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    /** @param array<string, mixed> $row */
    private static function institution(array $row): Institution
    {
        return new Institution((int) $row['id'], (string) $row['slug'], (string) $row['name'], (int) $row['active'] === 1, (int) $row['public_listed'] === 1, $row['db_state'] === 'active');
    }
}
