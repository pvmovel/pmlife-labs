<?php
declare(strict_types=1);

namespace Spike\Subs;

use RuntimeException;

/**
 * As assinaturas da demo num arquivo JSON FORA do webroot, travado com flock (como na US89): o webhook do Asaas chega
 * sem a sessão do visitante. O atomic() trava uma vez para várias operações (como a transação do PdoStore). O arquivo
 * guarda só o CPF mascarado e a chave da instituição cifrada.
 */
final class FileStore implements SubsStore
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
            $this->data = (is_array($decoded) ? $decoded : []) + ['institutions' => [], 'offers' => [], 'contracts' => [], 'charges' => [], 'events' => []];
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

    public function saveOffer(int $tenantId, string $title, array $offer): void
    {
        $this->atomic(function () use ($tenantId, $title, $offer): void {
            $this->data['offers']["{$tenantId}:{$offer['id']}"] = ['title' => $title] + $offer;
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

    public function createContract(array $row): void
    {
        $this->atomic(function () use ($row): void {
            $this->data['contracts'][$row['id']] = $row;
        });
    }

    public function contract(string $id): ?array
    {
        return $this->atomic(fn () => $this->data['contracts'][$id] ?? null);
    }

    public function contractBySubscription(string $subscriptionId): ?array
    {
        return $this->atomic(function () use ($subscriptionId): ?array {
            foreach ($this->data['contracts'] as $c) {
                if (($c['subscription_id'] ?? null) === $subscriptionId) {
                    return $c;
                }
            }
            return null;
        });
    }

    public function updateContract(string $id, array $fields): void
    {
        $this->atomic(function () use ($id, $fields): void {
            if (isset($this->data['contracts'][$id])) {
                $this->data['contracts'][$id] = $fields + $this->data['contracts'][$id];
            }
        });
    }

    public function contractsOf(string $sessionKey): array
    {
        return $this->atomic(function () use ($sessionKey): array {
            $out = array_values(array_filter($this->data['contracts'], static fn (array $c): bool => $c['session_key'] === $sessionKey));
            usort($out, static fn (array $a, array $b): int => strcmp($b['created_at'] . $b['id'], $a['created_at'] . $a['id']));
            return $out;
        });
    }

    public function countSince(string $since): int
    {
        return $this->atomic(fn () => count(array_filter($this->data['contracts'], static fn (array $c): bool => $c['created_at'] >= $since)));
    }

    public function charge(string $paymentId): ?array
    {
        return $this->atomic(fn () => $this->data['charges'][$paymentId] ?? null);
    }

    public function charges(string $contractId): array
    {
        return $this->atomic(function () use ($contractId): array {
            $out = array_values(array_filter($this->data['charges'], static fn (array $x): bool => $x['contract_id'] === $contractId));
            usort($out, static fn (array $a, array $b): int => strcmp($a['due_date'] . $a['payment_id'], $b['due_date'] . $b['payment_id']));
            return $out;
        });
    }

    public function addCharge(array $row): void
    {
        $this->atomic(function () use ($row): void {
            $known = $this->data['charges'][$row['payment_id']] ?? null;
            if ($known === null) {
                $this->data['charges'][$row['payment_id']] = $row;
            } elseif ($known['invoice_url'] === null && $row['invoice_url'] !== null) {
                $this->data['charges'][$row['payment_id']]['invoice_url'] = $row['invoice_url'];
            }
        });
    }

    public function updateCharge(string $paymentId, array $fields): void
    {
        $this->atomic(function () use ($paymentId, $fields): void {
            if (isset($this->data['charges'][$paymentId])) {
                $this->data['charges'][$paymentId] = $fields + $this->data['charges'][$paymentId];
            }
        });
    }

    public function recordEvent(string $eventId, int $tenantId, string $reference, string $event, string $now): bool
    {
        return $this->atomic(function () use ($eventId, $tenantId, $reference, $event, $now): bool {
            if (isset($this->data['events'][$eventId])) {
                return false;
            }
            $this->data['events'][$eventId] = ['tenant_id' => $tenantId, 'reference' => $reference, 'event' => $event, 'received_at' => $now];
            return true;
        });
    }
}
