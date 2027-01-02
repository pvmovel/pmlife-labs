<?php
declare(strict_types=1);

namespace Spike\Revshare;

/**
 * As regras dos planos B2B (US103), iguais às de src/revshare.ts: os dois lados rodam os casos de cases/. O dinheiro é
 * sempre em centavos inteiros, os percentuais em pontos-base (1500 = 15%), e as datas são texto "AAAA-MM-DD" (UTC).
 * Os planos e as faixas vêm do catalog.json, com valores de referência. As decisões do Pablo estão no README.
 */
final class Rules
{
    public const MAX_BP = 3000;
    public const MAX_QUOTA = 1_000_000;
    public const MAX_FEE_CENTS = 100_000_000;
    public const SESSION_LIMIT = 3;
    public const DAILY_LIMIT = 100;
    public const MIN_SALE_CENTS = 500;
    public const MAX_SALE_CENTS = 1_000_000;

    /** @return array<string, mixed> o catálogo do spike (catalog.json) */
    public static function catalog(): array
    {
        return json_decode((string) file_get_contents(dirname(__DIR__, 2) . '/catalog.json'), true, 16, JSON_THROW_ON_ERROR);
    }

    private static function isInt(mixed $v, int $min, int $max): bool
    {
        return is_int($v) && $v >= $min && $v <= $max;
    }

    public static function isDate(mixed $v): bool
    {
        if (!is_string($v) || preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m) !== 1) {
            return false;
        }
        return checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
    }

    public static function monthOf(string $date): string
    {
        return substr($date, 0, 7);
    }

    public static function previousMonth(string $date): string
    {
        $y = (int) substr($date, 0, 4);
        $m = (int) substr($date, 5, 2);
        return $m === 1 ? sprintf('%04d-12', $y - 1) : sprintf('%s-%02d', substr($date, 0, 4), $m - 1);
    }

    /** @return array{from: string, to: string} do dia 1 (inclusive) ao dia 1 do mês seguinte (exclusive) */
    public static function monthRange(string $month): array
    {
        $y = (int) substr($month, 0, 4);
        $m = (int) substr($month, 5, 2);
        $next = $m === 12 ? sprintf('%04d-01', $y + 1) : sprintf('%s-%02d', substr($month, 0, 4), $m + 1);
        return ['from' => "{$month}-01", 'to' => "{$next}-01"];
    }

    /** @param array<string, mixed> $catalog */
    public static function catalogProblem(array $catalog): ?string
    {
        foreach ($catalog['plans'] as $id => $plan) {
            if (preg_match('/^[a-z][a-z0-9-]{1,30}$/', (string) $id) !== 1) {
                return 'PLAN_ID_INVALID';
            }
            if (array_key_exists('custom', $plan)) {
                continue;
            }
            if (!self::isInt($plan['monthlyFeeCents'] ?? null, 0, self::MAX_FEE_CENTS)) {
                return 'FEE_INVALID';
            }
            if ($plan['mauQuota'] !== null && !self::isInt($plan['mauQuota'], 1, self::MAX_QUOTA)) {
                return 'QUOTA_INVALID';
            }
            if (!is_array($plan['tiers'] ?? null) || $plan['tiers'] === []) {
                return 'TIERS_EMPTY';
            }
            $last = -1;
            $n = count($plan['tiers']);
            foreach (array_values($plan['tiers']) as $i => $t) {
                if (!self::isInt($t['bp'] ?? null, 0, self::MAX_BP)) {
                    return 'REVSHARE_INVALID';
                }
                $isLast = $i === $n - 1;
                if ($isLast !== ($t['upToCents'] === null)) {
                    return 'TIER_CEILING_INVALID';
                }
                if ($t['upToCents'] !== null) {
                    if (!self::isInt($t['upToCents'], 1, PHP_INT_MAX) || $t['upToCents'] <= $last) {
                        return 'TIERS_NOT_ASCENDING';
                    }
                    $last = $t['upToCents'];
                }
            }
        }
        return self::contractProblem($catalog['legacyContract']);
    }

    /**
     * @param list<array{upToCents: int|null, bp: int}> $tiers
     * @return array{index: int, bp: int}
     */
    public static function tierFor(array $tiers, int $revenueCents): array
    {
        foreach (array_values($tiers) as $i => $t) {
            if ($t['upToCents'] === null || $revenueCents <= $t['upToCents']) {
                return ['index' => $i, 'bp' => $t['bp']];
            }
        }
        throw new \LogicException('a última faixa não tem teto');
    }

    /** @param array<string, mixed> $c */
    public static function contractProblem(array $c): ?string
    {
        if (!self::isInt($c['monthlyFeeCents'] ?? null, 0, self::MAX_FEE_CENTS)) {
            return 'FEE_INVALID';
        }
        if (!self::isInt($c['revshareBp'] ?? null, 0, self::MAX_BP)) {
            return 'REVSHARE_INVALID';
        }
        if (($c['mauQuota'] ?? null) !== null && !self::isInt($c['mauQuota'], 1, self::MAX_QUOTA)) {
            return 'QUOTA_INVALID';
        }
        if (!self::isDate($c['start'] ?? null)) {
            return 'START_INVALID';
        }
        $end = $c['end'] ?? null;
        if ($end !== null && !self::isDate($end)) {
            return 'END_INVALID';
        }
        if ($end !== null && $end < $c['start']) {
            return 'END_BEFORE_START';
        }
        return null;
    }

    /** @param array<string, mixed> $c */
    public static function contractInForce(array $c, string $today): bool
    {
        return $c['start'] <= $today && ($c['end'] === null || $today <= $c['end']);
    }

    /**
     * @param array{plan: string, contract: array<string, mixed>|null} $inst
     * @param array<string, mixed> $catalog
     * @return array{problem: string|null, terms: array<string, mixed>|null}
     */
    public static function terms(array $inst, string $today, int $previousRevenueCents, array $catalog): array
    {
        $plan = $catalog['plans'][$inst['plan']] ?? null;
        if ($plan === null) {
            return ['problem' => 'PLAN_UNKNOWN', 'terms' => null];
        }
        $c = $inst['contract'];
        if ($c !== null && self::contractInForce($c, $today)) {
            return ['problem' => null, 'terms' => ['source' => 'contract', 'plan' => $inst['plan'], 'bp' => $c['revshareBp'], 'tier' => null, 'monthlyFeeCents' => $c['monthlyFeeCents'], 'mauQuota' => $c['mauQuota']]];
        }
        if (array_key_exists('custom', $plan)) {
            return ['problem' => 'CONTRACT_REQUIRED', 'terms' => null];
        }
        $tier = self::tierFor($plan['tiers'], $previousRevenueCents);
        return ['problem' => null, 'terms' => ['source' => 'plan', 'plan' => $inst['plan'], 'bp' => $tier['bp'], 'tier' => $tier['index'], 'monthlyFeeCents' => $plan['monthlyFeeCents'], 'mauQuota' => $plan['mauQuota']]];
    }

    /** @return array{pmlifeCents: int, institutionCents: int} */
    public static function split(int $cents, int $bp): array
    {
        $pmlife = $bp === 0 || $cents <= 0 ? 0 : max(1, intdiv($cents * $bp, 10_000));
        return ['pmlifeCents' => $pmlife, 'institutionCents' => $cents - $pmlife];
    }

    public static function saleProblem(mixed $cents): ?string
    {
        return self::isInt($cents, self::MIN_SALE_CENTS, self::MAX_SALE_CENTS) ? null : 'SALE_VALUE_INVALID';
    }

    public static function splitPercent(int $bp): string
    {
        return sprintf('%d.%02d', intdiv($bp, 100), $bp % 100);
    }

    public static function formatPercent(int $bp): string
    {
        $frac = rtrim(sprintf('%02d', $bp % 100), '0');
        return $frac === '' ? intdiv($bp, 100) . '%' : intdiv($bp, 100) . ",{$frac}%";
    }

    public static function formatBrl(int $cents): string
    {
        return 'R$ ' . number_format(intdiv($cents, 100), 0, ',', '.') . ',' . sprintf('%02d', $cents % 100);
    }

    /** @return array{state: string, percent: int|null, limit: int|null} */
    public static function quotaState(int $mau, ?int $quota): array
    {
        if ($quota === null) {
            return ['state' => 'none', 'percent' => null, 'limit' => null];
        }
        $limit = intdiv($quota * 11, 10);
        $percent = intdiv($mau * 100, $quota);
        $state = $mau >= $limit ? 'locked' : ($mau > $quota ? 'grace' : ($mau * 100 >= $quota * 80 ? 'alert' : 'ok'));
        return ['state' => $state, 'percent' => $percent, 'limit' => $limit];
    }

    public static function enrollProblem(int $mau, ?int $quota, bool $alreadyStudent): ?string
    {
        if ($alreadyStudent) {
            return null;
        }
        return self::quotaState($mau, $quota)['state'] === 'locked' ? 'MAU_QUOTA_REACHED' : null;
    }

    /**
     * @param array<string, mixed> $t as condições do dia
     * @param list<int> $salesCents
     * @return array{feeCents: int, revshareCents: int, totalCents: int, sales: int}
     */
    public static function invoice(array $t, array $salesCents): array
    {
        $revshare = 0;
        foreach ($salesCents as $c) {
            $revshare += self::split($c, $t['bp'])['pmlifeCents'];
        }
        return ['feeCents' => $t['monthlyFeeCents'], 'revshareCents' => $revshare, 'totalCents' => $t['monthlyFeeCents'] + $revshare, 'sales' => count($salesCents)];
    }

    public static function limitProblem(int $inSession, int $today): ?string
    {
        if ($inSession >= self::SESSION_LIMIT) {
            return 'SESSION_LIMIT';
        }
        if ($today >= self::DAILY_LIMIT) {
            return 'DAILY_LIMIT';
        }
        return null;
    }
}
