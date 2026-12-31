<?php
declare(strict_types=1);

namespace Spike\Subs;

use RuntimeException;

/**
 * O gateway de pagamento, agora com a assinatura (US101). O AsaasGateway fala com o sandbox do Asaas; o FakeGateway
 * faz o mesmo sem rede, para os testes. Os valores vão em reais com 2 casas e voltam em centavos. O PMLife nunca vê o
 * cartão: o comprador paga cada cobrança na fatura do gateway (invoiceUrl).
 */
interface PaymentGateway
{
    /** A carteira da conta da chave. */
    public function walletId(string $apiKey): string;

    /**
     * A subconta que a conta já tem (só os papéis do sandbox: a subconta só recebe o split).
     * @return array{id: string, walletId: string}|null
     */
    public function existingAccount(string $parentKey): ?array;

    /**
     * A subconta nova (a chave dela só vem agora).
     * @param array<string, mixed> $data
     * @return array{id: string, walletId: string, apiKey: string}
     */
    public function createAccount(string $parentKey, array $data): array;

    /** @param array<string, mixed> $webhook */
    public function ensureWebhook(string $apiKey, array $webhook): void;

    /** @return bool se a conta tem uma chave Pix ativa (sem ela, o Asaas não recebe por Pix) */
    public function ensurePixKey(string $apiKey): bool;

    public function createCustomer(string $apiKey, string $name, string $cpf): string;

    /**
     * A cobrança única (o plano vitalício), com o split.
     * @return array{id: string, status: string, dueDate: string, invoiceUrl: string, valueCents: int}
     */
    public function createPayment(string $apiKey, string $customerId, int $cents, string $dueDate, string $description, string $reference, string $splitWallet, string $splitPercent): array;

    /**
     * A assinatura: o gateway gera cada cobrança no ciclo, com o split em todas. O $maxPayments para sozinho os planos
     * de 2 e 3 anos.
     * @return array{id: string, status: string}
     */
    public function createSubscription(string $apiKey, string $customerId, int $cents, string $cycle, string $nextDueDate, ?int $maxPayments, string $description, string $reference, string $splitWallet, string $splitPercent): array;

    /** @return list<array{id: string, status: string, dueDate: string, invoiceUrl: string, valueCents: int}> as cobranças da assinatura */
    public function subscriptionPayments(string $apiKey, string $subscriptionId): array;

    /** @return array{status: string, deleted: bool} */
    public function subscription(string $apiKey, string $subscriptionId): array;

    /** O cancelamento: o gateway para de gerar cobranças e apaga as que estão em aberto. */
    public function cancelSubscription(string $apiKey, string $subscriptionId): void;

    /** @return array{id: string, status: string, dueDate: string, invoiceUrl: string, valueCents: int, netCents: ?int, split: list<array{walletId: string, cents: ?int}>} */
    public function payment(string $apiKey, string $paymentId): array;

    /** Só no sandbox: confirma a cobrança como se o comprador tivesse pago. @return string o status */
    public function confirmSandbox(string $apiKey, string $paymentId): string;

    /** O estorno total da cobrança. @return string o status */
    public function refund(string $apiKey, string $paymentId): string;
}

/** O erro do gateway: o código e a descrição que ele deu (nunca a chave nem o corpo do pedido). */
final class GatewayError extends RuntimeException
{
    public function __construct(public readonly string $errorCode, public readonly int $httpStatus, public readonly string $description = '')
    {
        parent::__construct("{$errorCode} (HTTP {$httpStatus})" . ($description !== '' ? ": {$description}" : ''));
    }
}

/**
 * Onde as assinaturas ficam guardadas. O PdoStore é o do produto (o banco da instituição, com tenant_id); o FileStore
 * guarda a demo num arquivo fora do webroot, porque o webhook chega sem a sessão do visitante.
 * - o contrato: a oferta, o plano, quem paga, o id da assinatura no gateway e a situação (active ou cancelled);
 * - a cobrança: cada uma do contrato, com o vencimento e o estado (o acesso é calculado delas, SubsRules::accessState).
 */
interface SubsStore
{
    /** Roda $fn com o banco travado (a transação, ou o flock do arquivo). */
    public function atomic(callable $fn): mixed;

    /** @return array{account_id: string, wallet_id: string, api_key_cipher: string, pmlife_wallet_id: string}|null */
    public function institution(int $tenantId): ?array;

    /** @param array{account_id: string, wallet_id: string, api_key_cipher: string, pmlife_wallet_id: string} $row */
    public function saveInstitution(int $tenantId, array $row): void;

    /** @param array{id: string, kind: string, program: ?string, items: list<string>, plans: list<array<string, mixed>>} $offer */
    public function saveOffer(int $tenantId, string $title, array $offer): void;

    /** @return array<string, mixed>|null a oferta com o título */
    public function offer(int $tenantId, string $offerId): ?array;

    /** @return list<array<string, mixed>> */
    public function offers(int $tenantId): array;

    /** @param array<string, mixed> $row */
    public function createContract(array $row): void;

    /** @return array<string, mixed>|null */
    public function contract(string $id): ?array;

    /** @return array<string, mixed>|null */
    public function contractBySubscription(string $subscriptionId): ?array;

    /** @param array<string, mixed> $fields */
    public function updateContract(string $id, array $fields): void;

    /** @return list<array<string, mixed>> os contratos da sessão, do mais novo para o mais velho */
    public function contractsOf(string $sessionKey): array;

    public function countSince(string $since): int;

    /** @return array<string, mixed>|null a cobrança pelo id dela no gateway */
    public function charge(string $paymentId): ?array;

    /** @return list<array<string, mixed>> as cobranças do contrato, pelo vencimento */
    public function charges(string $contractId): array;

    /** A cobrança nova; a que já existe só ganha o link da fatura, se não tinha. @param array<string, mixed> $row */
    public function addCharge(array $row): void;

    /** @param array<string, mixed> $fields */
    public function updateCharge(string $paymentId, array $fields): void;

    /** Grava o id do evento. @return bool false se ele já tinha chegado (o webhook repetido) */
    public function recordEvent(string $eventId, int $tenantId, string $reference, string $event, string $now): bool;
}
