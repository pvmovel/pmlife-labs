<?php
declare(strict_types=1);

namespace Spike\LegalHold;

use DateTimeImmutable;
use DateTimeZone;
use RuntimeException;

/**
 * Os casos de uso da US100 sobre os dois bancos: o cadastro com o responsável, a política de guarda, o pedido de
 * exclusão, o login que cancela na carência, o Cron que apaga (com o diário, retomável) e o Cron da guarda que vence.
 * As regras vêm todas do PrivacyRules; aqui só a ordem dos passos.
 */
final class PrivacyService
{
    /** Um Cron que parou no meio deixa o pedido "running"; outro o retoma depois deste tempo. */
    public const STALE_MINUTES = 10;

    /** @param array<int, Tenant> $tenants as instituições, pelo id */
    public function __construct(private readonly Platform $platform, private readonly array $tenants, private readonly CpfCipher $cipher)
    {
    }

    public function tenant(int $id): Tenant
    {
        return $this->tenants[$id] ?? throw new RuntimeException('TENANT_NOT_FOUND');
    }

    // ------------------------------------------------------------------------------------------- o cadastro

    /**
     * A conta nova na plataforma e na instituição.
     * @param array<string, mixed> $input a data de nascimento e o responsável, como chegaram
     * @return array{problem: ?string, userId?: int, minor?: bool, status?: string}
     */
    public function register(int $tenantId, string $name, string $email, string $password, array $input, string $now): array
    {
        $tenant = $this->tenant($tenantId);
        $reg = PrivacyRules::registration($tenant->settings(), $input, substr($now, 0, 10));
        if ($reg['problem'] !== null) {
            return ['problem' => $reg['problem']];
        }
        if ($this->platform->userIdByEmail($email) !== null) {
            return ['problem' => 'EMAIL_TAKEN'];
        }
        $userId = $this->platform->createUser($email, $name, password_hash($password, PASSWORD_DEFAULT), PrivacyRules::TERMS_VERSION, $now);
        $this->platform->addMembership($userId, $tenantId);
        $birthdate = $tenant->settings()['servesMinors'] ? (string) $input['birthdate'] : null;
        $tenant->addPerson($userId, $name, $birthdate, $reg['status'], null);
        $guardian = $input['guardian'] ?? null;
        if ($reg['minor'] && is_array($guardian)) {
            $tenant->setGuardian($userId, trim((string) $guardian['name']), $this->cipher->encrypt((string) $guardian['cpf']), PrivacyRules::TERMS_VERSION, $now);
        }
        return ['problem' => null, 'userId' => $userId, 'minor' => $reg['minor'], 'status' => $reg['status']];
    }

    /**
     * O responsável chega depois: a conta pendente do menor fica ativa.
     * @param array<string, mixed> $g
     */
    public function addGuardian(int $tenantId, int $userId, array $g, string $now): ?string
    {
        $tenant = $this->tenant($tenantId);
        $person = $tenant->person($userId);
        if ($person === null || $person['status'] !== 'pending_guardian') {
            return 'GUARDIAN_NOT_ALLOWED';
        }
        $problem = PrivacyRules::guardianProblem($g);
        if ($problem !== null) {
            return $problem;
        }
        $tenant->setGuardian($userId, trim((string) $g['name']), $this->cipher->encrypt((string) $g['cpf']), PrivacyRules::TERMS_VERSION, $now);
        return null;
    }

    /** @return array{name: string, cpf: string, consentAt: string}|null o responsável para o admin, com o CPF mascarado */
    public function guardianView(int $tenantId, int $userId): ?array
    {
        $g = $this->tenant($tenantId)->guardian($userId);
        return $g === null ? null : ['name' => $g['name'], 'cpf' => PrivacyRules::maskCpf($this->cipher->decrypt($g['cpf_cipher'])), 'consentAt' => $g['consent_at']];
    }

    // ------------------------------------------------------------------------------------- a política de guarda

    /** @return array<string, int|string> a política em vigor: a escolhida, e o padrão no resto */
    public function policy(int $tenantId): array
    {
        $tenant = $this->tenant($tenantId);
        $policy = PrivacyRules::defaultPolicy($tenant->settings()['regulated']);
        foreach ($tenant->savedPolicy() as $type => $years) {
            $policy[$type] = $years === null ? 'permanent' : $years;
        }
        return $policy;
    }

    /** @param array<string, mixed> $policy */
    public function setPolicy(int $tenantId, string $role, array $policy, string $actor, string $now): ?string
    {
        $tenant = $this->tenant($tenantId);
        $problem = PrivacyRules::policyProblem($role, $tenant->settings()['regulated'], $policy);
        if ($problem !== null) {
            return $problem;
        }
        $tenant->savePolicy(array_map(static fn ($v) => $v === 'permanent' ? null : (int) $v, $policy), $actor, $now);
        return null;
    }

    // ------------------------------------------------------------------------------- o pedido e o login

    /** @return array{status: string, deletion: ?array{state: string, scheduledFor: string}} */
    private function account(array $user): array
    {
        $d = $this->platform->deletion((int) $user['id']);
        return ['status' => (string) $user['status'], 'deletion' => $d === null ? null : ['state' => (string) $d['state'], 'scheduledFor' => (string) $d['scheduled_for']]];
    }

    /** @return array{problem: ?string, scheduledFor?: string} */
    public function requestDeletion(int $userId, string $password, string $now): array
    {
        $user = $this->platform->user($userId);
        if ($user === null) {
            return ['problem' => 'ACCOUNT_DELETED'];
        }
        $ok = $user['password_hash'] !== '' && password_verify($password, $user['password_hash']);
        $problem = PrivacyRules::deletionRequestProblem($this->account($user), $ok);
        if ($problem !== null) {
            return ['problem' => $problem];
        }
        $when = PrivacyRules::scheduledFor($now);
        if (!$this->platform->requestDeletion($userId, $now, $when)) {
            return ['problem' => 'ALREADY_REQUESTED'];
        }
        return ['problem' => null, 'scheduledFor' => $when];
    }

    /** @return array{problem: ?string, userId?: int, cancelled?: bool, termsOutdated?: bool} */
    public function login(string $email, string $password, string $now): array
    {
        $id = $this->platform->userIdByEmail($email);
        $user = $id === null ? null : $this->platform->user($id);
        if ($user === null || $user['password_hash'] === '' || !password_verify($password, $user['password_hash'])) {
            return ['problem' => 'INVALID_CREDENTIALS'];
        }
        $outcome = PrivacyRules::loginOutcome($this->account($user), $now);
        if ($outcome !== 'ok' && $outcome !== 'cancel_deletion') {
            return ['problem' => $outcome];
        }
        // A corrida com o Cron: se ele pegou o pedido entre a leitura e aqui, o UPDATE não muda nada e o login é recusado.
        if ($outcome === 'cancel_deletion' && !$this->platform->cancelDeletion((int) $user['id'], $now)) {
            return ['problem' => 'ACCOUNT_DELETING'];
        }
        $this->platform->openSession((int) $user['id'], $now);
        return ['problem' => null, 'userId' => (int) $user['id'], 'cancelled' => $outcome === 'cancel_deletion', 'termsOutdated' => PrivacyRules::termsOutdated($user['terms_version'])];
    }

    // ------------------------------------------------------------------------------------------- o Cron

    private static function minus(string $now, int $minutes): string
    {
        return (new DateTimeImmutable($now, new DateTimeZone('UTC')))->modify("-{$minutes} minutes")->format('Y-m-d H:i:s');
    }

    /**
     * O Cron diário da exclusão: pega cada pedido vencido (ou parado no meio) e trata a plataforma e cada instituição,
     * anotando o diário. $crashAfter simula a queda do processo depois de tantos bancos de instituição (a demo e o verify).
     * @return list<array{userId: int, code: string, tenants: list<int>}> o que este Cron tratou
     */
    public function runDeletions(string $now, ?int $crashAfter = null): array
    {
        $stale = self::minus($now, self::STALE_MINUTES);
        $done = [];
        foreach ($this->platform->dueDeletions($now, $stale) as $userId) {
            $code = $this->platform->claim($userId, $now, $stale, PrivacyRules::newAnonCode());
            if ($code === null) {
                continue; // outro Cron pegou antes
            }
            $label = PrivacyRules::anonLabel($code);
            // Primeiro a plataforma: o login para na hora e o e-mail fica livre. Rodar de novo não muda nada.
            $this->platform->anonymizeAccount($userId, $label);
            $skip = $this->platform->stepsDone($userId);
            $treated = [];
            foreach ($this->platform->memberships($userId) as $tenantId) {
                if (in_array($tenantId, $skip, true)) {
                    continue;
                }
                if ($crashAfter !== null && count($treated) >= $crashAfter) {
                    throw new RuntimeException('SIMULATED_CRASH');
                }
                $this->anonymizeIn($this->tenant($tenantId), $userId, $code, $now);
                $this->platform->markStep($userId, $tenantId, $now);
                $treated[] = $tenantId;
            }
            $this->platform->finish($userId, $now);
            $done[] = ['userId' => $userId, 'code' => $code, 'tenants' => $treated];
        }
        return $done;
    }

    /**
     * Um banco de instituição, numa transação: o perfil, o responsável, o chat, os arquivos e a decisão de cada documento.
     * Se o processo cair depois do COMMIT e antes do diário, rodar de novo dá o mesmo resultado (só os documentos sem
     * decisão são vistos).
     */
    public function anonymizeIn(Tenant $tenant, int $userId, string $code, string $now): void
    {
        $label = PrivacyRules::anonLabel($code);
        $policy = $this->policy($tenant->id());
        $tenant->atomic(function () use ($tenant, $userId, $code, $label, $now, $policy): void {
            $tenant->anonymizeProfile($userId, $label);
            $tenant->removeGuardian($userId);
            $tenant->removeChat($userId, $now);
            $tenant->removeFiles($userId);
            foreach ($tenant->undecidedDocuments($userId) as $doc) {
                $type = (string) $doc['type'];
                $r = PrivacyRules::documentAction($type, (string) $doc['issued_at'], $policy[$type] ?? 0, $now);
                if ($r['action'] === 'anonymize') {
                    $tenant->anonymizeDocument((int) $doc['id'], $code, $label, $now);
                } else {
                    $tenant->holdDocument((int) $doc['id'], $code, $r['until'] === 'permanent' ? null : $r['until']);
                }
            }
        });
    }

    /** O Cron da guarda: o documento cujo prazo venceu troca o nome pelo "Anônimo". @return int quantos */
    public function expireHolds(string $now): int
    {
        $n = 0;
        foreach ($this->tenants as $tenant) {
            foreach ($tenant->expiredHolds($now) as $doc) {
                $tenant->anonymizeDocument((int) $doc['id'], (string) $doc['anon_code'], PrivacyRules::anonLabel((string) $doc['anon_code']), $now);
                $n++;
            }
        }
        return $n;
    }
}
