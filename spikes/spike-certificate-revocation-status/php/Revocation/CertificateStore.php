<?php
declare(strict_types=1);

namespace Spike\Revocation;

use PDO;

/**
 * A tabela dos certificados com a revogação, e a auditoria. Revogar e desfazer são um UPDATE condicional (WHERE
 * revoked_at IS NULL, ou IS NOT NULL) na mesma transação da linha de auditoria: com dois admins ao mesmo tempo, só um
 * grava, e o outro recebe ALREADY_REVOKED (ou NOT_REVOKED), sem duas linhas na auditoria.
 */
final class CertificateStore
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    /** @return array<string, mixed> */
    public function issue(int $tenantId, string $studentName, string $courseId, string $courseTitle, string $institutionName, string $email): array
    {
        $salt = bin2hex(random_bytes(16));
        $code = CertificateCode::generate();
        $this->pdo->prepare(
            'INSERT INTO spike_revocable_certificates (code, tenant_id, student_name, course_id, course_title, institution_name, completed_on, issued_at, salt, identity_hash)
             VALUES (?, ?, ?, ?, ?, ?, UTC_DATE(), UTC_TIMESTAMP(), ?, ?)'
        )->execute([$code, $tenantId, $studentName, $courseId, $courseTitle, $institutionName, $salt, hash('sha256', strtolower(trim($email)) . $salt)]);
        return (array) $this->byCode($code);
    }

    /** @return array<string, mixed>|null */
    public function byCode(string $code): ?array
    {
        $stmt = $this->pdo->prepare('SELECT * FROM spike_revocable_certificates WHERE code = ?');
        $stmt->execute([$code]);
        $r = $stmt->fetch(PDO::FETCH_ASSOC);
        return $r === false ? null : $r;
    }

    /**
     * Os certificados da instituição, os mais novos primeiro, com a busca pelo código (com ou sem hífens) ou pelo nome
     * e o filtro por curso.
     *
     * @return list<array<string, mixed>>
     */
    public function list(int $tenantId, string $query = '', ?string $courseId = null): array
    {
        $sql = 'SELECT * FROM spike_revocable_certificates WHERE tenant_id = ?';
        $args = [$tenantId];
        $query = trim($query);
        if ($query !== '') {
            $code = strtoupper(str_replace(['-', ' '], '', $query));
            $sql .= ' AND (code LIKE ? OR student_name LIKE ?)';
            $like = static fn (string $v): string => '%' . addcslashes($v, '%_\\') . '%';
            $args[] = $like($code);
            $args[] = $like($query);
        }
        if ($courseId !== null && $courseId !== '') {
            $sql .= ' AND course_id = ?';
            $args[] = $courseId;
        }
        $stmt = $this->pdo->prepare($sql . ' ORDER BY issued_at DESC, id DESC LIMIT 200');
        $stmt->execute($args);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** Revoga. @return bool false se outro pedido revogou antes (a corrida) */
    public function revoke(array $cert, string $reason, ?string $note, string $actor): bool
    {
        return $this->change($cert, 'UPDATE spike_revocable_certificates SET revoked_at = UTC_TIMESTAMP(), revoked_reason = ? WHERE id = ? AND revoked_at IS NULL', [$reason, (int) $cert['id']], 'revoked', $reason, $note, $actor);
    }

    /** Desfaz a revogação; o histórico fica na auditoria. @return bool false se outro pedido desfez antes */
    public function unrevoke(array $cert, string $actor): bool
    {
        return $this->change($cert, 'UPDATE spike_revocable_certificates SET revoked_at = NULL, revoked_reason = NULL WHERE id = ? AND revoked_at IS NOT NULL', [(int) $cert['id']], 'unrevoked', null, null, $actor);
    }

    /** @return list<array<string, mixed>> a auditoria de um certificado, na ordem */
    public function audit(int $certificateId): array
    {
        $stmt = $this->pdo->prepare('SELECT action, reason, note, actor, at FROM spike_revocation_audit WHERE certificate_id = ? ORDER BY id');
        $stmt->execute([$certificateId]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /** A limpeza da demo: os certificados fictícios de mais de 1 dia somem, com a auditoria deles. */
    public function purgeDemo(): void
    {
        $this->pdo->exec('DELETE a FROM spike_revocation_audit a JOIN spike_revocable_certificates c ON c.id = a.certificate_id WHERE c.issued_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY)');
        $this->pdo->exec('DELETE FROM spike_revocable_certificates WHERE issued_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY)');
    }

    /** @param list<mixed> $args */
    private function change(array $cert, string $sql, array $args, string $action, ?string $reason, ?string $note, string $actor): bool
    {
        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare($sql);
            $stmt->execute($args);
            if ($stmt->rowCount() !== 1) {
                $this->pdo->rollBack();
                return false;
            }
            $note = $note === null || trim($note) === '' ? null : trim($note);
            $this->pdo->prepare('INSERT INTO spike_revocation_audit (tenant_id, certificate_id, action, reason, note, actor, at) VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())')
                ->execute([(int) $cert['tenant_id'], (int) $cert['id'], $action, $reason, $note, $actor]);
            $this->pdo->commit();
            return true;
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }
}
