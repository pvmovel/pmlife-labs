<?php
declare(strict_types=1);

namespace Spike\Sales;

use RuntimeException;

/**
 * A venda da demo num arquivo JSON FORA do webroot, travado com flock: o webhook do Asaas chega sem a sessão do
 * visitante, então a compra não pode ficar só na sessão. Cada operação trava o arquivo; o atomic() trava uma vez para
 * várias operações (como a transação do PdoStore). O arquivo guarda só o CPF mascarado e a chave da instituição cifrada.
 */
final class FileStore implements SalesStore
{
    /** @var array<string, mixed>|null o conteúdo enquanto o arquivo está travado */
    private ?array $data = null;

    public function __construct(private readonly string $file)
    {
        $dir = dirname($file);
        if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
            throw new RuntimeException('STORE_UNAVAILABLE');
        }
    }

    public function atomic(callable $fn): mixed
    {
        if ($this->data !== null) {
            return $fn();
        }
        $h = @fopen($this->file, 'c+');
        if ($h === false) {
            throw new RuntimeException('STORE_UNAVAILABLE');
        }
        @chmod($this->file, 0600);
        flock($h, LOCK_EX);
        try {
            $raw = stream_get_contents($h);
            $decoded = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
            $this->data = (is_array($decoded) ? $decoded : []) + ['institutions' => [], 'offers' => [], 'purchases' => [], 'events' => []];
            $out = $fn();
            ftruncate($h, 0);
            rewind($h);
            fwrite($h, (string) json_encode($this->data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
            fflush($h);
            return $out;
        } finally {
            $this->data = null;
            flock($h, LOCK_UN);
            fclose($h);
        }
    }

    public function institution(int $tenantId): ?array
    {
        return $this->atomic(fn () => $this->data['institutions'][(string) $tenantId] ?? null);
    }

    public function saveInstitution(int $tenantId, array $row): void
    {
        $this->atomic(function () use ($tenantId, $row): void {
            $this->data['institutions'][(string) $tenantId] = $row;
        });
    }

    public function saveOffer(int $tenantId, string $offerId, string $title, array $offer): void
    {
        $this->atomic(function () use ($tenantId, $offerId, $title, $offer): void {
            $this->data['offers']["{$tenantId}:{$offerId}"] = ['id' => $offerId, 'title' => $title] + $offer;
        });
    }

    public function offer(int $tenantId, string $offerId): ?array
    {
        return $this->atomic(fn () => $this->data['offers']["{$tenantId}:{$offerId}"] ?? null);
    }

    public function offers(int $tenantId): array
    {
        return $this->atomic(function () use ($tenantId): array {
            $out = [];
            foreach ($this->data['offers'] as $key => $o) {
                if (str_starts_with((string) $key, "{$tenantId}:")) {
                    $out[] = $o;
                }
            }
            usort($out, static fn (array $a, array $b): int => strcmp($a['id'], $b['id']));
            return $out;
        });
    }

    public function createPurchase(array $row): void
    {
        $this->atomic(function () use ($row): void {
            $this->data['purchases'][$row['id']] = $row;
        });
    }

    public function purchase(string $id): ?array
    {
        return $this->atomic(fn () => $this->data['purchases'][$id] ?? null);
    }

    public function purchaseByPayment(string $paymentId): ?array
    {
        return $this->atomic(function () use ($paymentId): ?array {
            foreach ($this->data['purchases'] as $p) {
                if (($p['payment_id'] ?? null) === $paymentId) {
                    return $p;
                }
            }
            return null;
        });
    }

    public function updatePurchase(string $id, array $fields): void
    {
        $this->atomic(function () use ($id, $fields): void {
            if (isset($this->data['purchases'][$id])) {
                $this->data['purchases'][$id] = $fields + $this->data['purchases'][$id];
            }
        });
    }

    public function purchasesOf(string $sessionKey): array
    {
        return $this->atomic(function () use ($sessionKey): array {
            $out = array_values(array_filter($this->data['purchases'], static fn (array $p): bool => $p['session_key'] === $sessionKey));
            usort($out, static fn (array $a, array $b): int => strcmp($b['created_at'] . $b['id'], $a['created_at'] . $a['id']));
            return $out;
        });
    }

    public function countSince(string $since): int
    {
        return $this->atomic(fn () => count(array_filter($this->data['purchases'], static fn (array $p): bool => $p['created_at'] >= $since)));
    }

    public function recordEvent(string $eventId, int $tenantId, string $paymentId, string $event, string $now): bool
    {
        return $this->atomic(function () use ($eventId, $tenantId, $paymentId, $event, $now): bool {
            if (isset($this->data['events'][$eventId])) {
                return false;
            }
            $this->data['events'][$eventId] = ['tenant_id' => $tenantId, 'payment_id' => $paymentId, 'event' => $event, 'received_at' => $now];
            return true;
        });
    }
}
