<?php
declare(strict_types=1);

namespace Spike\Revocation;

/**
 * O certificado no Open Badges 2.0 "hosted", com a revogação: a Assertion revogada leva `revoked: true` e o
 * `revocationReason` com um texto fixo. O motivo interno (estorno, fraude ou erro) nunca vai para o JSON público.
 */
final class OpenBadges
{
    public const CONTEXT = 'https://w3id.org/openbadges/v2';
    public const PUBLIC_REASON = 'Revogado pela instituição emissora.';

    /** @param array<string, mixed> $c a linha do certificado */
    public static function assertion(array $c, string $base): array
    {
        $a = [
            '@context' => self::CONTEXT,
            'type' => 'Assertion',
            'id' => "{$base}/ob.php?type=assertion&code={$c['code']}",
            'recipient' => ['type' => 'email', 'hashed' => true, 'salt' => (string) $c['salt'], 'identity' => 'sha256$' . $c['identity_hash']],
            'badge' => self::badgeUrl($base, (int) $c['tenant_id'], (string) $c['course_id']),
            'verification' => ['type' => 'hosted'],
            'issuedOn' => str_replace(' ', 'T', (string) $c['issued_at']) . 'Z',
            'evidence' => "{$base}/verify.php?code={$c['code']}",
        ];
        if (($c['revoked_at'] ?? null) !== null) {
            $a['revoked'] = true;
            $a['revocationReason'] = self::PUBLIC_REASON;
        }
        return $a;
    }

    public static function badgeClass(int $tenantId, string $courseId, string $courseTitle, string $base): array
    {
        return [
            '@context' => self::CONTEXT,
            'type' => 'BadgeClass',
            'id' => self::badgeUrl($base, $tenantId, $courseId),
            'name' => "Certificado: {$courseTitle}",
            'description' => "Concluiu todas as fases do curso {$courseTitle}.",
            'image' => "{$base}/certificate.v1.svg",
            'criteria' => ['narrative' => 'Concluir todas as fases do curso.'],
            'issuer' => "{$base}/ob.php?type=issuer&tenant={$tenantId}",
        ];
    }

    public static function issuer(int $tenantId, string $name, string $base): array
    {
        return ['@context' => self::CONTEXT, 'type' => 'Profile', 'id' => "{$base}/ob.php?type=issuer&tenant={$tenantId}", 'name' => $name, 'url' => "{$base}/"];
    }

    public static function badgeUrl(string $base, int $tenantId, string $courseId): string
    {
        return "{$base}/ob.php?type=badge&tenant={$tenantId}&course=" . rawurlencode($courseId);
    }
}
