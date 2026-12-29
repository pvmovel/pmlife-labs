<?php
declare(strict_types=1);

namespace Spike\LegalHold;

/**
 * Os contratos dos dois bancos. O PdoPlatform e o PdoTenant são os do produto (o MySQL da plataforma e o de cada
 * instituição, sem FK entre eles); o MemoryPlatform e o MemoryTenant guardam a demo na sessão do visitante, sem banco.
 * O verify roda o mesmo roteiro nos dois, e as regras (a decisão de cada documento) ficam no DeletionService.
 * As datas são texto em UTC ("AAAA-MM-DD hh:mm:ss"): o relógio vem de quem chama, para a demo avançar o tempo.
 */
interface Platform
{
    public function createUser(string $email, string $name, string $passwordHash, string $termsVersion, string $now): int;

    public function addMembership(int $userId, int $tenantId): void;

    /** @return array{id: int, email: string, display_name: string, password_hash: string, status: string, terms_version: string}|null */
    public function user(int $id): ?array;

    public function userIdByEmail(string $email): ?int;

    /** @return list<int> */
    public function memberships(int $userId): array;

    public function openSession(int $userId, string $now): string;

    public function sessionCount(int $userId): int;

    public function acceptTerms(int $userId, string $version): void;

    /** @return array{user_id: int, requested_at: string, scheduled_for: string, state: string, anon_code: ?string, claimed_at: ?string, done_at: ?string}|null */
    public function deletion(int $userId): ?array;

    /** O pedido novo (ou o de novo, depois de cancelado). @return bool false se já há um em andamento */
    public function requestDeletion(int $userId, string $now, string $scheduledFor): bool;

    /** Cancela, só na carência. @return bool false se o Cron já pegou ou a carência acabou */
    public function cancelDeletion(int $userId, string $now): bool;

    /** @return list<int> as contas vencidas, e as que um Cron parado deixou no meio (pegas antes de $staleBefore) */
    public function dueDeletions(string $now, string $staleBefore): array;

    /** Pega o pedido para este Cron (o UPDATE condicional). @return string|null o código do "Anônimo", ou null se outro pegou */
    public function claim(int $userId, string $now, string $staleBefore, string $newCode): ?string;

    /** @return list<int> as instituições já tratadas (o diário) */
    public function stepsDone(int $userId): array;

    public function markStep(int $userId, int $tenantId, string $now): void;

    /** O e-mail sai (fica livre), a senha e as sessões também, e o nome vira o "Anônimo". Pode rodar de novo. */
    public function anonymizeAccount(int $userId, string $label): void;

    public function finish(int $userId, string $now): void;
}

interface Tenant
{
    public function id(): int;

    /** @return array{name: string, servesMinors: bool, regulated: bool} */
    public function settings(): array;

    /** Roda tudo numa transação do banco da instituição. */
    public function atomic(callable $fn): mixed;

    public function addPerson(int $userId, string $name, ?string $birthdate, string $status, ?string $avatar): void;

    /** @return array{display_name: string, avatar: ?string, birthdate: ?string, status: string}|null */
    public function person(int $userId): ?array;

    /** O responsável com o aceite: a pessoa pendente fica ativa. */
    public function setGuardian(int $userId, string $name, string $cpfCipher, string $termsVersion, string $now): void;

    /** @return array{name: string, cpf_cipher: string, consent_at: string, terms_version: string}|null */
    public function guardian(int $userId): ?array;

    /** @return array<string, int|null> os anos por tipo que a instituição escolheu (null = permanente) */
    public function savedPolicy(): array;

    /** @param array<string, int|null> $years */
    public function savePolicy(array $years, string $actor, string $now): void;

    public function addDocument(int $userId, string $type, string $title, string $holder, string $issuedAt): int;

    /** @return array<string, mixed>|null */
    public function document(int $id): ?array;

    /** @return list<array<string, mixed>> */
    public function documents(?int $userId = null): array;

    public function addChat(int $userId, string $body, string $at): void;

    /** @return list<array{id: int, user_id: int, author: string, body: ?string, at: string, removed_at: ?string}> */
    public function chat(): array;

    public function addFile(int $userId, string $name, string $at): void;

    /** @return list<array{id: int, user_id: int, name: string, at: string}> */
    public function files(): array;

    public function addProgress(int $userId, string $mission, string $at): void;

    public function progressCount(int $userId): int;

    // A exclusão (cada passo pode rodar de novo sem mudar o resultado).

    public function anonymizeProfile(int $userId, string $label): void;

    public function removeGuardian(int $userId): void;

    public function removeChat(int $userId, string $now): void;

    public function removeFiles(int $userId): void;

    /** @return list<array<string, mixed>> os documentos da pessoa ainda sem decisão (sem anon_code) */
    public function undecidedDocuments(int $userId): array;

    public function anonymizeDocument(int $id, string $code, string $label, string $now): void;

    /** Guarda com o nome até $until (null = para sempre). */
    public function holdDocument(int $id, string $code, ?string $until): void;

    /** @return list<array<string, mixed>> os documentos em guarda cujo prazo venceu */
    public function expiredHolds(string $now): array;
}
