<?php
declare(strict_types=1);

namespace Spike\Subs;

/**
 * O Asaas no sandbox (api-sandbox.asaas.com), com a assinatura (US101; o resto vem da venda avulsa da US89). A chave vai no cabeçalho `access_token`, a cada pedido, e nunca entra
 * numa mensagem de erro nem num log. Usa o curl quando a extensão existe (a hospedagem e o CI) e o cliente HTTP do
 * próprio PHP quando não existe.
 */
final class AsaasGateway implements PaymentGateway
{
    public const SANDBOX = 'https://api-sandbox.asaas.com';
    private const TIMEOUT = 25;

    public function __construct(private readonly string $base = self::SANDBOX)
    {
    }

    public function walletId(string $apiKey): string
    {
        $r = $this->call($apiKey, 'GET', '/v3/wallets');
        $id = $r['data'][0]['id'] ?? null;
        if (!is_string($id) || $id === '') {
            throw new GatewayError('WALLET_NOT_FOUND', 200);
        }
        return $id;
    }

    public function createAccount(string $parentKey, array $data): array
    {
        $r = $this->call($parentKey, 'POST', '/v3/accounts', $data);
        $id = $r['id'] ?? null;
        $wallet = $r['walletId'] ?? null;
        $key = $r['accessToken']['apiKey'] ?? $r['apiKey'] ?? null;
        if (!is_string($id) || !is_string($wallet) || !is_string($key) || $key === '') {
            throw new GatewayError('ACCOUNT_INCOMPLETE', 200);
        }
        return ['id' => $id, 'walletId' => $wallet, 'apiKey' => $key];
    }

    public function existingAccount(string $parentKey): ?array
    {
        $r = $this->call($parentKey, 'GET', '/v3/accounts?limit=10');
        foreach (is_array($r['data'] ?? null) ? $r['data'] : [] as $a) {
            if (is_string($a['id'] ?? null) && is_string($a['walletId'] ?? null) && $a['walletId'] !== '') {
                return ['id' => $a['id'], 'walletId' => $a['walletId']];
            }
        }
        return null;
    }

    public function ensureWebhook(string $apiKey, array $webhook): void
    {
        $list = $this->call($apiKey, 'GET', '/v3/webhooks?limit=100');
        foreach (is_array($list['data'] ?? null) ? $list['data'] : [] as $w) {
            if (($w['url'] ?? null) === $webhook['url']) {
                return;
            }
        }
        $this->call($apiKey, 'POST', '/v3/webhooks', $webhook);
    }

    /** Só para o verify: apaga o webhook da URL (o de teste, desligado). @return bool se havia um */
    public function removeWebhook(string $apiKey, string $url): bool
    {
        $list = $this->call($apiKey, 'GET', '/v3/webhooks?limit=100');
        foreach (is_array($list['data'] ?? null) ? $list['data'] : [] as $w) {
            if (($w['url'] ?? null) === $url && is_string($w['id'] ?? null)) {
                $this->call($apiKey, 'DELETE', '/v3/webhooks/' . rawurlencode($w['id']));
                return true;
            }
        }
        return false;
    }

    public function createCustomer(string $apiKey, string $name, string $cpf): string
    {
        $r = $this->call($apiKey, 'POST', '/v3/customers', ['name' => $name, 'cpfCnpj' => $cpf, 'notificationDisabled' => true]);
        return (string) ($r['id'] ?? throw new GatewayError('CUSTOMER_INCOMPLETE', 200));
    }

    public function createPayment(string $apiKey, string $customerId, int $cents, string $dueDate, string $description, string $reference, string $splitWallet, string $splitPercent): array
    {
        $r = $this->call($apiKey, 'POST', '/v3/payments', [
            'customer' => $customerId,
            'billingType' => 'UNDEFINED',
            'value' => (float) SubsRules::apiValue($cents),
            'dueDate' => $dueDate,
            'description' => $description,
            'externalReference' => $reference,
        ] + ($splitWallet === '' ? [] : ['split' => [['walletId' => $splitWallet, 'percentualValue' => (float) $splitPercent]]]));
        return [
            'id' => (string) ($r['id'] ?? throw new GatewayError('PAYMENT_INCOMPLETE', 200)),
            'status' => (string) ($r['status'] ?? ''),
            'dueDate' => (string) ($r['dueDate'] ?? $dueDate),
            'invoiceUrl' => (string) ($r['invoiceUrl'] ?? ''),
            'valueCents' => (int) SubsRules::centsFromApi($r['value'] ?? null),
        ];
    }

    public function createSubscription(string $apiKey, string $customerId, int $cents, string $cycle, string $nextDueDate, ?int $maxPayments, string $description, string $reference, string $splitWallet, string $splitPercent): array
    {
        $r = $this->call($apiKey, 'POST', '/v3/subscriptions', [
            'customer' => $customerId,
            'billingType' => 'UNDEFINED',
            'value' => (float) SubsRules::apiValue($cents),
            'nextDueDate' => $nextDueDate,
            'cycle' => $cycle,
            'description' => $description,
            'externalReference' => $reference,
        ] + ($maxPayments === null ? [] : ['maxPayments' => $maxPayments])
          + ($splitWallet === '' ? [] : ['split' => [['walletId' => $splitWallet, 'percentualValue' => (float) $splitPercent]]]));
        return [
            'id' => (string) ($r['id'] ?? throw new GatewayError('SUBSCRIPTION_INCOMPLETE', 200)),
            'status' => (string) ($r['status'] ?? ''),
        ];
    }

    public function subscriptionPayments(string $apiKey, string $subscriptionId): array
    {
        $r = $this->call($apiKey, 'GET', '/v3/subscriptions/' . rawurlencode($subscriptionId) . '/payments?limit=100');
        $out = [];
        foreach (is_array($r['data'] ?? null) ? $r['data'] : [] as $p) {
            if (is_string($p['id'] ?? null) && $p['id'] !== '') {
                $out[] = self::paymentRow($p);
            }
        }
        usort($out, static fn (array $a, array $b): int => strcmp($a['dueDate'] . $a['id'], $b['dueDate'] . $b['id']));
        return $out;
    }

    public function subscription(string $apiKey, string $subscriptionId): array
    {
        $r = $this->call($apiKey, 'GET', '/v3/subscriptions/' . rawurlencode($subscriptionId));
        return ['status' => (string) ($r['status'] ?? ''), 'deleted' => ($r['deleted'] ?? false) === true];
    }

    /**
     * US103: troca o split da assinatura que já existe (a faixa ou o plano da instituição mudou). Vale para as próximas
     * cobranças geradas. Sem carteira, a lista vazia desliga o split (pela documentação do Asaas).
     */
    public function updateSubscriptionSplit(string $apiKey, string $subscriptionId, string $splitWallet, string $splitPercent): void
    {
        $this->call($apiKey, 'PUT', '/v3/subscriptions/' . rawurlencode($subscriptionId), [
            'split' => $splitWallet === '' ? [] : [['walletId' => $splitWallet, 'percentualValue' => (float) $splitPercent]],
        ]);
    }

    /** US103: o split ligado na assinatura, em pontos-base por carteira. @return list<array{walletId: string, bp: int}> */
    public function subscriptionSplit(string $apiKey, string $subscriptionId): array
    {
        $r = $this->call($apiKey, 'GET', '/v3/subscriptions/' . rawurlencode($subscriptionId));
        $out = [];
        foreach (is_array($r['split'] ?? null) ? $r['split'] : [] as $s) {
            if (is_array($s) && ($s['status'] ?? 'ACTIVE') === 'ACTIVE') {
                $out[] = ['walletId' => (string) ($s['walletId'] ?? ''), 'bp' => (int) round((float) ($s['percentualValue'] ?? 0) * 100)];
            }
        }
        return $out;
    }

    public function cancelSubscription(string $apiKey, string $subscriptionId): void
    {
        $this->call($apiKey, 'DELETE', '/v3/subscriptions/' . rawurlencode($subscriptionId));
    }

    /** @param array<string, mixed> $p @return array{id: string, status: string, dueDate: string, invoiceUrl: string, valueCents: int} */
    private static function paymentRow(array $p): array
    {
        return [
            'id' => (string) $p['id'],
            'status' => (string) ($p['status'] ?? ''),
            'dueDate' => (string) ($p['dueDate'] ?? ''),
            'invoiceUrl' => (string) ($p['invoiceUrl'] ?? ''),
            'valueCents' => (int) SubsRules::centsFromApi($p['value'] ?? null),
        ];
    }

    /**
     * A chave Pix da conta que emite: sem ela, o Asaas não recebe por Pix. Cria uma chave aleatória (EVP) só se a conta
     * não tiver nenhuma ativa. Se a API não libera as chaves Pix (403: a chave de API sem a permissão, ou o Pix pela
     * API ainda não habilitado pelo Asaas), segue sem: o pagamento simulado cai na confirmação comum.
     * @return bool se a conta tem uma chave Pix ativa
     */
    public function ensurePixKey(string $apiKey): bool
    {
        try {
            $active = fn (): bool => ($this->call($apiKey, 'GET', '/v3/pix/addressKeys?status=ACTIVE')['totalCount'] ?? 0) > 0;
            if ($active()) {
                return true;
            }
            $this->call($apiKey, 'POST', '/v3/pix/addressKeys', ['type' => 'EVP']);
            for ($i = 0; $i < 5; $i++) {
                if ($active()) {
                    return true;
                }
                sleep(2);
            }
            return false;
        } catch (GatewayError $e) {
            if ($e->httpStatus === 401 || $e->httpStatus === 403) {
                return false;
            }
            throw $e;
        }
    }

    /**
     * Simula o pagamento. Primeiro como Pix (a cobrança em aberto passa a Pix e é confirmada), porque só cartão e Pix
     * aceitam o estorno pela API. Se o sandbox recusar o Pix (sem chave Pix, ou o 500 "erro desconhecido" dele), a
     * cobrança volta a "em aberto" e é confirmada assim: paga, mas sem estorno pela API.
     */
    public function confirmSandbox(string $apiKey, string $paymentId): string
    {
        $path = '/v3/payments/' . rawurlencode($paymentId);
        $confirm = fn (): array => $this->call($apiKey, 'POST', '/v3/sandbox/payment/' . rawurlencode($paymentId) . '/confirm', []);
        try {
            $this->call($apiKey, 'POST', $path, ['billingType' => 'PIX']);
            return (string) ($confirm()['status'] ?? '');
        } catch (GatewayError $e) {
            if ($e->httpStatus === 0) {
                throw $e;
            }
            try {
                $this->call($apiKey, 'POST', $path, ['billingType' => 'UNDEFINED']);
            } catch (GatewayError) {
                // a cobrança pode já estar em aberto: segue para a confirmação comum
            }
            return (string) ($confirm()['status'] ?? '');
        }
    }

    /** A forma de pagamento da cobrança (PIX, BOLETO, CREDIT_CARD ou UNDEFINED). */
    public function billingType(string $apiKey, string $paymentId): string
    {
        return (string) ($this->call($apiKey, 'GET', '/v3/payments/' . rawurlencode($paymentId))['billingType'] ?? '');
    }

    public function payment(string $apiKey, string $paymentId): array
    {
        $r = $this->call($apiKey, 'GET', '/v3/payments/' . rawurlencode($paymentId));
        $split = [];
        foreach (is_array($r['split'] ?? null) ? $r['split'] : [] as $s) {
            $split[] = [
                'walletId' => (string) ($s['walletId'] ?? ''),
                'cents' => SubsRules::centsFromApi($s['totalValue'] ?? $s['fixedValue'] ?? null),
            ];
        }
        return [
            'id' => (string) ($r['id'] ?? $paymentId),
            'status' => (string) ($r['status'] ?? ''),
            'dueDate' => (string) ($r['dueDate'] ?? ''),
            'invoiceUrl' => (string) ($r['invoiceUrl'] ?? ''),
            'valueCents' => (int) SubsRules::centsFromApi($r['value'] ?? null),
            'netCents' => SubsRules::centsFromApi($r['netValue'] ?? null),
            'split' => $split,
        ];
    }

    public function refund(string $apiKey, string $paymentId): string
    {
        return (string) ($this->call($apiKey, 'POST', '/v3/payments/' . rawurlencode($paymentId) . '/refund', [])['status'] ?? '');
    }

    /**
     * Só para o diagnóstico do verify: a situação da conta (os dados comerciais, a conta bancária, os documentos e o
     * geral), que decide se ela já pode emitir cobranças. @return array<string, string>
     */
    public function accountStatus(string $apiKey): array
    {
        $r = $this->call($apiKey, 'GET', '/v3/myAccount/status');
        $out = [];
        foreach (['commercialInfo', 'bankAccountInfo', 'documentation', 'general'] as $k) {
            $out[$k] = is_string($r[$k] ?? null) ? $r[$k] : '?';
        }
        return $out;
    }

    /**
     * @param array<string, mixed>|null $body
     * @return array<string, mixed>
     */
    private function call(string $apiKey, string $method, string $path, ?array $body = null): array
    {
        $headers = ['Accept: application/json', 'User-Agent: PMLife-Labs/1.0', 'access_token: ' . $apiKey];
        $payload = null;
        if ($body !== null) {
            $headers[] = 'Content-Type: application/json';
            $payload = json_encode($body === [] ? new \stdClass() : $body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
        }
        [$status, $raw] = function_exists('curl_init') ? $this->viaCurl($method, $path, $headers, $payload) : $this->viaStream($method, $path, $headers, $payload);
        $json = json_decode($raw, true);
        if ($status < 200 || $status >= 300) {
            $err = is_array($json) ? ($json['errors'][0] ?? []) : [];
            throw new GatewayError((string) ($err['code'] ?? 'HTTP_ERROR'), $status, mb_substr((string) ($err['description'] ?? ''), 0, 200));
        }
        if (!is_array($json)) {
            throw new GatewayError('INVALID_RESPONSE', $status);
        }
        return $json;
    }

    /** @param list<string> $headers @return array{0: int, 1: string} */
    private function viaCurl(string $method, string $path, array $headers, ?string $payload): array
    {
        $ch = curl_init($this->base . $path);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => self::TIMEOUT,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
        ]);
        if ($payload !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
        }
        $raw = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $errno = curl_errno($ch);
        curl_close($ch);
        if ($raw === false || $errno !== 0) {
            throw new GatewayError('NETWORK_ERROR', 0);
        }
        return [$status, (string) $raw];
    }

    /** @param list<string> $headers @return array{0: int, 1: string} */
    private function viaStream(string $method, string $path, array $headers, ?string $payload): array
    {
        $ctx = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $headers), 'content' => $payload ?? '', 'ignore_errors' => true, 'timeout' => self::TIMEOUT]]);
        $raw = @file_get_contents($this->base . $path, false, $ctx);
        $lines = function_exists('http_get_last_response_headers') ? (http_get_last_response_headers() ?? []) : ($http_response_header ?? []);
        if ($raw === false || $lines === []) {
            throw new GatewayError('NETWORK_ERROR', 0);
        }
        $status = preg_match('#^HTTP/\S+ (\d{3})#', (string) $lines[0], $m) === 1 ? (int) $m[1] : 0;
        return [$status, (string) $raw];
    }
}
