<?php
declare(strict_types=1);

namespace Spike\Sales;

/**
 * O gateway falso dos testes: faz o que o Asaas faz, sem rede. Guarda tudo num arquivo (para valer entre os pedidos do
 * servidor embutido do PHP) ou na memória. A tarifa fictícia é de R$ 0,99 por cobrança, e cada mudança de status deixa
 * um evento no formato do webhook do Asaas, que o teste entrega ao webhook.php como o Asaas entregaria.
 */
final class FakeGateway implements PaymentGateway
{
    public const PMLIFE_KEY = 'fake_pmlife_key';
    public const FEE_CENTS = 99;

    /** @var array<string, mixed> */
    private array $mem = ['accounts' => [], 'customers' => [], 'payments' => [], 'outbox' => [], 'seq' => 0];

    public function __construct(private readonly ?string $file = null)
    {
    }

    public function walletId(string $apiKey): string
    {
        return $this->with(function (array &$s) use ($apiKey): string {
            if ($apiKey === self::PMLIFE_KEY) {
                return 'wallet_pmlife';
            }
            foreach ($s['accounts'] as $a) {
                if ($a['apiKey'] === $apiKey) {
                    return $a['walletId'];
                }
            }
            throw new GatewayError('invalid_access_token', 401);
        });
    }

    public function createAccount(string $parentKey, array $data): array
    {
        return $this->with(function (array &$s) use ($parentKey, $data): array {
            if ($parentKey !== self::PMLIFE_KEY) {
                throw new GatewayError('invalid_access_token', 401);
            }
            foreach (['name', 'email', 'cpfCnpj', 'mobilePhone', 'incomeValue', 'address', 'addressNumber', 'province', 'postalCode'] as $field) {
                if (!isset($data[$field]) || $data[$field] === '') {
                    throw new GatewayError('invalid_' . $field, 400);
                }
            }
            $n = ++$s['seq'];
            $account = ['id' => "acc_{$n}", 'walletId' => "wallet_inst_{$n}", 'apiKey' => "fake_inst_key_{$n}", 'webhooks' => $data['webhooks'] ?? []];
            $s['accounts'][] = $account;
            return ['id' => $account['id'], 'walletId' => $account['walletId'], 'apiKey' => $account['apiKey']];
        });
    }

    public function existingAccount(string $parentKey): ?array
    {
        return $this->with(function (array &$s) use ($parentKey): ?array {
            if ($parentKey !== self::PMLIFE_KEY) {
                throw new GatewayError('invalid_access_token', 401);
            }
            $a = $s['accounts'][0] ?? null;
            return $a === null ? null : ['id' => $a['id'], 'walletId' => $a['walletId']];
        });
    }

    public function ensureWebhook(string $apiKey, array $webhook): void
    {
        $this->with(function (array &$s) use ($apiKey, $webhook): void {
            $s['webhooks'] ??= [];
            if (!in_array($webhook['url'], array_column($s['webhooks'], 'url'), true)) {
                $s['webhooks'][] = ['apiKey' => $apiKey, 'url' => $webhook['url']];
            }
        });
    }

    public function ensurePixKey(string $apiKey): bool
    {
        return $this->with(function (array &$s) use ($apiKey): bool {
            $s['pixKeys'] ??= [];
            $s['pixKeys'][$apiKey] = true;
            return true;
        });
    }

    /** Só no falso: quantos webhooks a conta tem. */
    public function webhookCount(string $apiKey): int
    {
        return $this->with(fn (array &$s): int => count(array_filter($s['webhooks'] ?? [], static fn (array $w): bool => $w['apiKey'] === $apiKey)));
    }

    public function createCustomer(string $apiKey, string $name, string $cpf): string
    {
        return $this->with(function (array &$s) use ($apiKey, $name, $cpf): string {
            $this->account($s, $apiKey);
            if (!SalesRules::cpfValid($cpf)) {
                throw new GatewayError('invalid_cpfCnpj', 400);
            }
            $id = 'cus_' . (++$s['seq']);
            $s['customers'][$id] = ['name' => $name];
            return $id;
        });
    }

    public function createPayment(string $apiKey, string $customerId, int $cents, string $dueDate, string $description, string $reference, string $splitWallet, string $splitPercent): array
    {
        return $this->with(function (array &$s) use ($apiKey, $customerId, $cents, $reference, $splitWallet, $splitPercent): array {
            $account = $this->account($s, $apiKey);
            if (!isset($s['customers'][$customerId])) {
                throw new GatewayError('invalid_customer', 400);
            }
            if ($splitWallet === $account['walletId']) {
                throw new GatewayError('invalid_split', 400, 'a carteira de quem emite não entra no split');
            }
            $id = 'pay_' . (++$s['seq']);
            $s['payments'][$id] = ['apiKey' => $apiKey, 'status' => 'PENDING', 'valueCents' => $cents, 'netCents' => null, 'reference' => $reference, 'splitWallet' => $splitWallet, 'splitBp' => (int) round((float) $splitPercent * 100), 'splitCents' => null];
            $this->emit($s, 'PAYMENT_CREATED', $id);
            return ['id' => $id, 'status' => 'PENDING', 'invoiceUrl' => "https://sandbox.fake.invalid/i/{$id}", 'valueCents' => $cents];
        });
    }

    public function confirmSandbox(string $apiKey, string $paymentId): string
    {
        return $this->with(function (array &$s) use ($apiKey, $paymentId): string {
            $p = &$this->pay($s, $apiKey, $paymentId);
            if ($p['status'] !== 'PENDING' && $p['status'] !== 'OVERDUE') {
                throw new GatewayError('invalid_action', 400, 'a cobrança não está pendente');
            }
            $p['status'] = 'RECEIVED';
            $p['netCents'] = $p['valueCents'] - self::FEE_CENTS;
            $p['splitCents'] = intdiv($p['netCents'] * $p['splitBp'], 10_000);
            $this->emit($s, 'PAYMENT_CONFIRMED', $paymentId);
            $this->emit($s, 'PAYMENT_RECEIVED', $paymentId);
            return 'RECEIVED';
        });
    }

    public function payment(string $apiKey, string $paymentId): array
    {
        return $this->with(function (array &$s) use ($apiKey, $paymentId): array {
            $p = $this->pay($s, $apiKey, $paymentId);
            return ['id' => $paymentId, 'status' => $p['status'], 'valueCents' => $p['valueCents'], 'netCents' => $p['netCents'], 'split' => [['walletId' => $p['splitWallet'], 'cents' => $p['splitCents'], 'status' => $p['splitCents'] === null ? 'PENDING' : 'DONE']]];
        });
    }

    public function refund(string $apiKey, string $paymentId): string
    {
        return $this->with(function (array &$s) use ($apiKey, $paymentId): string {
            $p = &$this->pay($s, $apiKey, $paymentId);
            if ($p['status'] !== 'RECEIVED' && $p['status'] !== 'CONFIRMED') {
                throw new GatewayError('invalid_action', 400, 'só a cobrança paga pode ser estornada');
            }
            $p['status'] = 'REFUNDED';
            $this->emit($s, 'PAYMENT_REFUNDED', $paymentId);
            return 'REFUNDED';
        });
    }

    /** Só no falso: o chargeback que o banco do comprador abriria. */
    public function chargeback(string $paymentId): void
    {
        $this->with(function (array &$s) use ($paymentId): void {
            $s['payments'][$paymentId]['status'] = 'CHARGEBACK_REQUESTED';
            $this->emit($s, 'PAYMENT_CHARGEBACK_REQUESTED', $paymentId);
        });
    }

    /** Os eventos que o Asaas mandaria ao webhook desde a última leitura, no formato dele. @return list<array<string, mixed>> */
    public function drainWebhooks(): array
    {
        return $this->with(function (array &$s): array {
            $out = $s['outbox'];
            $s['outbox'] = [];
            return $out;
        });
    }

    /** @return array<string, mixed> */
    private function account(array $s, string $apiKey): array
    {
        if ($apiKey === self::PMLIFE_KEY) {
            return ['apiKey' => $apiKey, 'walletId' => 'wallet_pmlife'];
        }
        foreach ($s['accounts'] as $a) {
            if ($a['apiKey'] === $apiKey) {
                return $a;
            }
        }
        throw new GatewayError('invalid_access_token', 401);
    }

    /** @return array<string, mixed> */
    private function &pay(array &$s, string $apiKey, string $id): array
    {
        if (!isset($s['payments'][$id]) || $s['payments'][$id]['apiKey'] !== $apiKey) {
            throw new GatewayError('not_found', 404);
        }
        return $s['payments'][$id];
    }

    private function emit(array &$s, string $event, string $paymentId): void
    {
        $p = $s['payments'][$paymentId];
        $s['outbox'][] = [
            'id' => 'evt_' . bin2hex(random_bytes(8)),
            'event' => $event,
            'dateCreated' => gmdate('Y-m-d H:i:s'),
            'payment' => ['object' => 'payment', 'id' => $paymentId, 'status' => $p['status'], 'value' => (float) SalesRules::apiValue($p['valueCents']), 'externalReference' => $p['reference']],
        ];
    }

    private function with(callable $fn): mixed
    {
        if ($this->file === null) {
            return $fn($this->mem);
        }
        $h = fopen($this->file, 'c+');
        flock($h, LOCK_EX);
        try {
            $raw = stream_get_contents($h);
            $s = $raw !== '' && $raw !== false ? json_decode($raw, true) : $this->mem;
            $out = $fn($s);
            ftruncate($h, 0);
            rewind($h);
            fwrite($h, (string) json_encode($s));
            return $out;
        } finally {
            flock($h, LOCK_UN);
            fclose($h);
        }
    }
}
