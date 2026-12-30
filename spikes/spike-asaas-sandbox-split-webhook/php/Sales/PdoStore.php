<?php
declare(strict_types=1);

namespace Spike\Sales;

use PDO;
use PDOException;

/**
 * A venda no banco da instituição (MySQL 5.7 da hospedagem e 8.4), como no produto: toda tabela com tenant_id, o
 * dinheiro em centavos (INT), a chave do gateway cifrada e o CPF só mascarado. O id do evento é a chave primária de
 * spike_sales_events: o webhook repetido bate na chave e não aplica o efeito duas vezes.
 */
final class PdoStore implements SalesStore
{
    private const PURCHASE_COLUMNS = ['tenant_id', 'offer_id', 'session_key', 'payer', 'buyer_name', 'buyer_cpf_mask', 'amount_cents', 'revshare_bp', 'state', 'payment_id', 'invoice_url', 'access_until', 'revoke_certificate', 'net_cents', 'pmlife_cents', 'created_at', 'updated_at'];

    public function __construct(private readonly PDO $pdo)
    {
    }

    public function atomic(callable $fn): mixed
    {
        if ($this->pdo->inTransaction()) {
            return $fn();
        }
        $this->pdo->beginTransaction();
        try {
            $out = $fn();
            $this->pdo->commit();
            return $out;
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    public function institution(int $tenantId): ?array
    {
        $st = $this->pdo->prepare('SELECT account_id, wallet_id, api_key_cipher, pmlife_wallet_id FROM spike_sales_gateway_accounts WHERE tenant_id = ?');
        $st->execute([$tenantId]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    public function saveInstitution(int $tenantId, array $row): void
    {
        $this->pdo->prepare('INSERT INTO spike_sales_gateway_accounts (tenant_id, account_id, wallet_id, api_key_cipher, pmlife_wallet_id) VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE account_id = VALUES(account_id), wallet_id = VALUES(wallet_id), api_key_cipher = VALUES(api_key_cipher), pmlife_wallet_id = VALUES(pmlife_wallet_id)')
            ->execute([$tenantId, $row['account_id'], $row['wallet_id'], $row['api_key_cipher'], $row['pmlife_wallet_id']]);
    }

    public function saveOffer(int $tenantId, string $offerId, string $title, array $offer): void
    {
        $this->pdo->prepare('INSERT INTO spike_sales_offers (tenant_id, id, title, item, full_cents, current_cents, floor_cents, access_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE title = VALUES(title), item = VALUES(item), full_cents = VALUES(full_cents), current_cents = VALUES(current_cents), floor_cents = VALUES(floor_cents), access_days = VALUES(access_days)')
            ->execute([$tenantId, $offerId, $title, $offer['item'], $offer['fullCents'], $offer['currentCents'], $offer['floorCents'], $offer['accessDays']]);
    }

    public function offer(int $tenantId, string $offerId): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM spike_sales_offers WHERE tenant_id = ? AND id = ?');
        $st->execute([$tenantId, $offerId]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : self::offerRow($row);
    }

    public function offers(int $tenantId): array
    {
        $st = $this->pdo->prepare('SELECT * FROM spike_sales_offers WHERE tenant_id = ? ORDER BY id');
        $st->execute([$tenantId]);
        return array_map([self::class, 'offerRow'], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    public function createPurchase(array $row): void
    {
        $cols = array_merge(['id'], self::PURCHASE_COLUMNS);
        $this->pdo->prepare('INSERT INTO spike_sales_purchases (' . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')')
            ->execute(array_map(static fn (string $c) => self::db($row[$c] ?? null), $cols));
    }

    public function purchase(string $id): ?array
    {
        return $this->one('SELECT * FROM spike_sales_purchases WHERE id = ?', [$id]);
    }

    public function purchaseByPayment(string $paymentId): ?array
    {
        return $this->one('SELECT * FROM spike_sales_purchases WHERE payment_id = ?', [$paymentId]);
    }

    public function updatePurchase(string $id, array $fields): void
    {
        $fields = array_intersect_key($fields, array_flip(self::PURCHASE_COLUMNS));
        if ($fields === []) {
            return;
        }
        $set = implode(', ', array_map(static fn (string $c): string => "{$c} = ?", array_keys($fields)));
        $this->pdo->prepare("UPDATE spike_sales_purchases SET {$set} WHERE id = ?")->execute([...array_map([self::class, 'db'], array_values($fields)), $id]);
    }

    public function purchasesOf(string $sessionKey): array
    {
        $st = $this->pdo->prepare('SELECT * FROM spike_sales_purchases WHERE session_key = ? ORDER BY created_at DESC, id DESC');
        $st->execute([$sessionKey]);
        return array_map([self::class, 'purchaseRow'], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    public function countSince(string $since): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM spike_sales_purchases WHERE created_at >= ?');
        $st->execute([$since]);
        return (int) $st->fetchColumn();
    }

    public function recordEvent(string $eventId, int $tenantId, string $paymentId, string $event, string $now): bool
    {
        try {
            $this->pdo->prepare('INSERT INTO spike_sales_events (event_id, tenant_id, payment_id, event, received_at) VALUES (?, ?, ?, ?, ?)')
                ->execute([$eventId, $tenantId, $paymentId, $event, $now]);
            return true;
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                return false;
            }
            throw $e;
        }
    }

    /** @return array<string, mixed>|null */
    private function one(string $sql, array $args): ?array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($args);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : self::purchaseRow($row);
    }

    private static function db(mixed $v): mixed
    {
        return is_bool($v) ? (int) $v : $v;
    }

    /** @param array<string, mixed> $r */
    private static function offerRow(array $r): array
    {
        return ['id' => $r['id'], 'title' => $r['title'], 'item' => $r['item'], 'fullCents' => (int) $r['full_cents'], 'currentCents' => (int) $r['current_cents'], 'floorCents' => (int) $r['floor_cents'], 'accessDays' => $r['access_days'] === null ? null : (int) $r['access_days']];
    }

    /** @param array<string, mixed> $r */
    private static function purchaseRow(array $r): array
    {
        foreach (['tenant_id', 'amount_cents', 'revshare_bp'] as $c) {
            $r[$c] = (int) $r[$c];
        }
        foreach (['net_cents', 'pmlife_cents'] as $c) {
            $r[$c] = $r[$c] === null ? null : (int) $r[$c];
        }
        $r['revoke_certificate'] = (bool) $r['revoke_certificate'];
        return $r;
    }
}
