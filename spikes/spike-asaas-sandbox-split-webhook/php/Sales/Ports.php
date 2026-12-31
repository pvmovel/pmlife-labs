<?php
declare(strict_types=1);

namespace Spike\Sales;

use RuntimeException;

/**
 * O gateway de pagamento (ADR-043, decisão 6). O AsaasGateway fala com o sandbox do Asaas; o FakeGateway faz o mesmo
 * sem rede, para os testes. Os valores vão em reais com 2 casas (o texto do SalesRules::apiValue) e voltam convertidos
 * para centavos. O PMLife nunca vê o cartão: o comprador paga na fatura do gateway (invoiceUrl).
 */
interface PaymentGateway
{
    /** A carteira da conta da chave (a do PMLife recebe o split). */
    public function walletId(string $apiKey): string;

    /**
     * A conta da instituição como subconta da conta do PMLife (a chave dela só vem agora).
     * @param array<string, mixed> $data
     * @return array{id: string, walletId: string, apiKey: string}
     */
    public function createAccount(string $parentKey, array $data): array;

    /**
     * Uma subconta que a conta já tem (a lista não traz a chave dela). Só os papéis do sandbox usam: lá a subconta só
     * recebe o split, e reaproveitá-la evita uma subconta nova a cada execução do CI.
     * @return array{id: string, walletId: string}|null
     */
    public function existingAccount(string $parentKey): ?array;

    /**
     * O webhook da conta, criado se ainda não houver um com a mesma URL (a conta aceita até 10).
     * @param array<string, mixed> $webhook
     */
    public function ensureWebhook(string $apiKey, array $webhook): void;

    /** A chave Pix da conta que emite (sem ela, o Asaas não recebe por Pix), criada se não houver uma ativa. @return bool se há uma ativa */
    public function ensurePixKey(string $apiKey): bool;

    public function createCustomer(string $apiKey, string $name, string $cpf): string;

    /**
     * A cobrança com o comprador escolhendo Pix, boleto ou cartão na fatura, e o split para a carteira do PMLife.
     * @return array{id: string, status: string, invoiceUrl: string, valueCents: int}
     */
    public function createPayment(string $apiKey, string $customerId, int $cents, string $dueDate, string $description, string $reference, string $splitWallet, string $splitPercent): array;

    /** Só no sandbox: confirma o pagamento como se o comprador tivesse pago (por Pix, se o sandbox aceitar). @return string o status */
    public function confirmSandbox(string $apiKey, string $paymentId): string;

    /** @return array{id: string, status: string, valueCents: int, netCents: ?int, split: list<array{walletId: string, cents: ?int, status: ?string}>} */
    public function payment(string $apiKey, string $paymentId): array;

    /** O estorno total. @return string o status */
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
 * Onde a venda fica guardada. O PdoStore é o do produto (o banco da instituição, com tenant_id); o FileStore guarda a
 * demo num arquivo fora do webroot, porque o webhook chega sem a sessão do visitante. As datas são texto em UTC.
 */
interface SalesStore
{
    /** Roda $fn com o banco travado (a transação, ou o flock do arquivo). */
    public function atomic(callable $fn): mixed;

    /** @return array{account_id: string, wallet_id: string, api_key_cipher: string, pmlife_wallet_id: string}|null */
    public function institution(int $tenantId): ?array;

    /** @param array{account_id: string, wallet_id: string, api_key_cipher: string, pmlife_wallet_id: string} $row */
    public function saveInstitution(int $tenantId, array $row): void;

    /** @param array{item: string, fullCents: int, currentCents: int, floorCents: int, accessDays: ?int} $offer */
    public function saveOffer(int $tenantId, string $offerId, string $title, array $offer): void;

    /** @return array{id: string, title: string, item: string, fullCents: int, currentCents: int, floorCents: int, accessDays: ?int}|null */
    public function offer(int $tenantId, string $offerId): ?array;

    /** @return list<array{id: string, title: string, item: string, fullCents: int, currentCents: int, floorCents: int, accessDays: ?int}> */
    public function offers(int $tenantId): array;

    /** @param array<string, mixed> $row */
    public function createPurchase(array $row): void;

    /** @return array<string, mixed>|null */
    public function purchase(string $id): ?array;

    /** @return array<string, mixed>|null */
    public function purchaseByPayment(string $paymentId): ?array;

    /** @param array<string, mixed> $fields */
    public function updatePurchase(string $id, array $fields): void;

    /** @return list<array<string, mixed>> as compras da sessão, da mais nova para a mais velha */
    public function purchasesOf(string $sessionKey): array;

    public function countSince(string $since): int;

    /** Grava o id do evento. @return bool false se ele já tinha chegado (o webhook repetido) */
    public function recordEvent(string $eventId, int $tenantId, string $paymentId, string $event, string $now): bool;
}
