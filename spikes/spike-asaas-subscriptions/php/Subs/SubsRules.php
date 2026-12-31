<?php
declare(strict_types=1);

namespace Spike\Subs;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;

/**
 * As regras dos pacotes, das formações e das assinaturas (US101), iguais às de src/subscriptions.ts: os dois lados
 * rodam os casos de cases/. O dinheiro é sempre em centavos inteiros, e as datas são texto "AAAA-MM-DD" (UTC). O
 * preço, o piso, o split e o comprador repetem as regras da venda avulsa (US89).
 */
final class SubsRules
{
    /** Os planos de 2 e 3 anos são a cobrança anual com fim (decisão do Pablo, 2026-12-31). */
    public const PERIODS = [
        'monthly' => ['cycle' => 'MONTHLY', 'months' => 1, 'maxPayments' => null],
        'quarterly' => ['cycle' => 'QUARTERLY', 'months' => 3, 'maxPayments' => null],
        'semiannual' => ['cycle' => 'SEMIANNUALLY', 'months' => 6, 'maxPayments' => null],
        'yearly' => ['cycle' => 'YEARLY', 'months' => 12, 'maxPayments' => null],
        'biennial' => ['cycle' => 'YEARLY', 'months' => 12, 'maxPayments' => 2],
        'triennial' => ['cycle' => 'YEARLY', 'months' => 12, 'maxPayments' => 3],
        'lifetime' => ['cycle' => null, 'months' => null, 'maxPayments' => 1],
    ];

    public const MAX_CENTS = 10_000_000;
    public const MAX_REVSHARE_BP = 5_000;
    public const MAX_PLANS = 7;
    public const MAX_ITEMS = 50;
    /** A tolerância do atraso: 7 dias depois do fim do período pago (decisão do Pablo, 2026-12-31). */
    public const GRACE_DAYS = 7;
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

    /** Os eventos da assinatura que encerram a renovação (o cancelamento no gateway, por quem for). */
    public const SUBSCRIPTION_END_EVENTS = ['SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED'];

    /**
     * Os eventos que o webhook assina: os da cobrança (sem o PAYMENT_RECEIVED_IN_CASH, que o Asaas recusa no cadastro,
     * achado da US89) e os da assinatura que encerram a renovação.
     */
    public const WEBHOOK_EVENTS = [
        'PAYMENT_CREATED', 'PAYMENT_UPDATED', 'PAYMENT_OVERDUE', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED',
        'PAYMENT_REFUND_IN_PROGRESS', 'PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE',
        'PAYMENT_AWAITING_CHARGEBACK_REVERSAL', 'PAYMENT_DELETED', 'SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED',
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
    private const SLUG = '/^[a-z0-9][a-z0-9-]{0,63}$/';

    private static function slugOk(mixed $v): bool
    {
        return is_string($v) && preg_match(self::SLUG, $v) === 1;
    }

    private static function centsOk(mixed $v): bool
    {
        return is_int($v) && $v > 0 && $v <= self::MAX_CENTS;
    }

    /** @param array<string, mixed> $p */
    public static function planProblem(array $p): ?string
    {
        if (!is_string($p['period'] ?? null) || !array_key_exists($p['period'], self::PERIODS)) {
            return 'PLAN_PERIOD_INVALID';
        }
        if (!self::centsOk($p['fullCents'] ?? null) || !self::centsOk($p['currentCents'] ?? null) || !self::centsOk($p['floorCents'] ?? null)) {
            return 'OFFER_PRICE_INVALID';
        }
        if ($p['floorCents'] > $p['fullCents']) {
            return 'OFFER_FLOOR_ABOVE_FULL';
        }
        if ($p['currentCents'] < $p['floorCents']) {
            return 'OFFER_BELOW_FLOOR';
        }
        if ($p['currentCents'] > $p['fullCents']) {
            return 'OFFER_ABOVE_FULL';
        }
        return null;
    }

    /** @param array<string, mixed> $o */
    public static function offerProblem(array $o): ?string
    {
        if (!self::slugOk($o['id'] ?? null)) {
            return 'OFFER_ID_INVALID';
        }
        $kind = $o['kind'] ?? null;
        if (!in_array($kind, ['course', 'package', 'program'], true)) {
            return 'OFFER_KIND_INVALID';
        }
        $program = $o['program'] ?? null;
        if ($kind === 'program' && !self::slugOk($program)) {
            return 'OFFER_PROGRAM_REQUIRED';
        }
        if ($kind !== 'program' && $program !== null) {
            return 'OFFER_PROGRAM_NOT_ALLOWED';
        }
        $items = $o['items'] ?? null;
        if (!is_array($items) || !array_is_list($items) || count($items) > self::MAX_ITEMS || count(array_filter($items, [self::class, 'slugOk'])) !== count($items) || count(array_unique($items)) !== count($items)) {
            return 'OFFER_ITEMS_INVALID';
        }
        if ($kind === 'course' && count($items) !== 1) {
            return 'OFFER_COURSE_ONE_ITEM';
        }
        if ($kind === 'package' && count($items) < 2) {
            return 'OFFER_PACKAGE_TWO_ITEMS';
        }
        if ($kind === 'program' && count($items) < 1) {
            return 'OFFER_ITEMS_INVALID';
        }
        $plans = $o['plans'] ?? null;
        if (!is_array($plans) || !array_is_list($plans) || count($plans) < 1 || count($plans) > self::MAX_PLANS) {
            return 'OFFER_PLANS_INVALID';
        }
        $periods = array_map(static fn (mixed $p): mixed => is_array($p) ? ($p['period'] ?? null) : null, $plans);
        if (count(array_unique(array_map('serialize', $periods))) !== count($periods)) {
            return 'OFFER_PLAN_DUPLICATE';
        }
        foreach ($plans as $p) {
            $problem = self::planProblem(is_array($p) ? $p : []);
            if ($problem !== null) {
                return $problem;
            }
        }
        return null;
    }

    /** @param list<array<string, mixed>> $plans */
    public static function savingsPercent(array $plans, string $period): ?int
    {
        $find = static function (string $want) use ($plans): ?array {
            foreach ($plans as $p) {
                if ($p['period'] === $want) {
                    return $p;
                }
            }
            return null;
        };
        $monthly = $find('monthly');
        $plan = $find($period);
        $months = self::PERIODS[$period]['months'] ?? null;
        if ($monthly === null || $plan === null || $months === null || $months === 1) {
            return null;
        }
        $base = $monthly['currentCents'] * $months;
        return max(0, intdiv(($base - $plan['currentCents']) * 100, $base));
    }

    /** @param array{items: list<string>} $offer */
    public static function covers(array $offer, string $item): bool
    {
        return in_array($item, $offer['items'], true);
    }

    public static function addMonths(string $date, int $months): string
    {
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $date, $m) !== 1) {
            throw new InvalidArgumentException("data inválida: {$date}");
        }
        $total = (int) $m[1] * 12 + ((int) $m[2] - 1) + $months;
        $year = intdiv($total, 12);
        $month = $total % 12 + 1;
        $last = (int) (new DateTimeImmutable(sprintf('%04d-%02d-01', $year, $month), new DateTimeZone('UTC')))->format('t');
        return sprintf('%04d-%02d-%02d', $year, $month, min((int) $m[3], $last));
    }

    public static function addDays(string $date, int $days): string
    {
        return (new DateTimeImmutable($date, new DateTimeZone('UTC')))->modify(($days >= 0 ? '+' : '') . "{$days} days")->format('Y-m-d');
    }

    /** @return array{state: string, changed: bool, paid: bool, revoke: bool} */
    public static function transition(string $current, string $event): array
    {
        $target = self::EVENT_STATE[$event] ?? null;
        if ($target === null || self::RANK[$current] === 4 || self::RANK[$target] <= self::RANK[$current]) {
            return ['state' => $current, 'changed' => false, 'paid' => $current === 'paid', 'revoke' => false];
        }
        return ['state' => $target, 'changed' => true, 'paid' => $target === 'paid', 'revoke' => $target === 'chargeback'];
    }

    /**
     * @param list<array{due: string, state: string}> $charges
     * @return array{paidUntil: ?string, cyclesPaid: int, lifetime: bool}
     */
    public static function coverage(string $period, array $charges): array
    {
        $paid = array_values(array_filter($charges, static fn (array $c): bool => $c['state'] === 'paid'));
        $months = self::PERIODS[$period]['months'];
        if ($months === null) {
            return ['paidUntil' => null, 'cyclesPaid' => count($paid), 'lifetime' => $paid !== []];
        }
        $until = null;
        foreach ($paid as $c) {
            $end = self::addMonths($c['due'], $months);
            if ($until === null || $end > $until) {
                $until = $end;
            }
        }
        return ['paidUntil' => $until, 'cyclesPaid' => count($paid), 'lifetime' => false];
    }

    /**
     * @param array{period: string, status: string, revoked: bool, charges: list<array{due: string, state: string}>} $c
     * @return array{state: string, access: bool}
     */
    public static function accessState(array $c, string $today): array
    {
        if ($c['revoked']) {
            return ['state' => 'revoked', 'access' => false];
        }
        $cov = self::coverage($c['period'], $c['charges']);
        if ($cov['lifetime']) {
            return ['state' => 'active', 'access' => true];
        }
        if ($cov['cyclesPaid'] === 0) {
            foreach ($c['charges'] as $x) {
                if ($x['state'] === 'refunded' || $x['state'] === 'refunding') {
                    return ['state' => 'refunded', 'access' => false];
                }
            }
            return ['state' => $c['status'] === 'cancelled' ? 'cancelled' : 'pending', 'access' => false];
        }
        $until = (string) $cov['paidUntil'];
        if ($today < $until) {
            return ['state' => $c['status'] === 'cancelled' ? 'cancelling' : 'active', 'access' => true];
        }
        $max = self::PERIODS[$c['period']]['maxPayments'];
        $renews = $c['status'] === 'active' && ($max === null || $cov['cyclesPaid'] < $max);
        if (!$renews) {
            return ['state' => 'ended', 'access' => false];
        }
        if ($today < self::addDays($until, self::GRACE_DAYS)) {
            return ['state' => 'grace', 'access' => true];
        }
        return ['state' => 'suspended', 'access' => false];
    }

    /** @return array{keepProgress: bool, keepCertificates: bool} */
    public static function afterAccess(string $state): array
    {
        return ['keepProgress' => true, 'keepCertificates' => $state !== 'revoked'];
    }

    /** @param array{period: string, status: string, revoked: bool} $c */
    public static function cancelProblem(array $c): ?string
    {
        if (self::PERIODS[$c['period']]['cycle'] === null) {
            return 'NOT_CANCELLABLE';
        }
        if ($c['status'] === 'cancelled' || $c['revoked']) {
            return 'ALREADY_CANCELLED';
        }
        return null;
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
