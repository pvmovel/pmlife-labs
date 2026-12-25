<?php
declare(strict_types=1);

namespace Spike\Revocation;

/**
 * As regras da revogação do certificado (US98), as mesmas de src/revocation.ts, com os casos de cases/ nos dois lados.
 * - Quem pode: só o master da instituição do certificado, e o master da plataforma com ela em foco.
 * - Os motivos: estorno, fraude acadêmica ou erro de emissão. Nunca a inadimplência (Lei 9.870/1999, art. 6º).
 * - A nota é opcional, até 280 letras, e fica só na auditoria.
 * - O motivo nunca sai do admin: a página pública, o Open Badges e a Secretaria do aluno só dizem "revogado em <data>".
 */
final class RevocationRules
{
    public const REASONS = ['chargeback', 'academic_fraud', 'issuance_error'];
    public const MAX_NOTE = 280;

    /** @param array{tenant: int, tenantRole: string, platform: bool} $actor @param array{tenant: int} $cert */
    public static function canManage(array $actor, array $cert): bool
    {
        return (int) $actor['tenant'] === (int) $cert['tenant'] && ((bool) $actor['platform'] || $actor['tenantRole'] === 'tenant_admin');
    }

    /** @param array<string, mixed> $input o motivo e a nota, como chegaram */
    public static function revokeProblem(array $actor, array $cert, array $input): ?string
    {
        if (!self::canManage($actor, $cert)) {
            return 'FORBIDDEN';
        }
        if ($cert['revokedAt'] !== null) {
            return 'ALREADY_REVOKED';
        }
        $reason = $input['reason'] ?? null;
        if (!is_string($reason) || !in_array($reason, self::REASONS, true)) {
            return 'REASON_INVALID';
        }
        $note = $input['note'] ?? null;
        if ($note !== null) {
            if (!is_string($note)) {
                return 'NOTE_INVALID';
            }
            if (mb_strlen(trim($note), 'UTF-8') > self::MAX_NOTE) {
                return 'NOTE_TOO_LONG';
            }
        }
        return null;
    }

    public static function unrevokeProblem(array $actor, array $cert): ?string
    {
        if (!self::canManage($actor, $cert)) {
            return 'FORBIDDEN';
        }
        return $cert['revokedAt'] === null ? 'NOT_REVOKED' : null;
    }

    /** @return array{status: string, revokedOn?: string} só a data, nunca o motivo */
    public static function publicView(array $cert): array
    {
        return $cert['revokedAt'] === null ? ['status' => 'valid'] : ['status' => 'revoked', 'revokedOn' => substr((string) $cert['revokedAt'], 0, 10)];
    }

    /** @return array{status: string, revokedOn?: string, share: bool} */
    public static function studentView(array $cert): array
    {
        return self::publicView($cert) + ['share' => $cert['revokedAt'] === null];
    }

    /** A linha do banco no formato das regras. @param array<string, mixed> $row */
    public static function fromRow(array $row): array
    {
        return ['tenant' => (int) $row['tenant_id'], 'revokedAt' => $row['revoked_at'] ?? null, 'revokedReason' => $row['revoked_reason'] ?? null];
    }
}
