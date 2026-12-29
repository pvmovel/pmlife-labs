<?php
declare(strict_types=1);

namespace Spike\LegalHold;

use DateTimeImmutable;
use DateTimeZone;

/**
 * As regras da LGPD da US100, as mesmas de src/privacy.ts, com os casos de cases/ nos dois lados.
 * - A data de nascimento só na instituição que atende menores; abaixo de 18 anos, o responsável (o nome, o CPF e o
 *   aceite). Sem o aceite, a conta fica pendente: entra, mas não se matricula.
 * - A exclusão da conta tem 7 dias de carência: entrar de novo nesse prazo cancela. Depois, o Cron apaga.
 * - A guarda legal por tipo de documento: o que está em guarda mantém o nome até o prazo vencer (LGPD, art. 16, I).
 * As datas são texto em UTC ("AAAA-MM-DD" ou "AAAA-MM-DD hh:mm:ss"), como o MySQL as devolve.
 */
final class PrivacyRules
{
    public const GRACE_DAYS = 7;
    public const ADULT_AGE = 18;
    public const TERMS_VERSION = '2027-01';
    public const DOC_TYPES = ['academic_record', 'free_course_certificate', 'fiscal'];
    public const MAX_YEARS = 100;
    public const ANON_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

    // ------------------------------------------------------------------------------------------------ as datas (UTC)

    /** @return list<int>|null as partes de uma data válida (o dia existe no mês) */
    private static function parts(mixed $value): ?array
    {
        if (!is_string($value) || preg_match('/^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$/', $value, $m) !== 1) {
            return null;
        }
        [$y, $mo, $d, $h, $mi, $s] = [(int) $m[1], (int) $m[2], (int) $m[3], (int) ($m[4] ?? 0), (int) ($m[5] ?? 0), (int) ($m[6] ?? 0)];
        if (!checkdate($mo, $d, $y) || $h > 23 || $mi > 59 || $s > 59) {
            return null;
        }
        return [$y, $mo, $d, $h, $mi, $s];
    }

    private static function full(string $value): string
    {
        return strlen($value) === 10 ? "{$value} 00:00:00" : $value;
    }

    private static function before(string $a, string $b): bool
    {
        return strcmp(self::full($a), self::full($b)) < 0;
    }

    private static function shift(string $value, int $years, int $days): string
    {
        // modify() leva 29/02 + 1 ano a 01/03, como o Date.UTC do TypeScript.
        $t = new DateTimeImmutable(self::full($value), new DateTimeZone('UTC'));
        return $t->modify("+{$years} years")->modify("+{$days} days")->format('Y-m-d H:i:s');
    }

    public static function age(mixed $birthdate, string $today): ?int
    {
        $b = self::parts($birthdate);
        $t = self::parts($today);
        if ($b === null || $t === null) {
            return null;
        }
        $years = $t[0] - $b[0];
        if ($t[1] < $b[1] || ($t[1] === $b[1] && $t[2] < $b[2])) {
            $years--;
        }
        return $years;
    }

    // -------------------------------------------------------------------------------------------------------- o CPF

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

    // ------------------------------------------------------------------------------------ o cadastro e o responsável

    private static function nameOk(mixed $v): bool
    {
        if (!is_string($v)) {
            return false;
        }
        $len = mb_strlen(trim($v), 'UTF-8');
        return $len >= 2 && $len <= 80 && preg_match('/[\x00-\x1F\x7F<>]/u', $v) !== 1;
    }

    /** @param array<string, mixed> $g */
    public static function guardianProblem(array $g): ?string
    {
        if (!self::nameOk($g['name'] ?? null)) {
            return 'GUARDIAN_NAME_INVALID';
        }
        if (!self::cpfValid($g['cpf'] ?? null)) {
            return 'CPF_INVALID';
        }
        if (($g['consent'] ?? null) !== true) {
            return 'CONSENT_REQUIRED';
        }
        return null;
    }

    /**
     * @param array{servesMinors: bool, regulated: bool} $inst
     * @param array<string, mixed> $input
     * @return array{problem: ?string, minor: bool, status: string}
     */
    public static function registration(array $inst, array $input, string $today): array
    {
        $birthdate = $input['birthdate'] ?? null;
        $given = $birthdate !== null && $birthdate !== '';
        $guardian = $input['guardian'] ?? null;
        $fail = static fn (string $problem, bool $minor = false): array => ['problem' => $problem, 'minor' => $minor, 'status' => 'active'];
        if (!$inst['servesMinors']) {
            if ($given) {
                return $fail('BIRTHDATE_NOT_ALLOWED');
            }
            if ($guardian !== null) {
                return $fail('GUARDIAN_NOT_ALLOWED');
            }
            return ['problem' => null, 'minor' => false, 'status' => 'active'];
        }
        if (!$given) {
            return $fail('BIRTHDATE_REQUIRED');
        }
        $years = self::age($birthdate, $today);
        if ($years === null || $years < 0 || $years > 120 || self::before($today, (string) $birthdate)) {
            return $fail('BIRTHDATE_INVALID');
        }
        $minor = $years < self::ADULT_AGE;
        if (!$minor) {
            return $guardian !== null ? $fail('GUARDIAN_NOT_ALLOWED') : ['problem' => null, 'minor' => false, 'status' => 'active'];
        }
        if ($guardian === null) {
            return ['problem' => null, 'minor' => true, 'status' => 'pending_guardian'];
        }
        $problem = is_array($guardian) ? self::guardianProblem($guardian) : 'GUARDIAN_NAME_INVALID';
        return $problem === null ? ['problem' => null, 'minor' => true, 'status' => 'active'] : $fail($problem, true);
    }

    public static function canEnroll(string $status): bool
    {
        return $status === 'active';
    }

    public static function termsOutdated(string $accepted): bool
    {
        return strcmp($accepted, self::TERMS_VERSION) < 0;
    }

    // ------------------------------------------------------------------------------------------------- a exclusão

    /** @param array{status: string, deletion: ?array{state: string, scheduledFor: string}} $account */
    public static function deletionRequestProblem(array $account, bool $passwordOk): ?string
    {
        if ($account['status'] === 'deleted') {
            return 'ACCOUNT_DELETED';
        }
        if (!$passwordOk) {
            return 'PASSWORD_INVALID';
        }
        $s = $account['deletion']['state'] ?? null;
        return $s === 'pending' || $s === 'running' ? 'ALREADY_REQUESTED' : null;
    }

    public static function scheduledFor(string $requestedAt): string
    {
        return self::shift($requestedAt, 0, self::GRACE_DAYS);
    }

    /** @param array{state: string, scheduledFor: string} $d */
    public static function canCancel(array $d, string $now): bool
    {
        return $d['state'] === 'pending' && self::before($now, $d['scheduledFor']);
    }

    /** @param array{state: string, scheduledFor: string} $d */
    public static function isDue(array $d, string $now): bool
    {
        return $d['state'] === 'pending' && !self::before($now, $d['scheduledFor']);
    }

    /** @param array{status: string, deletion: ?array{state: string, scheduledFor: string}} $account */
    public static function loginOutcome(array $account, string $now): string
    {
        if ($account['status'] === 'deleted') {
            return 'ACCOUNT_DELETED';
        }
        $d = $account['deletion'];
        if ($d === null || $d['state'] === 'cancelled' || $d['state'] === 'done') {
            return 'ok';
        }
        return self::canCancel($d, $now) ? 'cancel_deletion' : 'ACCOUNT_DELETING';
    }

    public static function anonLabel(string $code): string
    {
        return "Anônimo #{$code}";
    }

    public static function anonCodeValid(mixed $code): bool
    {
        return is_string($code) && preg_match('/^[' . self::ANON_ALPHABET . ']{5}$/', $code) === 1;
    }

    /** Um código novo para o "Anônimo #XXXXX", sorteado (não sai do id: não dá para voltar à pessoa). */
    public static function newAnonCode(): string
    {
        $code = '';
        for ($i = 0; $i < 5; $i++) {
            $code .= self::ANON_ALPHABET[random_int(0, 31)];
        }
        return $code;
    }

    // ---------------------------------------------------------------------------------------------- a guarda legal

    public static function legalMinimum(string $type, bool $regulated): int|string
    {
        return match ($type) {
            'academic_record' => $regulated ? 'permanent' : 0,
            'fiscal' => 5,
            default => 0,
        };
    }

    /** @return array<string, int|string> */
    public static function defaultPolicy(bool $regulated): array
    {
        return ['academic_record' => $regulated ? 'permanent' : 5, 'free_course_certificate' => 5, 'fiscal' => 5];
    }

    private static function years(int|string $r): float
    {
        return $r === 'permanent' ? INF : (float) $r;
    }

    /** @param array<string, mixed> $policy */
    public static function policyProblem(string $role, bool $regulated, array $policy): ?string
    {
        if ($role !== 'tenant_admin') {
            return 'FORBIDDEN';
        }
        foreach ($policy as $type => $value) {
            if (!in_array($type, self::DOC_TYPES, true)) {
                return 'TYPE_UNKNOWN';
            }
            if ($value !== 'permanent' && !(is_int($value) && $value >= 0 && $value <= self::MAX_YEARS)) {
                return 'RETENTION_INVALID';
            }
            if (self::years($value) < self::years(self::legalMinimum((string) $type, $regulated))) {
                return 'RETENTION_BELOW_LEGAL_MINIMUM';
            }
        }
        return null;
    }

    public static function holdUntil(string $type, string $issuedAt, int|string $retention): string
    {
        if ($retention === 'permanent') {
            return 'permanent';
        }
        if ($type === 'fiscal') {
            return sprintf('%04d-01-01 00:00:00', (int) substr($issuedAt, 0, 4) + 1 + (int) $retention);
        }
        return self::shift($issuedAt, (int) $retention, 0);
    }

    /** @return array{action: string, until?: string} */
    public static function documentAction(string $type, string $issuedAt, int|string $retention, string $now): array
    {
        $until = self::holdUntil($type, $issuedAt, $retention);
        if ($until !== 'permanent' && !self::before($now, $until)) {
            return ['action' => 'anonymize'];
        }
        return ['action' => 'hold', 'until' => $until];
    }
}
