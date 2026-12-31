<?php
declare(strict_types=1);

namespace Spike\Subs;

use PDO;
use PDOException;

/**
 * As assinaturas no banco da instituição (MySQL 5.7 da hospedagem e 8.4), como no produto: toda tabela com tenant_id,
 * o dinheiro em centavos (INT), a chave do gateway cifrada e o CPF só mascarado. O id do evento é a chave primária de
 * spike_subs_events (o webhook repetido não aplica o efeito duas vezes), e o id da cobrança é a de spike_subs_charges
 * (a cobrança que chega pelo webhook e pela reconciliação entra uma vez só).
 */
final class PdoStore implements SubsStore
{
    private const CONTRACT_COLUMNS = ['tenant_id', 'offer_id', 'period', 'session_key', 'payer', 'buyer_name', 'buyer_cpf_mask', 'amount_cents', 'revshare_bp', 'subscription_id', 'status', 'revoked', 'cancelled_at', 'created_at', 'updated_at'];
    private const CHARGE_COLUMNS = ['tenant_id', 'contract_id', 'due_date', 'state', 'invoice_url', 'net_cents', 'pmlife_cents', 'updated_at'];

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
        $row = $this->row('SELECT account_id, wallet_id, api_key_cipher, pmlife_wallet_id FROM spike_subs_gateway_accounts WHERE tenant_id = ?', [$tenantId]);
        return $row;
    }

    public function saveInstitution(int $tenantId, array $row): void
    {
        $this->pdo->prepare('INSERT INTO spike_subs_gateway_accounts (tenant_id, account_id, wallet_id, api_key_cipher, pmlife_wallet_id) VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE account_id = VALUES(account_id), wallet_id = VALUES(wallet_id), api_key_cipher = VALUES(api_key_cipher), pmlife_wallet_id = VALUES(pmlife_wallet_id)')
            ->execute([$tenantId, $row['account_id'], $row['wallet_id'], $row['api_key_cipher'], $row['pmlife_wallet_id']]);
    }

    public function saveOffer(int $tenantId, string $title, array $offer): void
    {
        $this->pdo->prepare('INSERT INTO spike_subs_offers (tenant_id, id, title, kind, program, items_json, plans_json) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE title = VALUES(title), kind = VALUES(kind), program = VALUES(program), items_json = VALUES(items_json), plans_json = VALUES(plans_json)')
            ->execute([$tenantId, $offer['id'], $title, $offer['kind'], $offer['program'] ?? null, json_encode($offer['items']), json_encode($offer['plans'])]);
    }

    public function offer(int $tenantId, string $offerId): ?array
    {
        $row = $this->row('SELECT * FROM spike_subs_offers WHERE tenant_id = ? AND id = ?', [$tenantId, $offerId]);
        return $row === null ? null : self::offerRow($row);
    }

    public function offers(int $tenantId): array
    {
        $st = $this->pdo->prepare('SELECT * FROM spike_subs_offers WHERE tenant_id = ? ORDER BY id');
        $st->execute([$tenantId]);
        return array_map([self::class, 'offerRow'], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    public function createContract(array $row): void
    {
        $this->insert('spike_subs_contracts', array_merge(['id'], self::CONTRACT_COLUMNS), $row);
    }

    public function contract(string $id): ?array
    {
        $row = $this->row('SELECT * FROM spike_subs_contracts WHERE id = ?', [$id]);
        return $row === null ? null : self::contractRow($row);
    }

    public function contractBySubscription(string $subscriptionId): ?array
    {
        $row = $this->row('SELECT * FROM spike_subs_contracts WHERE subscription_id = ?', [$subscriptionId]);
        return $row === null ? null : self::contractRow($row);
    }

    public function updateContract(string $id, array $fields): void
    {
        $this->update('spike_subs_contracts', 'id', $id, array_intersect_key($fields, array_flip(self::CONTRACT_COLUMNS)));
    }

    public function contractsOf(string $sessionKey): array
    {
        $st = $this->pdo->prepare('SELECT * FROM spike_subs_contracts WHERE session_key = ? ORDER BY created_at DESC, id DESC');
        $st->execute([$sessionKey]);
        return array_map([self::class, 'contractRow'], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    public function countSince(string $since): int
    {
        $st = $this->pdo->prepare('SELECT COUNT(*) FROM spike_subs_contracts WHERE created_at >= ?');
        $st->execute([$since]);
        return (int) $st->fetchColumn();
    }

    public function charge(string $paymentId): ?array
    {
        $row = $this->row('SELECT * FROM spike_subs_charges WHERE payment_id = ?', [$paymentId]);
        return $row === null ? null : self::chargeRow($row);
    }

    public function charges(string $contractId): array
    {
        $st = $this->pdo->prepare('SELECT * FROM spike_subs_charges WHERE contract_id = ? ORDER BY due_date, payment_id');
        $st->execute([$contractId]);
        return array_map([self::class, 'chargeRow'], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    public function addCharge(array $row): void
    {
        // A cobrança que já existe só ganha o link da fatura, se não tinha (a mesma cobrança chega pelo webhook e pela consulta).
        $cols = array_merge(['payment_id'], self::CHARGE_COLUMNS);
        $this->pdo->prepare('INSERT INTO spike_subs_charges (' . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')
            ON DUPLICATE KEY UPDATE invoice_url = COALESCE(invoice_url, VALUES(invoice_url))')
            ->execute(array_map(static fn (string $c) => self::db($row[$c] ?? null), $cols));
    }

    public function updateCharge(string $paymentId, array $fields): void
    {
        $this->update('spike_subs_charges', 'payment_id', $paymentId, array_intersect_key($fields, array_flip(self::CHARGE_COLUMNS)));
    }

    public function recordEvent(string $eventId, int $tenantId, string $reference, string $event, string $now): bool
    {
        try {
            $this->pdo->prepare('INSERT INTO spike_subs_events (event_id, tenant_id, reference, event, received_at) VALUES (?, ?, ?, ?, ?)')
                ->execute([$eventId, $tenantId, $reference, $event, $now]);
            return true;
        } catch (PDOException $e) {
            if (($e->errorInfo[1] ?? null) === 1062) {
                return false;
            }
            throw $e;
        }
    }

    /** @param list<string> $cols @param array<string, mixed> $row */
    private function insert(string $table, array $cols, array $row): void
    {
        $this->pdo->prepare("INSERT INTO {$table} (" . implode(', ', $cols) . ') VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')')
            ->execute(array_map(static fn (string $c) => self::db($row[$c] ?? null), $cols));
    }

    /** @param array<string, mixed> $fields */
    private function update(string $table, string $key, string $id, array $fields): void
    {
        if ($fields === []) {
            return;
        }
        $set = implode(', ', array_map(static fn (string $c): string => "{$c} = ?", array_keys($fields)));
        $this->pdo->prepare("UPDATE {$table} SET {$set} WHERE {$key} = ?")->execute([...array_map([self::class, 'db'], array_values($fields)), $id]);
    }

    /** @return array<string, mixed>|null */
    private function row(string $sql, array $args): ?array
    {
        $st = $this->pdo->prepare($sql);
        $st->execute($args);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $row;
    }

    private static function db(mixed $v): mixed
    {
        return is_bool($v) ? (int) $v : $v;
    }

    /** @param array<string, mixed> $r */
    private static function offerRow(array $r): array
    {
        return ['id' => $r['id'], 'title' => $r['title'], 'kind' => $r['kind'], 'program' => $r['program'], 'items' => json_decode((string) $r['items_json'], true), 'plans' => json_decode((string) $r['plans_json'], true)];
    }

    /** @param array<string, mixed> $r */
    private static function contractRow(array $r): array
    {
        foreach (['tenant_id', 'amount_cents', 'revshare_bp'] as $c) {
            $r[$c] = (int) $r[$c];
        }
        $r['revoked'] = (bool) $r['revoked'];
        return $r;
    }

    /** @param array<string, mixed> $r */
    private static function chargeRow(array $r): array
    {
        $r['tenant_id'] = (int) $r['tenant_id'];
        foreach (['net_cents', 'pmlife_cents'] as $c) {
            $r[$c] = $r[$c] === null ? null : (int) $r[$c];
        }
        return $r;
    }
}
