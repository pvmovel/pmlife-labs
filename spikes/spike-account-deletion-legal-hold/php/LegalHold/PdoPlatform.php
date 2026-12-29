<?php
declare(strict_types=1);

namespace Spike\LegalHold;

use PDO;

/** O banco da plataforma no MySQL (5.7 e 8.4). As trocas de estado da exclusão são UPDATEs condicionais. */
final class PdoPlatform implements Platform
{
    public function __construct(private readonly PDO $pdo)
    {
    }

    /** @param list<mixed> $args */
    private function run(string $sql, array $args = []): \PDOStatement
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($args);
        return $stmt;
    }

    public function createUser(string $email, string $name, string $passwordHash, string $termsVersion, string $now): int
    {
        $this->run('INSERT INTO spike_lh_users (email, display_name, password_hash, status, terms_version, created_at) VALUES (?, ?, ?, ?, ?, ?)', [strtolower(trim($email)), $name, $passwordHash, 'active', $termsVersion, $now]);
        return (int) $this->pdo->lastInsertId();
    }

    public function addMembership(int $userId, int $tenantId): void
    {
        $this->run('INSERT IGNORE INTO spike_lh_memberships (user_id, tenant_id) VALUES (?, ?)', [$userId, $tenantId]);
    }

    public function user(int $id): ?array
    {
        $r = $this->run('SELECT id, email, display_name, password_hash, status, terms_version FROM spike_lh_users WHERE id = ?', [$id])->fetch(PDO::FETCH_ASSOC);
        return $r === false ? null : ['id' => (int) $r['id']] + $r;
    }

    public function userIdByEmail(string $email): ?int
    {
        $id = $this->run('SELECT id FROM spike_lh_users WHERE email = ?', [strtolower(trim($email))])->fetchColumn();
        return $id === false ? null : (int) $id;
    }

    public function memberships(int $userId): array
    {
        return array_map('intval', $this->run('SELECT tenant_id FROM spike_lh_memberships WHERE user_id = ? ORDER BY tenant_id', [$userId])->fetchAll(PDO::FETCH_COLUMN));
    }

    public function openSession(int $userId, string $now): string
    {
        $id = bin2hex(random_bytes(32));
        $this->run('INSERT INTO spike_lh_sessions (id, user_id, created_at) VALUES (?, ?, ?)', [$id, $userId, $now]);
        return $id;
    }

    public function sessionCount(int $userId): int
    {
        return (int) $this->run('SELECT COUNT(*) FROM spike_lh_sessions WHERE user_id = ?', [$userId])->fetchColumn();
    }

    public function acceptTerms(int $userId, string $version): void
    {
        $this->run('UPDATE spike_lh_users SET terms_version = ? WHERE id = ?', [$version, $userId]);
    }

    public function deletion(int $userId): ?array
    {
        $r = $this->run('SELECT user_id, requested_at, scheduled_for, state, anon_code, claimed_at, done_at FROM spike_lh_deletions WHERE user_id = ?', [$userId])->fetch(PDO::FETCH_ASSOC);
        return $r === false ? null : ['user_id' => (int) $r['user_id']] + $r;
    }

    public function requestDeletion(int $userId, string $now, string $scheduledFor): bool
    {
        if ($this->run('INSERT IGNORE INTO spike_lh_deletions (user_id, requested_at, scheduled_for, state) VALUES (?, ?, ?, ?)', [$userId, $now, $scheduledFor, 'pending'])->rowCount() === 1) {
            return true;
        }
        return $this->run("UPDATE spike_lh_deletions SET requested_at = ?, scheduled_for = ?, state = 'pending', anon_code = NULL, claimed_at = NULL, done_at = NULL WHERE user_id = ? AND state = 'cancelled'", [$now, $scheduledFor, $userId])->rowCount() === 1;
    }

    public function cancelDeletion(int $userId, string $now): bool
    {
        return $this->run("UPDATE spike_lh_deletions SET state = 'cancelled' WHERE user_id = ? AND state = 'pending' AND scheduled_for > ?", [$userId, $now])->rowCount() === 1;
    }

    public function dueDeletions(string $now, string $staleBefore): array
    {
        return array_map('intval', $this->run("SELECT user_id FROM spike_lh_deletions WHERE (state = 'pending' AND scheduled_for <= ?) OR (state = 'running' AND claimed_at <= ?) ORDER BY scheduled_for, user_id", [$now, $staleBefore])->fetchAll(PDO::FETCH_COLUMN));
    }

    public function claim(int $userId, string $now, string $staleBefore, string $newCode): ?string
    {
        // O código sorteado só entra na primeira vez (o COALESCE): a retomada usa o mesmo "Anônimo" em todos os bancos.
        $n = $this->run("UPDATE spike_lh_deletions SET state = 'running', claimed_at = ?, anon_code = COALESCE(anon_code, ?)
                         WHERE user_id = ? AND ((state = 'pending' AND scheduled_for <= ?) OR (state = 'running' AND claimed_at <= ?))", [$now, $newCode, $userId, $now, $staleBefore])->rowCount();
        return $n === 1 ? (string) $this->deletion($userId)['anon_code'] : null;
    }

    public function stepsDone(int $userId): array
    {
        return array_map('intval', $this->run('SELECT tenant_id FROM spike_lh_deletion_steps WHERE user_id = ? ORDER BY tenant_id', [$userId])->fetchAll(PDO::FETCH_COLUMN));
    }

    public function markStep(int $userId, int $tenantId, string $now): void
    {
        $this->run('INSERT IGNORE INTO spike_lh_deletion_steps (user_id, tenant_id, done_at) VALUES (?, ?, ?)', [$userId, $tenantId, $now]);
    }

    public function anonymizeAccount(int $userId, string $label): void
    {
        $this->pdo->beginTransaction();
        try {
            // O e-mail vira um marcador único e inválido (.invalid, RFC 2606): o endereço de verdade fica livre.
            $this->run("UPDATE spike_lh_users SET email = CONCAT('deleted-', id, '@anon.invalid'), display_name = ?, password_hash = '', status = 'deleted' WHERE id = ?", [$label, $userId]);
            $this->run('DELETE FROM spike_lh_sessions WHERE user_id = ?', [$userId]);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    public function finish(int $userId, string $now): void
    {
        $this->run("UPDATE spike_lh_deletions SET state = 'done', done_at = ? WHERE user_id = ? AND state = 'running'", [$now, $userId]);
    }
}
