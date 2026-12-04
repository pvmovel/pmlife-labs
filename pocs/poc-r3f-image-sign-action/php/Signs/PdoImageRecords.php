<?php
declare(strict_types=1);

namespace Poc\ImageSign;

use PDO;

final class PdoImageRecords implements ImageRecords
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    public function add(int $tenantId, array $row): void
    {
        $this->pdo->prepare('INSERT INTO poc_is_images (id, tenant_id, storage_key, mime, size_bytes, width, height, sha256, name, origin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            ->execute([$row['id'], $tenantId, $row['key'], $row['mime'], $row['size'], $row['width'], $row['height'], $row['sha256'], $row['name'], $row['origin']]);
    }

    /** @return array<string, mixed>|null */
    public function find(int $tenantId, string $id): ?array
    {
        $stmt = $this->pdo->prepare('SELECT * FROM poc_is_images WHERE tenant_id = ? AND id = ?');
        $stmt->execute([$tenantId, $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }
}
