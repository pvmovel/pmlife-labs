<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Platform;

use DateTimeImmutable;
use PDO;

/**
 * A marcação "pública na plataforma PMLife" (US119). Só o master da própria instituição ou o master da plataforma
 * mudam a opção, e cada mudança vai para a auditoria (`institution.public_listed`). Marcar de novo o que já está
 * marcado não grava nada.
 */
final class PublicListing
{
    public function __construct(private readonly PDO $pdo, private readonly Institutions $institutions, private readonly string $platform)
    {
    }

    /** @return bool se a marcação mudou */
    public function set(string $slug, bool $public, Actor $actor, DateTimeImmutable $now): bool
    {
        $allowed = $actor->role === 'platform_admin' || ($actor->role === 'tenant_admin' && $actor->tenantSlug === $slug);
        if (!$allowed) {
            throw new ListingForbidden('FORBIDDEN');
        }
        $institution = $this->institutions->bySlug($slug);
        if ($institution === null) {
            throw new ListingForbidden('FORBIDDEN');
        }
        if ($institution->publicListed === $public) {
            return false;
        }
        $this->pdo->beginTransaction();
        $st = $this->pdo->prepare("UPDATE `{$this->platform}`.`tenants` SET public_listed = ? WHERE id = ?");
        $st->execute([$public ? 1 : 0, $institution->id]);
        $audit = $this->pdo->prepare("INSERT INTO `{$this->platform}`.`audit_log` (tenant_id, actor_id, actor_role, action, detail, created_at) VALUES (?, ?, ?, 'institution.public_listed', ?, ?)");
        $audit->execute([$institution->id, $actor->id, $actor->role, json_encode(['public' => $public]), $now->format('Y-m-d H:i:s')]);
        $this->pdo->commit();
        return true;
    }
}
