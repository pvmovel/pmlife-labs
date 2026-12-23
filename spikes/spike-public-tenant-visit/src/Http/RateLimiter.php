<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Http;

use PDO;

/**
 * O limite de pedidos por IP numa janela de 1 minuto, no banco da plataforma (o MySQL 5.7 tem o
 * INSERT ... ON DUPLICATE KEY UPDATE; nada de Redis na hospedagem compartilhada). O IP nunca é gravado: o balde é o
 * SHA-256 do IP com o sal do ambiente.
 */
final class RateLimiter
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly string $platform,
        private readonly int $limitPerMinute,
        private readonly string $salt,
    ) {
    }

    /** @return int|null os segundos até a janela seguinte, quando passou do limite; null se pode seguir */
    public function hit(string $ip, int $now): ?int
    {
        $bucket = hash('sha256', $this->salt . '|' . $ip);
        $window = intdiv($now, 60) * 60;
        $st = $this->pdo->prepare("INSERT INTO `{$this->platform}`.`visit_rate_limit` (bucket, window_start, hits) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE hits = hits + 1");
        $st->execute([$bucket, $window]);
        $read = $this->pdo->prepare("SELECT hits FROM `{$this->platform}`.`visit_rate_limit` WHERE bucket = ? AND window_start = ?");
        $read->execute([$bucket, $window]);
        $hits = (int) $read->fetchColumn();
        if ($hits === 1) {
            // A primeira batida da janela limpa as janelas velhas do mesmo balde: a tabela não cresce sem Cron.
            $this->pdo->prepare("DELETE FROM `{$this->platform}`.`visit_rate_limit` WHERE bucket = ? AND window_start < ?")->execute([$bucket, $window]);
        }
        return $hits > $this->limitPerMinute ? $window + 60 - $now : null;
    }
}
