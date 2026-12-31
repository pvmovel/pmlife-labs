<?php
declare(strict_types=1);

namespace Spike\Sales;

use DateTimeImmutable;
use DateTimeZone;

/**
 * As regras da venda avulsa (US89), iguais às de src/sales.ts: os dois lados rodam os casos de cases/.
 * O dinheiro é sempre em centavos inteiros.
 */
final class SalesRules
{
    public const MAX_CENTS = 10_000_000;
    public const MAX_REVSHARE_BP = 5_000;
    public const MAX_ACCESS_DAYS = 3_650;
    public const LIMIT_PER_SESSION = 3;
    public const LIMIT_PER_DAY = 100;

    public const EVENT_STATE = [
        'PAYMENT_CREATED' => 'pending',
        'PAYMENT_UPDATED' => 'pending',
        'PAYMENT_OVERDUE' => 'overdue',
        'PAYMENT_CONFIRMED' => 'paid',
        'PAYMENT_RECEIVED' => 'paid',
        'PAYMENT_RECEIVED_IN_CASH' => 'paid',
        'PAYMENT_REFUND_IN_PROGRESS' => 'refunding',
        'PAYMENT_REFUNDED' => 'refunded',
        'PAYMENT_CHARGEBACK_REQUESTED' => 'chargeback',
        'PAYMENT_CHARGEBACK_DISPUTE' => 'chargeback',
        'PAYMENT_AWAITING_CHARGEBACK_REVERSAL' => 'chargeback',
        'PAYMENT_DELETED' => 'cancelled',
    ];

    /**
     * Os eventos que o webhook assina. O PAYMENT_RECEIVED_IN_CASH fica de fora: é o nome que a reconciliação dá ao
     * status RECEIVED_IN_CASH, mas o Asaas não o aceita no cadastro do webhook ("O evento é inválido"; visto no sandbox
     * em 2026-12-31). O recebimento em dinheiro chega como PAYMENT_RECEIVED.
     */
    public const WEBHOOK_EVENTS = [
        'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_OVERDUE', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED',
        'PAYMENT_REFUND_IN_PROGRESS', 'PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE',
        'PAYMENT_AWAITING_CHARGEBACK_REVERSAL', 'PAYMENT_DELETED',
    ];

    public const STATUS_EVENT = [
        'PENDING' => 'PAYMENT_CREATED',
        'OVERDUE' => 'PAYMENT_OVERDUE',
        'CONFIRMED' => 'PAYMENT_CONFIRMED',
        'RECEIVED' => 'PAYMENT_RECEIVED',
        'RECEIVED_IN_CASH' => 'PAYMENT_RECEIVED_IN_CASH',
        'REFUND_REQUESTED' => 'PAYMENT_REFUND_IN_PROGRESS',
        'REFUND_IN_PROGRESS' => 'PAYMENT_REFUND_IN_PROGRESS',
        'REFUNDED' => 'PAYMENT_REFUNDED',
        'CHARGEBACK_REQUESTED' => 'PAYMENT_CHARGEBACK_REQUESTED',
        'CHARGEBACK_DISPUTE' => 'PAYMENT_CHARGEBACK_DISPUTE',
        'AWAITING_CHARGEBACK_REVERSAL' => 'PAYMENT_AWAITING_CHARGEBACK_REVERSAL',
    ];

    private const RANK = ['pending' => 0, 'overdue' => 1, 'paid' => 2, 'refunding' => 3, 'refunded' => 4, 'chargeback' => 4, 'cancelled' => 4];

    private static function centsOk(mixed $v): bool
    {
        return is_int($v) && $v > 0 && $v <= self::MAX_CENTS;
    }

    /** @param array<string, mixed> $o */
    public static function offerProblem(array $o): ?string
    {
        if (!is_string($o['item'] ?? null) || preg_match('/^[a-z0-9][a-z0-9-]{0,63}$/', $o['item']) !== 1) {
            return 'OFFER_ITEM_INVALID';
        }
        if (!self::centsOk($o['fullCents'] ?? null) || !self::centsOk($o['currentCents'] ?? null) || !self::centsOk($o['floorCents'] ?? null)) {
            return 'OFFER_PRICE_INVALID';
        }
        if ($o['floorCents'] > $o['fullCents']) {
            return 'OFFER_FLOOR_ABOVE_FULL';
        }
        if ($o['currentCents'] < $o['floorCents']) {
            return 'OFFER_BELOW_FLOOR';
        }
        if ($o['currentCents'] > $o['fullCents']) {
            return 'OFFER_ABOVE_FULL';
        }
        $days = $o['accessDays'] ?? null;
        if ($days !== null && !(is_int($days) && $days >= 1 && $days <= self::MAX_ACCESS_DAYS)) {
            return 'OFFER_ACCESS_INVALID';
        }
        return null;
    }

    /** @param array<string, mixed> $o */
    public static function discountPercent(array $o): int
    {
        return intdiv(($o['fullCents'] - $o['currentCents']) * 100, $o['fullCents']);
    }

    public static function apiValue(int $cents): string
    {
        return intdiv($cents, 100) . '.' . str_pad((string) ($cents % 100), 2, '0', STR_PAD_LEFT);
    }

    public static function centsFromApi(mixed $v): ?int
    {
        $s = is_int($v) || is_float($v) ? number_format((float) $v, 2, '.', '') : (is_string($v) ? trim($v) : '');
        if (preg_match('/^(\d{1,9})(?:\.(\d{1,2}))?$/', $s, $m) !== 1) {
            return null;
        }
        return (int) $m[1] * 100 + (int) str_pad($m[2] ?? '0', 2, '0');
    }

    public static function formatBrl(int $cents): string
    {
        return 'R$ ' . number_format(intdiv($cents, 100), 0, ',', '.') . ',' . str_pad((string) ($cents % 100), 2, '0', STR_PAD_LEFT);
    }

    public static function revshareProblem(mixed $bp): ?string
    {
        return is_int($bp) && $bp >= 1 && $bp <= self::MAX_REVSHARE_BP ? null : 'REVSHARE_INVALID';
    }

    public static function splitPercent(int $bp): string
    {
        return intdiv($bp, 100) . '.' . str_pad((string) ($bp % 100), 2, '0', STR_PAD_LEFT);
    }

    /** @return array{pmlifeCents: int, institutionCents: int} */
    public static function split(int $cents, int $bp): array
    {
        $pmlife = intdiv($cents * $bp, 10_000);
        return ['pmlifeCents' => $pmlife, 'institutionCents' => $cents - $pmlife];
    }

    public static function cpfValid(mixed $cpf): bool
    {
        if (!is_string($cpf) || preg_match('/^(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})$/', trim($cpf)) !== 1) {
            return false;
        }
        $d = array_map('intval', str_split((string) preg_replace('/\D/', '', $cpf)));
        if (count(array_unique($d)) === 1) {
            return false;
        }
        foreach ([9, 10] as $len) {
            $sum = 0;
            for ($i = 0; $i < $len; $i++) {
                $sum += $d[$i] * ($len + 1 - $i);
            }
            if ((($sum * 10) % 11) % 10 !== $d[$len]) {
                return false;
            }
        }
        return true;
    }

    public static function maskCpf(string $cpf): string
    {
        $d = (string) preg_replace('/\D/', '', $cpf);
        return '***.' . substr($d, 3, 3) . '.' . substr($d, 6, 3) . '-**';
    }

    private static function nameOk(mixed $v): bool
    {
        if (!is_string($v)) {
            return false;
        }
        $len = mb_strlen(trim($v));
        return $len >= 2 && $len <= 80 && preg_match('/[\x00-\x1F\x7F<>]/u', $v) !== 1;
    }

    /**
     * @param array<string, mixed> $input
     * @return array{problem: ?string, buyer: ?array{name: string, cpf: string, payer: string}}
     */
    public static function buyer(array $input): array
    {
        $fail = static fn (string $p): array => ['problem' => $p, 'buyer' => null];
        if (!self::nameOk($input['name'] ?? null)) {
            return $fail('NAME_INVALID');
        }
        $guardian = $input['guardian'] ?? null;
        if (($input['minor'] ?? false) === true) {
            $cpf = $input['cpf'] ?? null;
            if ($cpf !== null && $cpf !== '') {
                return $fail('MINOR_CPF_NOT_ALLOWED');
            }
            if (!is_array($guardian)) {
                return $fail('GUARDIAN_REQUIRED');
            }
            if (!self::nameOk($guardian['name'] ?? null)) {
                return $fail('GUARDIAN_NAME_INVALID');
            }
            if (!self::cpfValid($guardian['cpf'] ?? null)) {
                return $fail('CPF_INVALID');
            }
            return ['problem' => null, 'buyer' => ['name' => trim($guardian['name']), 'cpf' => (string) preg_replace('/\D/', '', $guardian['cpf']), 'payer' => 'guardian']];
        }
        if ($guardian !== null) {
            return $fail('GUARDIAN_NOT_ALLOWED');
        }
        if (!self::cpfValid($input['cpf'] ?? null)) {
            return $fail('CPF_INVALID');
        }
        return ['problem' => null, 'buyer' => ['name' => trim($input['name']), 'cpf' => (string) preg_replace('/\D/', '', $input['cpf']), 'payer' => 'student']];
    }

    /** @return array{state: string, changed: bool, access: bool, revoke: bool} */
    public static function transition(string $current, string $event): array
    {
        $target = self::EVENT_STATE[$event] ?? null;
        if ($target === null || self::RANK[$current] === 4 || self::RANK[$target] <= self::RANK[$current]) {
            return ['state' => $current, 'changed' => false, 'access' => $current === 'paid', 'revoke' => false];
        }
        return ['state' => $target, 'changed' => true, 'access' => $target === 'paid', 'revoke' => $target === 'chargeback'];
    }

    public static function accessUntil(string $paidAt, ?int $accessDays): ?string
    {
        if ($accessDays === null) {
            return null;
        }
        return (new DateTimeImmutable($paidAt, new DateTimeZone('UTC')))->modify("+{$accessDays} days")->format('Y-m-d H:i:s');
    }

    public static function hasAccess(string $state, ?string $until, string $now): bool
    {
        return $state === 'paid' && ($until === null || $now < $until);
    }

    public static function limitProblem(int $inSession, int $today): ?string
    {
        if ($inSession >= self::LIMIT_PER_SESSION) {
            return 'SESSION_LIMIT';
        }
        if ($today >= self::LIMIT_PER_DAY) {
            return 'DAILY_LIMIT';
        }
        return null;
    }
}
