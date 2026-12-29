<?php
declare(strict_types=1);

namespace Spike\LegalHold;

/**
 * Os dois bancos da demo, guardados na sessão do visitante (um array), com as mesmas respostas do PdoPlatform e do
 * PdoTenant: o verify roda o mesmo roteiro nos quatro. Assim a demo do labs não precisa de tabelas no banco.
 */
final class MemoryPlatform implements Platform
{
    /** @param array<string, mixed> $db */
    public function __construct(private array &$db)
    {
        $this->db += ['seq' => 0, 'users' => [], 'sessions' => [], 'memberships' => [], 'deletions' => [], 'steps' => []];
    }

    public function createUser(string $email, string $name, string $passwordHash, string $termsVersion, string $now): int
    {
        $id = ++$this->db['seq'];
        $this->db['users'][$id] = ['id' => $id, 'email' => strtolower(trim($email)), 'display_name' => $name, 'password_hash' => $passwordHash, 'status' => 'active', 'terms_version' => $termsVersion];
        return $id;
    }

    public function addMembership(int $userId, int $tenantId): void
    {
        $this->db['memberships'][$userId][$tenantId] = true;
    }

    public function user(int $id): ?array
    {
        return $this->db['users'][$id] ?? null;
    }

    public function userIdByEmail(string $email): ?int
    {
        foreach ($this->db['users'] as $u) {
            if ($u['email'] === strtolower(trim($email))) {
                return (int) $u['id'];
            }
        }
        return null;
    }

    public function memberships(int $userId): array
    {
        $ids = array_map('intval', array_keys($this->db['memberships'][$userId] ?? []));
        sort($ids);
        return $ids;
    }

    public function openSession(int $userId, string $now): string
    {
        $id = bin2hex(random_bytes(32));
        $this->db['sessions'][$id] = $userId;
        return $id;
    }

    public function sessionCount(int $userId): int
    {
        return count(array_filter($this->db['sessions'], static fn ($u) => $u === $userId));
    }

    public function acceptTerms(int $userId, string $version): void
    {
        $this->db['users'][$userId]['terms_version'] = $version;
    }

    public function deletion(int $userId): ?array
    {
        return $this->db['deletions'][$userId] ?? null;
    }

    public function requestDeletion(int $userId, string $now, string $scheduledFor): bool
    {
        $d = $this->db['deletions'][$userId] ?? null;
        if ($d !== null && $d['state'] !== 'cancelled') {
            return false;
        }
        $this->db['deletions'][$userId] = ['user_id' => $userId, 'requested_at' => $now, 'scheduled_for' => $scheduledFor, 'state' => 'pending', 'anon_code' => null, 'claimed_at' => null, 'done_at' => null];
        return true;
    }

    public function cancelDeletion(int $userId, string $now): bool
    {
        $d = $this->db['deletions'][$userId] ?? null;
        if ($d === null || $d['state'] !== 'pending' || !($d['scheduled_for'] > $now)) {
            return false;
        }
        $this->db['deletions'][$userId]['state'] = 'cancelled';
        return true;
    }

    private static function claimable(array $d, string $now, string $staleBefore): bool
    {
        return ($d['state'] === 'pending' && $d['scheduled_for'] <= $now) || ($d['state'] === 'running' && $d['claimed_at'] <= $staleBefore);
    }

    public function dueDeletions(string $now, string $staleBefore): array
    {
        $due = array_values(array_filter($this->db['deletions'], static fn (array $d): bool => self::claimable($d, $now, $staleBefore)));
        usort($due, static fn (array $a, array $b): int => [$a['scheduled_for'], $a['user_id']] <=> [$b['scheduled_for'], $b['user_id']]);
        return array_map(static fn (array $d): int => (int) $d['user_id'], $due);
    }

    public function claim(int $userId, string $now, string $staleBefore, string $newCode): ?string
    {
        $d = $this->db['deletions'][$userId] ?? null;
        if ($d === null || !self::claimable($d, $now, $staleBefore)) {
            return null;
        }
        $code = $d['anon_code'] ?? $newCode;
        $this->db['deletions'][$userId] = ['state' => 'running', 'claimed_at' => $now, 'anon_code' => $code] + $d;
        return $code;
    }

    public function stepsDone(int $userId): array
    {
        $ids = array_map('intval', array_keys($this->db['steps'][$userId] ?? []));
        sort($ids);
        return $ids;
    }

    public function markStep(int $userId, int $tenantId, string $now): void
    {
        $this->db['steps'][$userId][$tenantId] ??= $now;
    }

    public function anonymizeAccount(int $userId, string $label): void
    {
        $this->db['users'][$userId] = ['email' => "deleted-{$userId}@anon.invalid", 'display_name' => $label, 'password_hash' => '', 'status' => 'deleted'] + $this->db['users'][$userId];
        $this->db['sessions'] = array_filter($this->db['sessions'], static fn ($u) => $u !== $userId);
    }

    public function finish(int $userId, string $now): void
    {
        if (($this->db['deletions'][$userId]['state'] ?? null) === 'running') {
            $this->db['deletions'][$userId] = ['state' => 'done', 'done_at' => $now] + $this->db['deletions'][$userId];
        }
    }
}

final class MemoryTenant implements Tenant
{
    /** @param array<string, mixed> $db */
    public function __construct(private array &$db, private readonly int $tenantId)
    {
        $this->db += ['settings' => ['name' => '', 'servesMinors' => false, 'regulated' => false], 'seq' => 0, 'people' => [], 'guardians' => [], 'documents' => [], 'chat' => [], 'files' => [], 'progress' => [], 'retention' => []];
    }

    public function id(): int
    {
        return $this->tenantId;
    }

    public function settings(): array
    {
        return $this->db['settings'];
    }

    public function configure(string $name, bool $servesMinors, bool $regulated): void
    {
        $this->db['settings'] = ['name' => $name, 'servesMinors' => $servesMinors, 'regulated' => $regulated];
    }

    public function atomic(callable $fn): mixed
    {
        // A demo roda um pedido por vez na sessão: se o passo falhar, a cópia volta (como o ROLLBACK).
        $copy = $this->db;
        try {
            return $fn();
        } catch (\Throwable $e) {
            $this->db = $copy;
            throw $e;
        }
    }

    private function nextId(): int
    {
        return ++$this->db['seq'];
    }

    public function addPerson(int $userId, string $name, ?string $birthdate, string $status, ?string $avatar): void
    {
        $this->db['people'][$userId] = ['display_name' => $name, 'avatar' => $avatar, 'birthdate' => $birthdate, 'status' => $status];
    }

    public function person(int $userId): ?array
    {
        return $this->db['people'][$userId] ?? null;
    }

    public function setGuardian(int $userId, string $name, string $cpfCipher, string $termsVersion, string $now): void
    {
        $this->db['guardians'][$userId] = ['name' => $name, 'cpf_cipher' => $cpfCipher, 'consent_at' => $now, 'terms_version' => $termsVersion];
        if (isset($this->db['people'][$userId])) {
            $this->db['people'][$userId]['status'] = 'active';
        }
    }

    public function guardian(int $userId): ?array
    {
        return $this->db['guardians'][$userId] ?? null;
    }

    public function savedPolicy(): array
    {
        return $this->db['retention'];
    }

    public function savePolicy(array $years, string $actor, string $now): void
    {
        foreach ($years as $type => $y) {
            $this->db['retention'][$type] = $y;
        }
    }

    public function addDocument(int $userId, string $type, string $title, string $holder, string $issuedAt): int
    {
        $id = $this->nextId();
        $this->db['documents'][$id] = ['id' => $id, 'user_id' => $userId, 'hold_permanent' => 0, 'tenant_id' => $this->tenantId, 'type' => $type, 'title' => $title, 'holder_name' => $holder, 'issued_at' => $issuedAt, 'anon_code' => null, 'hold_until' => null, 'anonymized_at' => null];
        return $id;
    }

    public function document(int $id): ?array
    {
        return $this->db['documents'][$id] ?? null;
    }

    public function documents(?int $userId = null): array
    {
        return array_values(array_filter($this->db['documents'], static fn (array $d): bool => $userId === null || $d['user_id'] === $userId));
    }

    public function addChat(int $userId, string $body, string $at): void
    {
        $id = $this->nextId();
        $this->db['chat'][$id] = ['id' => $id, 'user_id' => $userId, 'body' => $body, 'at' => $at, 'removed_at' => null];
    }

    public function chat(): array
    {
        return array_values(array_map(fn (array $c): array => ['id' => $c['id'], 'user_id' => $c['user_id'], 'author' => (string) ($this->db['people'][$c['user_id']]['display_name'] ?? ''), 'body' => $c['body'], 'at' => $c['at'], 'removed_at' => $c['removed_at']], $this->db['chat']));
    }

    public function addFile(int $userId, string $name, string $at): void
    {
        $id = $this->nextId();
        $this->db['files'][$id] = ['id' => $id, 'user_id' => $userId, 'name' => $name, 'at' => $at];
    }

    public function files(): array
    {
        return array_values($this->db['files']);
    }

    public function addProgress(int $userId, string $mission, string $at): void
    {
        $this->db['progress'][$userId][$mission] ??= $at;
    }

    public function progressCount(int $userId): int
    {
        return count($this->db['progress'][$userId] ?? []);
    }

    public function anonymizeProfile(int $userId, string $label): void
    {
        if (isset($this->db['people'][$userId])) {
            $this->db['people'][$userId] = ['display_name' => $label, 'avatar' => null, 'birthdate' => null] + $this->db['people'][$userId];
        }
    }

    public function removeGuardian(int $userId): void
    {
        unset($this->db['guardians'][$userId]);
    }

    public function removeChat(int $userId, string $now): void
    {
        foreach ($this->db['chat'] as $id => $c) {
            if ($c['user_id'] === $userId && $c['removed_at'] === null) {
                $this->db['chat'][$id] = ['body' => null, 'removed_at' => $now] + $c;
            }
        }
    }

    public function removeFiles(int $userId): void
    {
        $this->db['files'] = array_filter($this->db['files'], static fn (array $f): bool => $f['user_id'] !== $userId);
    }

    public function undecidedDocuments(int $userId): array
    {
        return array_values(array_filter($this->db['documents'], static fn (array $d): bool => $d['user_id'] === $userId && $d['anon_code'] === null));
    }

    public function anonymizeDocument(int $id, string $code, string $label, string $now): void
    {
        $d = $this->db['documents'][$id] ?? null;
        if ($d !== null && $d['anonymized_at'] === null) {
            $this->db['documents'][$id] = ['holder_name' => $label, 'anon_code' => $code, 'hold_until' => null, 'hold_permanent' => 0, 'anonymized_at' => $now] + $d;
        }
    }

    public function holdDocument(int $id, string $code, ?string $until): void
    {
        $d = $this->db['documents'][$id] ?? null;
        if ($d !== null && $d['anon_code'] === null) {
            $this->db['documents'][$id] = ['anon_code' => $code, 'hold_until' => $until, 'hold_permanent' => $until === null ? 1 : 0] + $d;
        }
    }

    public function expiredHolds(string $now): array
    {
        return array_values(array_filter($this->db['documents'], static fn (array $d): bool => $d['hold_until'] !== null && $d['hold_until'] <= $now && $d['anonymized_at'] === null));
    }
}
