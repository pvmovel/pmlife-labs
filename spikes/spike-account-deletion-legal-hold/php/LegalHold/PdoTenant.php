<?php
declare(strict_types=1);

namespace Spike\LegalHold;

use PDO;

/** O banco de uma instituição no MySQL (5.7 e 8.4). Toda consulta leva o tenant_id, como no produto. */
final class PdoTenant implements Tenant
{
    public function __construct(private readonly PDO $pdo, private readonly int $tenantId)
    {
    }

    /** @param list<mixed> $args */
    private function run(string $sql, array $args = []): \PDOStatement
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($args);
        return $stmt;
    }

    public function id(): int
    {
        return $this->tenantId;
    }

    public function settings(): array
    {
        $r = $this->run('SELECT name, serves_minors, regulated FROM spike_lh_settings WHERE tenant_id = ?', [$this->tenantId])->fetch(PDO::FETCH_ASSOC);
        return ['name' => (string) $r['name'], 'servesMinors' => (bool) $r['serves_minors'], 'regulated' => (bool) $r['regulated']];
    }

    public function configure(string $name, bool $servesMinors, bool $regulated): void
    {
        $this->run('REPLACE INTO spike_lh_settings (tenant_id, name, serves_minors, regulated) VALUES (?, ?, ?, ?)', [$this->tenantId, $name, (int) $servesMinors, (int) $regulated]);
    }

    public function atomic(callable $fn): mixed
    {
        $this->pdo->beginTransaction();
        try {
            $r = $fn();
            $this->pdo->commit();
            return $r;
        } catch (\Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    public function addPerson(int $userId, string $name, ?string $birthdate, string $status, ?string $avatar): void
    {
        $this->run('INSERT INTO spike_lh_people (tenant_id, user_id, display_name, avatar, birthdate, status) VALUES (?, ?, ?, ?, ?, ?)', [$this->tenantId, $userId, $name, $avatar, $birthdate, $status]);
    }

    public function person(int $userId): ?array
    {
        $r = $this->run('SELECT display_name, avatar, birthdate, status FROM spike_lh_people WHERE tenant_id = ? AND user_id = ?', [$this->tenantId, $userId])->fetch(PDO::FETCH_ASSOC);
        return $r === false ? null : $r;
    }

    public function setGuardian(int $userId, string $name, string $cpfCipher, string $termsVersion, string $now): void
    {
        $this->atomic(function () use ($userId, $name, $cpfCipher, $termsVersion, $now): void {
            $this->run('REPLACE INTO spike_lh_guardians (tenant_id, user_id, name, cpf_cipher, consent_at, terms_version) VALUES (?, ?, ?, ?, ?, ?)', [$this->tenantId, $userId, $name, $cpfCipher, $now, $termsVersion]);
            $this->run("UPDATE spike_lh_people SET status = 'active' WHERE tenant_id = ? AND user_id = ?", [$this->tenantId, $userId]);
        });
    }

    public function guardian(int $userId): ?array
    {
        $r = $this->run('SELECT name, cpf_cipher, consent_at, terms_version FROM spike_lh_guardians WHERE tenant_id = ? AND user_id = ?', [$this->tenantId, $userId])->fetch(PDO::FETCH_ASSOC);
        return $r === false ? null : $r;
    }

    public function savedPolicy(): array
    {
        $out = [];
        foreach ($this->run('SELECT doc_type, years FROM spike_lh_retention WHERE tenant_id = ?', [$this->tenantId])->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $out[(string) $r['doc_type']] = $r['years'] === null ? null : (int) $r['years'];
        }
        return $out;
    }

    public function savePolicy(array $years, string $actor, string $now): void
    {
        $this->atomic(function () use ($years, $actor, $now): void {
            foreach ($years as $type => $y) {
                $this->run('REPLACE INTO spike_lh_retention (tenant_id, doc_type, years, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)', [$this->tenantId, $type, $y, $actor, $now]);
            }
        });
    }

    public function addDocument(int $userId, string $type, string $title, string $holder, string $issuedAt): int
    {
        $this->run('INSERT INTO spike_lh_documents (tenant_id, user_id, type, title, holder_name, issued_at) VALUES (?, ?, ?, ?, ?, ?)', [$this->tenantId, $userId, $type, $title, $holder, $issuedAt]);
        return (int) $this->pdo->lastInsertId();
    }

    /** @param array<string, mixed> $r */
    private static function doc(array $r): array
    {
        return ['id' => (int) $r['id'], 'user_id' => (int) $r['user_id'], 'hold_permanent' => (int) $r['hold_permanent']] + $r;
    }

    public function document(int $id): ?array
    {
        $r = $this->run('SELECT * FROM spike_lh_documents WHERE tenant_id = ? AND id = ?', [$this->tenantId, $id])->fetch(PDO::FETCH_ASSOC);
        return $r === false ? null : self::doc($r);
    }

    public function documents(?int $userId = null): array
    {
        $rows = $userId === null
            ? $this->run('SELECT * FROM spike_lh_documents WHERE tenant_id = ? ORDER BY id', [$this->tenantId])
            : $this->run('SELECT * FROM spike_lh_documents WHERE tenant_id = ? AND user_id = ? ORDER BY id', [$this->tenantId, $userId]);
        return array_map([self::class, 'doc'], $rows->fetchAll(PDO::FETCH_ASSOC));
    }

    public function addChat(int $userId, string $body, string $at): void
    {
        $this->run('INSERT INTO spike_lh_chat (tenant_id, user_id, body, at) VALUES (?, ?, ?, ?)', [$this->tenantId, $userId, $body, $at]);
    }

    public function chat(): array
    {
        $rows = $this->run('SELECT c.id, c.user_id, p.display_name AS author, c.body, c.at, c.removed_at FROM spike_lh_chat c
                            JOIN spike_lh_people p ON p.tenant_id = c.tenant_id AND p.user_id = c.user_id WHERE c.tenant_id = ? ORDER BY c.id', [$this->tenantId])->fetchAll(PDO::FETCH_ASSOC);
        return array_map(static fn (array $r): array => ['id' => (int) $r['id'], 'user_id' => (int) $r['user_id']] + $r, $rows);
    }

    public function addFile(int $userId, string $name, string $at): void
    {
        $this->run('INSERT INTO spike_lh_files (tenant_id, user_id, name, at) VALUES (?, ?, ?, ?)', [$this->tenantId, $userId, $name, $at]);
    }

    public function files(): array
    {
        return array_map(static fn (array $r): array => ['id' => (int) $r['id'], 'user_id' => (int) $r['user_id']] + $r, $this->run('SELECT id, user_id, name, at FROM spike_lh_files WHERE tenant_id = ? ORDER BY id', [$this->tenantId])->fetchAll(PDO::FETCH_ASSOC));
    }

    public function addProgress(int $userId, string $mission, string $at): void
    {
        $this->run('INSERT IGNORE INTO spike_lh_progress (tenant_id, user_id, mission, done_at) VALUES (?, ?, ?, ?)', [$this->tenantId, $userId, $mission, $at]);
    }

    public function progressCount(int $userId): int
    {
        return (int) $this->run('SELECT COUNT(*) FROM spike_lh_progress WHERE tenant_id = ? AND user_id = ?', [$this->tenantId, $userId])->fetchColumn();
    }

    public function anonymizeProfile(int $userId, string $label): void
    {
        $this->run('UPDATE spike_lh_people SET display_name = ?, avatar = NULL, birthdate = NULL WHERE tenant_id = ? AND user_id = ?', [$label, $this->tenantId, $userId]);
    }

    public function removeGuardian(int $userId): void
    {
        $this->run('DELETE FROM spike_lh_guardians WHERE tenant_id = ? AND user_id = ?', [$this->tenantId, $userId]);
    }

    public function removeChat(int $userId, string $now): void
    {
        $this->run('UPDATE spike_lh_chat SET body = NULL, removed_at = ? WHERE tenant_id = ? AND user_id = ? AND removed_at IS NULL', [$now, $this->tenantId, $userId]);
    }

    public function removeFiles(int $userId): void
    {
        $this->run('DELETE FROM spike_lh_files WHERE tenant_id = ? AND user_id = ?', [$this->tenantId, $userId]);
    }

    public function undecidedDocuments(int $userId): array
    {
        return array_map([self::class, 'doc'], $this->run('SELECT * FROM spike_lh_documents WHERE tenant_id = ? AND user_id = ? AND anon_code IS NULL ORDER BY id', [$this->tenantId, $userId])->fetchAll(PDO::FETCH_ASSOC));
    }

    public function anonymizeDocument(int $id, string $code, string $label, string $now): void
    {
        $this->run('UPDATE spike_lh_documents SET holder_name = ?, anon_code = ?, hold_until = NULL, hold_permanent = 0, anonymized_at = ? WHERE tenant_id = ? AND id = ? AND anonymized_at IS NULL', [$label, $code, $now, $this->tenantId, $id]);
    }

    public function holdDocument(int $id, string $code, ?string $until): void
    {
        $this->run('UPDATE spike_lh_documents SET anon_code = ?, hold_until = ?, hold_permanent = ? WHERE tenant_id = ? AND id = ? AND anon_code IS NULL', [$code, $until, $until === null ? 1 : 0, $this->tenantId, $id]);
    }

    public function expiredHolds(string $now): array
    {
        return array_map([self::class, 'doc'], $this->run('SELECT * FROM spike_lh_documents WHERE tenant_id = ? AND hold_until IS NOT NULL AND hold_until <= ? AND anonymized_at IS NULL ORDER BY id', [$this->tenantId, $now])->fetchAll(PDO::FETCH_ASSOC));
    }
}
