<?php
declare(strict_types=1);

namespace Poc\ImageSign;

use PDO;

/**
 * A reserva num UPDATE só, com a condição no WHERE (used + n <= quota): o banco trava a linha, e o segundo envio
 * enxerga o uso já somado. Igual no MySQL 5.7 e no 8.4, sem SELECT ... FOR UPDATE (a técnica do spike da US62).
 */
final class PdoQuotaStore implements QuotaStore
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    public function setQuota(int $tenantId, int $quotaBytes): void
    {
        $this->pdo->prepare('INSERT INTO poc_is_quota (tenant_id, quota_bytes, used_bytes) VALUES (?, ?, 0) ON DUPLICATE KEY UPDATE quota_bytes = VALUES(quota_bytes)')
            ->execute([$tenantId, $quotaBytes]);
    }

    public function reserve(int $tenantId, int $bytes): bool
    {
        $stmt = $this->pdo->prepare('UPDATE poc_is_quota SET used_bytes = used_bytes + ? WHERE tenant_id = ? AND used_bytes + ? <= quota_bytes');
        $stmt->execute([$bytes, $tenantId, $bytes]);
        return $stmt->rowCount() === 1;
    }

    public function release(int $tenantId, int $bytes): void
    {
        $this->pdo->prepare('UPDATE poc_is_quota SET used_bytes = CASE WHEN used_bytes >= ? THEN used_bytes - ? ELSE 0 END WHERE tenant_id = ?')
            ->execute([$bytes, $bytes, $tenantId]);
    }

    public function usage(int $tenantId): array
    {
        $stmt = $this->pdo->prepare('SELECT used_bytes, quota_bytes FROM poc_is_quota WHERE tenant_id = ?');
        $stmt->execute([$tenantId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row === false ? ['used' => 0, 'quota' => 0] : ['used' => (int) $row['used_bytes'], 'quota' => (int) $row['quota_bytes']];
    }
}
