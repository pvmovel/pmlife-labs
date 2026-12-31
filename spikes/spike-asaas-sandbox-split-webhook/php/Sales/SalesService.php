<?php
declare(strict_types=1);

namespace Spike\Sales;

use RuntimeException;

/**
 * Os casos de uso da venda avulsa (US89):
 * - a conta da instituição no gateway (a subconta da conta do PMLife, criada uma vez, com a chave cifrada);
 * - a compra: o comprador (o responsável, se o aluno for menor), o limite, a cobrança com o split e a fatura;
 * - o webhook: o token conferido, o id do evento gravado antes do efeito (o repetido não faz nada) e a máquina de
 *   estados (o evento fora de ordem não volta a compra atrás);
 * - a reconciliação: o status lido do gateway vira o evento equivalente, para quando o webhook atrasa ou não chega.
 */
final class SalesService
{
    public const TOKEN_CONTEXT = 'pmlife-labs-asaas-webhook:v1';

    public function __construct(
        private readonly SalesStore $store,
        private readonly PaymentGateway $gateway,
        private readonly KeyCipher $cipher,
        private readonly string $pmlifeKey,
        private readonly int $revshareBp,
        private readonly bool $sandboxRoles = false,
    ) {
        if (SalesRules::revshareProblem($revshareBp) !== null) {
            throw new RuntimeException('REVSHARE_INVALID');
        }
    }

    /**
     * O token que o Asaas manda no cabeçalho asaas-access-token: sai da chave do PMLife, sem segredo novo. Desde
     * março de 2026, o Asaas recusa o token com sequência numérica (123, 987) ou 4 caracteres iguais seguidos; o HMAC
     * em hexadecimal tem isso com frequência. Então o token é o HMAC em letras e números (base64 sem os sinais), e um
     * contador troca o HMAC até sair um que passe nas regras. É determinístico: o webhook.php refaz o mesmo token.
     */
    public static function webhookToken(string $pmlifeKey): string
    {
        for ($i = 0; ; $i++) {
            $raw = hash_hmac('sha256', self::TOKEN_CONTEXT . ':' . $i, $pmlifeKey, true) . hash_hmac('sha256', self::TOKEN_CONTEXT . ':' . $i . ':b', $pmlifeKey, true);
            $token = substr((string) preg_replace('/[^A-Za-z0-9]/', '', base64_encode($raw)), 0, 64);
            if (strlen($token) === 64 && self::tokenIsStrong($token)) {
                return $token;
            }
        }
    }

    /** O cadastro do webhook no Asaas (o verify cadastra um igual, desligado, para provar que o Asaas aceita). @return array<string, mixed> */
    public function webhookConfig(string $url, string $email, bool $enabled = true): array
    {
        return [
            'name' => 'PMLife Labs (US89)',
            'url' => $url,
            'email' => $email,
            'sendType' => 'SEQUENTIALLY',
            'interrupted' => false,
            'enabled' => $enabled,
            'apiVersion' => 3,
            'authToken' => self::webhookToken($this->pmlifeKey),
            'events' => array_keys(SalesRules::EVENT_STATE),
        ];
    }

    /** As regras do Asaas para o token: sem 3 dígitos em sequência (subindo ou descendo) e sem 4 caracteres iguais seguidos. */
    public static function tokenIsStrong(string $token): bool
    {
        $n = strlen($token);
        for ($k = 0; $k + 2 < $n; $k++) {
            [$a, $b, $c] = [$token[$k], $token[$k + 1], $token[$k + 2]];
            if (ctype_digit($a . $b . $c) && (((int) $b - (int) $a) === ((int) $c - (int) $b)) && abs((int) $b - (int) $a) === 1) {
                return false;
            }
            if ($k + 3 < $n && strtolower(str_repeat($a, 4)) === strtolower(substr($token, $k, 4))) {
                return false;
            }
        }
        return $n >= 32 && $n <= 255;
    }

    /**
     * A conta da instituição no gateway, criada na primeira vez. Travada: dois pedidos ao mesmo tempo não criam duas
     * subcontas. Os papéis:
     * - no produto (ADR-043): a conta da plataforma é a principal, e a instituição é uma subconta dela que emite as
     *   cobranças com a chave dela (guardada cifrada), com o webhook apontado para a plataforma;
     * - no sandbox ($sandboxRoles): a subconta só faz split depois de enviar os documentos, que o sandbox não aprova
     *   sozinho. Então a conta principal faz o papel da instituição (emite, e o webhook fica nela), e a subconta criada
     *   pela API faz o da plataforma (recebe o split). O fluxo é o mesmo: quem emite é a escola, e o split vai à
     *   plataforma.
     * @param array<string, mixed> $account os dados da subconta
     * @return array{created: bool, walletId: string, pmlifeWalletId: string}
     */
    public function ensureInstitution(int $tenantId, array $account, ?string $webhookUrl): array
    {
        return $this->store->atomic(function () use ($tenantId, $account, $webhookUrl): array {
            $known = $this->store->institution($tenantId);
            if ($known !== null) {
                return ['created' => false, 'walletId' => $known['wallet_id'], 'pmlifeWalletId' => $known['pmlife_wallet_id']];
            }
            $webhook = $webhookUrl === null ? null : $this->webhookConfig($webhookUrl, (string) $account['email']);
            if ($this->sandboxRoles) {
                $key = $this->pmlifeKey;
                $platform = self::step('a lista de subcontas', fn () => $this->gateway->existingAccount($key))
                    ?? self::step('a criação da subconta', fn () => $this->gateway->createAccount($key, $account));
                if ($webhook !== null) {
                    self::step('o webhook', fn () => $this->gateway->ensureWebhook($key, $webhook));
                }
                self::step('a chave Pix', fn () => $this->gateway->ensurePixKey($key));
                $row = [
                    'account_id' => $platform['id'],
                    'wallet_id' => self::step('a carteira da conta principal', fn () => $this->gateway->walletId($key)),
                    'api_key_cipher' => $this->cipher->encrypt($this->pmlifeKey),
                    'pmlife_wallet_id' => $platform['walletId'],
                ];
            } else {
                if ($webhook !== null) {
                    $account['webhooks'] = [$webhook];
                }
                $created = $this->gateway->createAccount($this->pmlifeKey, $account);
                $row = [
                    'account_id' => $created['id'],
                    'wallet_id' => $created['walletId'],
                    'api_key_cipher' => $this->cipher->encrypt($created['apiKey']),
                    'pmlife_wallet_id' => $this->gateway->walletId($this->pmlifeKey),
                ];
            }
            $this->store->saveInstitution($tenantId, $row);
            return ['created' => true, 'walletId' => $row['wallet_id'], 'pmlifeWalletId' => $row['pmlife_wallet_id']];
        });
    }

    /** Põe o nome da chamada no erro do gateway, para o verify dizer qual chamada o Asaas recusou. */
    private static function step(string $label, callable $fn): mixed
    {
        try {
            return $fn();
        } catch (GatewayError $e) {
            throw new GatewayError($e->errorCode, $e->httpStatus, $label . ($e->description !== '' ? ', ' . $e->description : ''));
        }
    }

    /**
     * A compra avulsa. A compra nasce "pending" antes da cobrança: o id dela vai na cobrança (externalReference), então
     * o webhook acha a compra mesmo se chegar antes da resposta.
     * @param array<string, mixed> $buyerInput
     * @return array{problem: ?string, purchase: ?array<string, mixed>}
     */
    public function buy(int $tenantId, string $offerId, array $buyerInput, string $sessionKey, string $now): array
    {
        $fail = static fn (string $p): array => ['problem' => $p, 'purchase' => null];
        $offer = $this->store->offer($tenantId, $offerId);
        if ($offer === null) {
            return $fail('OFFER_NOT_FOUND');
        }
        if (($p = SalesRules::offerProblem($offer)) !== null) {
            return $fail($p);
        }
        $b = SalesRules::buyer($buyerInput);
        if ($b['problem'] !== null) {
            return $fail($b['problem']);
        }
        $institution = $this->store->institution($tenantId);
        if ($institution === null) {
            return $fail('INSTITUTION_NOT_READY');
        }
        $id = bin2hex(random_bytes(16));
        $limit = $this->store->atomic(function () use ($sessionKey, $now, $id, $tenantId, $offerId, $b, $offer): ?string {
            $problem = SalesRules::limitProblem(count($this->store->purchasesOf($sessionKey)), $this->store->countSince(substr($now, 0, 10) . ' 00:00:00'));
            if ($problem !== null) {
                return $problem;
            }
            $this->store->createPurchase([
                'id' => $id, 'tenant_id' => $tenantId, 'offer_id' => $offerId, 'session_key' => $sessionKey, 'payer' => $b['buyer']['payer'],
                'buyer_name' => $b['buyer']['name'], 'buyer_cpf_mask' => SalesRules::maskCpf($b['buyer']['cpf']), 'amount_cents' => $offer['currentCents'],
                'revshare_bp' => $this->revshareBp, 'state' => 'pending', 'payment_id' => null, 'invoice_url' => null, 'access_until' => null,
                'revoke_certificate' => false, 'net_cents' => null, 'pmlife_cents' => null, 'created_at' => $now, 'updated_at' => $now,
            ]);
            return null;
        });
        if ($limit !== null) {
            return $fail($limit);
        }
        $key = $this->cipher->decrypt($institution['api_key_cipher']);
        try {
            $customer = $this->gateway->createCustomer($key, $b['buyer']['name'], $b['buyer']['cpf']);
            $due = gmdate('Y-m-d', strtotime($now . ' UTC +3 days'));
            $payment = $this->gateway->createPayment($key, $customer, $offer['currentCents'], $due, $offer['title'], $id, $institution['pmlife_wallet_id'], SalesRules::splitPercent($this->revshareBp));
        } catch (GatewayError $e) {
            $this->store->updatePurchase($id, ['state' => 'cancelled', 'updated_at' => $now]);
            throw $e;
        }
        $this->store->updatePurchase($id, ['payment_id' => $payment['id'], 'invoice_url' => $payment['invoiceUrl'], 'updated_at' => $now]);
        return ['problem' => null, 'purchase' => $this->store->purchase($id)];
    }

    /** Só no sandbox: o pagamento confirmado como se o comprador tivesse pago. O acesso chega pelo webhook. */
    public function confirmSandbox(string $purchaseId, string $sessionKey): ?string
    {
        $p = $this->mine($purchaseId, $sessionKey);
        if ($p === null || $p['payment_id'] === null) {
            return 'PURCHASE_NOT_FOUND';
        }
        $this->gateway->confirmSandbox($this->keyOf((int) $p['tenant_id']), (string) $p['payment_id']);
        return null;
    }

    /** O estorno total pedido pela instituição. O acesso sai pelo webhook (ou pela reconciliação). */
    public function refund(string $purchaseId, string $sessionKey): ?string
    {
        $p = $this->mine($purchaseId, $sessionKey);
        if ($p === null || $p['payment_id'] === null) {
            return 'PURCHASE_NOT_FOUND';
        }
        if ($p['state'] !== 'paid') {
            return 'NOT_PAID';
        }
        $this->gateway->refund($this->keyOf((int) $p['tenant_id']), (string) $p['payment_id']);
        // O pedido aceito já tira o acesso: o estorno por Pix leva um tempo, e a cobrança continua "recebida" no
        // gateway até ele terminar. O webhook (ou a reconciliação) leva a compra a "refunded" depois.
        $this->apply("refund:{$p['payment_id']}", (string) $p['payment_id'], 'PAYMENT_REFUND_IN_PROGRESS', gmdate('Y-m-d H:i:s'));
        return null;
    }

    /**
     * A reconciliação: lê a cobrança no gateway, aplica o status como o evento equivalente (com um id próprio, que não
     * se confunde com o do webhook) e guarda o valor líquido e a parte do PMLife que o gateway calculou.
     * @return array{problem: ?string, result: ?string}
     */
    public function reconcile(string $purchaseId, string $now): array
    {
        $p = $this->store->purchase($purchaseId);
        if ($p === null || $p['payment_id'] === null) {
            return ['problem' => 'PURCHASE_NOT_FOUND', 'result' => null];
        }
        $remote = $this->gateway->payment($this->keyOf((int) $p['tenant_id']), (string) $p['payment_id']);
        $pmlifeWallet = (string) ($this->store->institution((int) $p['tenant_id'])['pmlife_wallet_id'] ?? '');
        $pmlifeCents = null;
        foreach ($remote['split'] as $s) {
            $pmlifeCents = $s['walletId'] === $pmlifeWallet ? $s['cents'] : $pmlifeCents;
        }
        $this->store->updatePurchase($purchaseId, ['net_cents' => $remote['netCents'], 'pmlife_cents' => $pmlifeCents, 'updated_at' => $now]);
        $event = SalesRules::STATUS_EVENT[$remote['status']] ?? null;
        if ($event === null) {
            return ['problem' => null, 'result' => 'ignored'];
        }
        return ['problem' => null, 'result' => $this->apply("sync:{$p['payment_id']}:{$remote['status']}", (string) $p['payment_id'], $event, $now)];
    }

    /**
     * O webhook do Asaas. Sem o token certo: 401 (e nada é lido). O evento repetido e o de uma cobrança que não é desta
     * demo respondem 200, para o Asaas não pausar a fila de envio.
     * @param array<string, mixed>|null $body
     * @return array{status: int, result: string}
     */
    public function webhook(?string $token, ?array $body, string $now): array
    {
        if ($token === null || !hash_equals(self::webhookToken($this->pmlifeKey), $token)) {
            return ['status' => 401, 'result' => 'TOKEN_INVALID'];
        }
        $eventId = $body['id'] ?? null;
        $event = $body['event'] ?? null;
        $paymentId = $body['payment']['id'] ?? null;
        if (!is_string($eventId) || $eventId === '' || strlen($eventId) > 80 || !is_string($event) || strlen($event) > 48 || !is_string($paymentId) || $paymentId === '' || strlen($paymentId) > 64) {
            return ['status' => 400, 'result' => 'INVALID_REQUEST'];
        }
        return ['status' => 200, 'result' => $this->apply($eventId, $paymentId, $event, $now)];
    }

    /** O evento, uma vez só: grava o id e aplica o efeito na mesma transação. @return string o que aconteceu */
    private function apply(string $eventId, string $paymentId, string $event, string $now): string
    {
        return $this->store->atomic(function () use ($eventId, $paymentId, $event, $now): string {
            $p = $this->store->purchaseByPayment($paymentId);
            if ($p === null) {
                return 'unknown_payment';
            }
            if (!$this->store->recordEvent($eventId, (int) $p['tenant_id'], $paymentId, $event, $now)) {
                return 'duplicate';
            }
            $t = SalesRules::transition((string) $p['state'], $event);
            if (!$t['changed']) {
                return 'unchanged';
            }
            $fields = ['state' => $t['state'], 'updated_at' => $now];
            if ($t['state'] === 'paid') {
                $offer = $this->store->offer((int) $p['tenant_id'], (string) $p['offer_id']);
                $fields['access_until'] = SalesRules::accessUntil($now, $offer['accessDays'] ?? null);
            }
            if ($t['revoke']) {
                $fields['revoke_certificate'] = true;
            }
            $this->store->updatePurchase((string) $p['id'], $fields);
            return $t['state'];
        });
    }

    /** A cobrança da compra lida direto do gateway. @return array{id: string, status: string, valueCents: int, netCents: ?int, split: list<array{walletId: string, cents: ?int, status: ?string}>} */
    public function remotePayment(string $purchaseId): array
    {
        $p = $this->store->purchase($purchaseId) ?? throw new RuntimeException('PURCHASE_NOT_FOUND');
        return $this->gateway->payment($this->keyOf((int) $p['tenant_id']), (string) $p['payment_id']);
    }

    /** @return array<string, mixed>|null a compra, se for desta sessão */
    private function mine(string $purchaseId, string $sessionKey): ?array
    {
        $p = $this->store->purchase($purchaseId);
        return $p !== null && hash_equals((string) $p['session_key'], $sessionKey) ? $p : null;
    }

    private function keyOf(int $tenantId): string
    {
        $i = $this->store->institution($tenantId) ?? throw new RuntimeException('INSTITUTION_NOT_READY');
        return $this->cipher->decrypt($i['api_key_cipher']);
    }
}
