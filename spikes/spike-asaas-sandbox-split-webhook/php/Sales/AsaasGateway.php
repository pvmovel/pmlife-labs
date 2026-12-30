<?php
declare(strict_types=1);

namespace Spike\Sales;

/**
 * O Asaas no sandbox (api-sandbox.asaas.com). A chave vai no cabeçalho `access_token`, a cada pedido, e nunca entra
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
            'value' => (float) SalesRules::apiValue($cents),
            'dueDate' => $dueDate,
            'description' => $description,
            'externalReference' => $reference,
        ] + ($splitWallet === '' ? [] : ['split' => [['walletId' => $splitWallet, 'percentualValue' => (float) $splitPercent]]]));
        return [
            'id' => (string) ($r['id'] ?? throw new GatewayError('PAYMENT_INCOMPLETE', 200)),
            'status' => (string) ($r['status'] ?? ''),
            'invoiceUrl' => (string) ($r['invoiceUrl'] ?? ''),
            'valueCents' => (int) SalesRules::centsFromApi($r['value'] ?? null),
        ];
    }

    /**
     * A chave Pix da conta que recebe: sem ela, o Asaas não recebe por Pix. Cria uma chave aleatória (EVP) só se a
     * conta não tiver nenhuma ativa, e espera até 10 s pela ativação.
     */
    public function ensurePixKey(string $apiKey): void
    {
        $active = fn (): bool => ($this->call($apiKey, 'GET', '/v3/pix/addressKeys?status=ACTIVE')['totalCount'] ?? 0) > 0;
        if ($active()) {
            return;
        }
        $this->call($apiKey, 'POST', '/v3/pix/addressKeys', ['type' => 'EVP']);
        for ($i = 0; $i < 5 && !$active(); $i++) {
            sleep(2);
        }
    }

    /**
     * Simula um pagamento por Pix: a cobrança em aberto (UNDEFINED) passa a Pix e então é confirmada. Sem a forma
     * definida, o Asaas não aceita o estorno depois (só cartão ou Pix são estornáveis). Cada chamada diz onde falhou.
     */
    public function confirmSandbox(string $apiKey, string $paymentId): string
    {
        $steps = [
            'ao trocar a forma para Pix' => fn () => $this->call($apiKey, 'POST', '/v3/payments/' . rawurlencode($paymentId), ['billingType' => 'PIX']),
            'ao confirmar no sandbox' => fn () => $this->call($apiKey, 'POST', '/v3/sandbox/payment/' . rawurlencode($paymentId) . '/confirm', []),
        ];
        $last = [];
        foreach ($steps as $where => $fn) {
            try {
                try {
                    $last = $fn();
                } catch (GatewayError $e) {
                    if ($e->httpStatus < 500) {
                        throw $e;
                    }
                    sleep(3); // o 500 "erro desconhecido" do sandbox: uma nova tentativa
                    $last = $fn();
                }
            } catch (GatewayError $e) {
                throw new GatewayError($e->errorCode, $e->httpStatus, "{$where}: " . substr($e->getMessage(), strlen("{$e->errorCode} (HTTP {$e->httpStatus}): ")));
            }
        }
        return (string) ($last['status'] ?? '');
    }

    public function payment(string $apiKey, string $paymentId): array
    {
        $r = $this->call($apiKey, 'GET', '/v3/payments/' . rawurlencode($paymentId));
        $split = [];
        foreach (is_array($r['split'] ?? null) ? $r['split'] : [] as $s) {
            $split[] = [
                'walletId' => (string) ($s['walletId'] ?? ''),
                'cents' => SalesRules::centsFromApi($s['totalValue'] ?? $s['fixedValue'] ?? null),
                'status' => isset($s['status']) ? (string) $s['status'] : null,
            ];
        }
        return [
            'id' => (string) ($r['id'] ?? $paymentId),
            'status' => (string) ($r['status'] ?? ''),
            'valueCents' => (int) SalesRules::centsFromApi($r['value'] ?? null),
            'netCents' => SalesRules::centsFromApi($r['netValue'] ?? null),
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
