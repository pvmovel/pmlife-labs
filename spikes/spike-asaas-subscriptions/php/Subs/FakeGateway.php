<?php
declare(strict_types=1);

namespace Spike\Subs;

/**
 * O gateway falso dos testes: faz o que o Asaas faz, sem rede, agora com a assinatura. Guarda tudo num arquivo (para
 * valer entre os pedidos do servidor embutido do PHP) ou na memória. A tarifa fictícia é de R$ 0,99 por cobrança, e
 * cada mudança deixa um evento no formato do webhook do Asaas (a cobrança da assinatura leva o id dela em
 * payment.subscription), que o teste entrega ao webhook.php como o Asaas entregaria.
 */
final class FakeGateway implements PaymentGateway
{
    public const PMLIFE_KEY = 'fake_pmlife_key';
    public const FEE_CENTS = 99;

    /** @var array<string, mixed> */
    private array $mem = ['accounts' => [], 'customers' => [], 'payments' => [], 'subscriptions' => [], 'webhooks' => [], 'outbox' => [], 'seq' => 0];

    public function __construct(private readonly ?string $file = null)
    {
    }

    public function walletId(string $apiKey): string
    {
        return $this->with(fn (array &$s): string => $this->account($s, $apiKey)['walletId']);
    }

    public function existingAccount(string $parentKey): ?array
    {
        return $this->with(function (array &$s) use ($parentKey): ?array {
            $this->parent($parentKey);
            $a = $s['accounts'][0] ?? null;
            return $a === null ? null : ['id' => $a['id'], 'walletId' => $a['walletId']];
        });
    }

    public function createAccount(string $parentKey, array $data): array
    {
        return $this->with(function (array &$s) use ($parentKey, $data): array {
            $this->parent($parentKey);
            foreach (['name', 'email', 'cpfCnpj', 'mobilePhone', 'incomeValue', 'address', 'addressNumber', 'province', 'postalCode'] as $field) {
                if (!isset($data[$field]) || $data[$field] === '') {
                    throw new GatewayError('invalid_' . $field, 400);
                }
            }
            $n = ++$s['seq'];
            $a = ['id' => "acc_{$n}", 'walletId' => "wallet_inst_{$n}", 'apiKey' => "fake_inst_key_{$n}"];
            $s['accounts'][] = $a;
            return $a;
        });
    }

    public function ensureWebhook(string $apiKey, array $webhook): void
    {
        $this->with(function (array &$s) use ($apiKey, $webhook): void {
            foreach (array_diff($webhook['events'], SubsRules::WEBHOOK_EVENTS) as $bad) {
                throw new GatewayError('invalid_events', 400, "O evento {$bad} é inválido");
            }
            if (!in_array($webhook['url'], array_column($s['webhooks'], 'url'), true)) {
                $s['webhooks'][] = ['apiKey' => $apiKey, 'url' => $webhook['url']];
            }
        });
    }

    /** Só no falso: quantos webhooks a conta tem. */
    public function webhookCount(string $apiKey): int
    {
        return $this->with(fn (array &$s): int => count(array_filter($s['webhooks'], static fn (array $w): bool => $w['apiKey'] === $apiKey)));
    }

    public function ensurePixKey(string $apiKey): bool
    {
        return true;
    }

    public function createCustomer(string $apiKey, string $name, string $cpf): string
    {
        return $this->with(function (array &$s) use ($apiKey, $name, $cpf): string {
            $this->account($s, $apiKey);
            if (!SubsRules::cpfValid($cpf)) {
                throw new GatewayError('invalid_cpfCnpj', 400);
            }
            $id = 'cus_' . (++$s['seq']);
            $s['customers'][$id] = ['name' => $name];
            return $id;
        });
    }

    public function createPayment(string $apiKey, string $customerId, int $cents, string $dueDate, string $description, string $reference, string $splitWallet, string $splitPercent): array
    {
        return $this->with(function (array &$s) use ($apiKey, $customerId, $cents, $dueDate, $reference, $splitWallet, $splitPercent): array {
            $this->checkCharge($s, $apiKey, $customerId, $splitWallet);
            $id = $this->newPayment($s, $apiKey, null, $cents, $dueDate, $reference, $splitWallet, $splitPercent);
            return $this->row($s, $id);
        });
    }

    public function createSubscription(string $apiKey, string $customerId, int $cents, string $cycle, string $nextDueDate, ?int $maxPayments, string $description, string $reference, string $splitWallet, string $splitPercent): array
    {
        return $this->with(function (array &$s) use ($apiKey, $customerId, $cents, $cycle, $nextDueDate, $maxPayments, $reference, $splitWallet, $splitPercent): array {
            $this->checkCharge($s, $apiKey, $customerId, $splitWallet);
            $months = ['MONTHLY' => 1, 'QUARTERLY' => 3, 'SEMIANNUALLY' => 6, 'YEARLY' => 12][$cycle] ?? throw new GatewayError('invalid_cycle', 400);
            $id = 'sub_' . (++$s['seq']);
            $s['subscriptions'][$id] = ['apiKey' => $apiKey, 'status' => 'ACTIVE', 'deleted' => false, 'cents' => $cents, 'months' => $months, 'nextDue' => $nextDueDate, 'max' => $maxPayments, 'count' => 0, 'reference' => $reference, 'splitWallet' => $splitWallet, 'splitPercent' => $splitPercent];
            $this->nextOf($s, $id);
            return ['id' => $id, 'status' => 'ACTIVE'];
        });
    }

    /**
     * Só no falso: o gateway gera a próxima cobrança da assinatura (o Asaas gera antes do vencimento). Com os planos de 2
     * e 3 anos completos, não gera mais, e a assinatura expira. @return string|null o id da cobrança nova
     */
    public function nextCharge(string $subscriptionId): ?string
    {
        return $this->with(fn (array &$s): ?string => $this->nextOf($s, $subscriptionId));
    }

    public function subscriptionPayments(string $apiKey, string $subscriptionId): array
    {
        return $this->with(function (array &$s) use ($apiKey, $subscriptionId): array {
            $this->sub($s, $apiKey, $subscriptionId);
            $out = [];
            foreach ($s['payments'] as $id => $p) {
                if ($p['subscription'] === $subscriptionId && $p['status'] !== 'DELETED') {
                    $out[] = $this->row($s, (string) $id);
                }
            }
            return $out;
        });
    }

    public function subscription(string $apiKey, string $subscriptionId): array
    {
        return $this->with(function (array &$s) use ($apiKey, $subscriptionId): array {
            $sub = $this->sub($s, $apiKey, $subscriptionId);
            return ['status' => $sub['status'], 'deleted' => $sub['deleted']];
        });
    }

    public function cancelSubscription(string $apiKey, string $subscriptionId): void
    {
        $this->with(function (array &$s) use ($apiKey, $subscriptionId): void {
            $this->sub($s, $apiKey, $subscriptionId);
            $s['subscriptions'][$subscriptionId]['status'] = 'INACTIVE';
            $s['subscriptions'][$subscriptionId]['deleted'] = true;
            foreach ($s['payments'] as $id => $p) {
                if ($p['subscription'] === $subscriptionId && in_array($p['status'], ['PENDING', 'OVERDUE'], true)) {
                    $s['payments'][$id]['status'] = 'DELETED';
                    $this->emit($s, 'PAYMENT_DELETED', (string) $id);
                }
            }
            $s['outbox'][] = ['id' => 'evt_' . bin2hex(random_bytes(8)), 'event' => 'SUBSCRIPTION_DELETED', 'dateCreated' => gmdate('Y-m-d H:i:s'), 'subscription' => ['object' => 'subscription', 'id' => $subscriptionId, 'status' => 'INACTIVE', 'deleted' => true, 'externalReference' => $s['subscriptions'][$subscriptionId]['reference']]];
        });
    }

    public function payment(string $apiKey, string $paymentId): array
    {
        return $this->with(function (array &$s) use ($apiKey, $paymentId): array {
            $p = $this->pay($s, $apiKey, $paymentId);
            return $this->row($s, $paymentId) + ['netCents' => $p['netCents'], 'split' => [['walletId' => $p['splitWallet'], 'cents' => $p['splitCents']]]];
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
            unset($p);
            $this->emit($s, 'PAYMENT_CONFIRMED', $paymentId);
            $this->emit($s, 'PAYMENT_RECEIVED', $paymentId);
            return 'RECEIVED';
        });
    }

    /** Só no falso: o status da assinatura, qualquer que seja a conta que emite. */
    public function subscriptionStatus(string $subscriptionId): string
    {
        return $this->with(fn (array &$s): string => (string) $s['subscriptions'][$subscriptionId]['status']);
    }

    /** Só no falso: a escola cancela a assinatura pelo painel do Asaas (o webhook avisa a plataforma). */
    public function cancelFromPanel(string $subscriptionId): void
    {
        $apiKey = $this->with(fn (array &$s): string => (string) $s['subscriptions'][$subscriptionId]['apiKey']);
        $this->cancelSubscription($apiKey, $subscriptionId);
    }

    /** Só no falso: a cobrança vence sem pagamento. */
    public function overdue(string $paymentId): void
    {
        $this->with(function (array &$s) use ($paymentId): void {
            $s['payments'][$paymentId]['status'] = 'OVERDUE';
            $this->emit($s, 'PAYMENT_OVERDUE', $paymentId);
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
            unset($p);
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

    /** Os eventos que o Asaas mandaria ao webhook desde a última leitura. @return list<array<string, mixed>> */
    public function drainWebhooks(): array
    {
        return $this->with(function (array &$s): array {
            $out = $s['outbox'];
            $s['outbox'] = [];
            return $out;
        });
    }

    private function nextOf(array &$s, string $subscriptionId): ?string
    {
        $sub = &$s['subscriptions'][$subscriptionId];
        if ($sub['status'] !== 'ACTIVE' || ($sub['max'] !== null && $sub['count'] >= $sub['max'])) {
            if ($sub['status'] === 'ACTIVE') {
                $sub['status'] = 'EXPIRED';
            }
            return null;
        }
        $due = $sub['nextDue'];
        $sub['count']++;
        $sub['nextDue'] = SubsRules::addMonths($due, $sub['months']);
        $data = $sub;
        unset($sub);
        return $this->newPayment($s, $data['apiKey'], $subscriptionId, $data['cents'], $due, $data['reference'], $data['splitWallet'], $data['splitPercent']);
    }

    private function newPayment(array &$s, string $apiKey, ?string $subscriptionId, int $cents, string $due, string $reference, string $splitWallet, string $splitPercent): string
    {
        $id = 'pay_' . (++$s['seq']);
        $s['payments'][$id] = ['apiKey' => $apiKey, 'subscription' => $subscriptionId, 'status' => 'PENDING', 'dueDate' => $due, 'valueCents' => $cents, 'netCents' => null, 'reference' => $reference, 'splitWallet' => $splitWallet, 'splitBp' => (int) round((float) $splitPercent * 100), 'splitCents' => null];
        $this->emit($s, 'PAYMENT_CREATED', $id);
        return $id;
    }

    private function checkCharge(array $s, string $apiKey, string $customerId, string $splitWallet): void
    {
        $account = $this->account($s, $apiKey);
        if (!isset($s['customers'][$customerId])) {
            throw new GatewayError('invalid_customer', 400);
        }
        if ($splitWallet === $account['walletId']) {
            throw new GatewayError('invalid_split', 400, 'a carteira de quem emite não entra no split');
        }
    }

    /** @return array{id: string, status: string, dueDate: string, invoiceUrl: string, valueCents: int} */
    private function row(array $s, string $id): array
    {
        $p = $s['payments'][$id];
        return ['id' => $id, 'status' => $p['status'], 'dueDate' => $p['dueDate'], 'invoiceUrl' => "https://sandbox.fake.invalid/i/{$id}", 'valueCents' => $p['valueCents']];
    }

    private function parent(string $key): void
    {
        if ($key !== self::PMLIFE_KEY) {
            throw new GatewayError('invalid_access_token', 401);
        }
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
    private function sub(array $s, string $apiKey, string $id): array
    {
        if (!isset($s['subscriptions'][$id]) || $s['subscriptions'][$id]['apiKey'] !== $apiKey) {
            throw new GatewayError('not_found', 404);
        }
        return $s['subscriptions'][$id];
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
            'payment' => ['object' => 'payment', 'id' => $paymentId, 'subscription' => $p['subscription'], 'status' => $p['status'], 'dueDate' => $p['dueDate'], 'value' => (float) SubsRules::apiValue($p['valueCents']), 'externalReference' => $p['reference'], 'invoiceUrl' => "https://sandbox.fake.invalid/i/{$paymentId}"],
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
