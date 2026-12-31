<?php
declare(strict_types=1);

namespace Spike\Subs;

use RuntimeException;

/**
 * Os casos de uso dos pacotes, das formações e das assinaturas (US101):
 * - a conta da instituição no gateway (como na US89: a subconta, criada uma vez, com a chave cifrada);
 * - a assinatura: o plano da oferta vira a assinatura do gateway (o ciclo, e o fim nos planos de 2 e 3 anos), com o
 *   split em toda cobrança; o vitalício vira a cobrança única;
 * - o webhook: o token conferido, o id do evento gravado antes do efeito, cada cobrança pela máquina de estados da
 *   US89, e o cancelamento da assinatura no gateway;
 * - o cancelamento pelo aluno: a assinatura para de renovar, e o acesso vai até o fim do período pago;
 * - a reconciliação: as cobranças lidas do gateway, para quando o webhook atrasa ou não chega.
 * O acesso nunca fica guardado: é calculado das cobranças no dia (SubsRules::accessState).
 */
final class SubsService
{
    public const TOKEN_CONTEXT = 'pmlife-labs-asaas-subscriptions-webhook:v1';

    public function __construct(
        private readonly SubsStore $store,
        private readonly PaymentGateway $gateway,
        private readonly KeyCipher $cipher,
        private readonly string $pmlifeKey,
        private readonly int $revshareBp,
        private readonly bool $sandboxRoles = false,
    ) {
        if (SubsRules::revshareProblem($revshareBp) !== null) {
            throw new RuntimeException('REVSHARE_INVALID');
        }
    }

    /**
     * O token que o Asaas manda no cabeçalho asaas-access-token (as regras do Asaas desde março de 2026, achado da US89):
     * o HMAC da chave do PMLife em letras e números, trocado por um contador até passar nas regras. O contexto é outro
     * que o da venda avulsa, então os dois webhooks da mesma conta têm tokens diferentes.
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

    /** Sem 3 dígitos em sequência (subindo ou descendo), sem 4 caracteres iguais seguidos, de 32 a 255. */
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

    /** O cadastro do webhook no Asaas. @return array<string, mixed> */
    public function webhookConfig(string $url, string $email, bool $enabled = true): array
    {
        return [
            'name' => 'PMLife Labs (US101)',
            'url' => $url,
            'email' => $email,
            'sendType' => 'SEQUENTIALLY',
            'interrupted' => false,
            'enabled' => $enabled,
            'apiVersion' => 3,
            'authToken' => self::webhookToken($this->pmlifeKey),
            'events' => SubsRules::WEBHOOK_EVENTS,
        ];
    }

    /**
     * A conta da instituição no gateway, criada na primeira vez (travada). Os papéis são os da US89: no produto, a
     * instituição é a subconta que emite; no sandbox ($sandboxRoles), a conta principal emite como a escola e a
     * subconta (a que já existe, ou uma nova) recebe o split como a plataforma.
     * @param array<string, mixed> $account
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

    /** Põe o nome da chamada no erro do gateway, para o verify e a tela dizerem qual chamada o Asaas recusou. */
    private static function step(string $label, callable $fn): mixed
    {
        try {
            return $fn();
        } catch (GatewayError $e) {
            throw new GatewayError($e->errorCode, $e->httpStatus, $label . ($e->description !== '' ? ', ' . $e->description : ''));
        }
    }

    /**
     * A assinatura (ou o vitalício). O contrato nasce antes do gateway: o id dele vai na assinatura e na cobrança
     * (externalReference), então o webhook acha o contrato mesmo se chegar antes da resposta.
     * @param array<string, mixed> $buyerInput
     * @return array{problem: ?string, contract: ?array<string, mixed>}
     */
    public function subscribe(int $tenantId, string $offerId, string $period, array $buyerInput, string $sessionKey, string $now): array
    {
        $fail = static fn (string $p): array => ['problem' => $p, 'contract' => null];
        $offer = $this->store->offer($tenantId, $offerId);
        if ($offer === null) {
            return $fail('OFFER_NOT_FOUND');
        }
        if (($p = SubsRules::offerProblem($offer)) !== null) {
            return $fail($p);
        }
        $plan = null;
        foreach ($offer['plans'] as $candidate) {
            $plan = $candidate['period'] === $period ? $candidate : $plan;
        }
        if ($plan === null) {
            return $fail('PLAN_NOT_FOUND');
        }
        $b = SubsRules::buyer($buyerInput);
        if ($b['problem'] !== null) {
            return $fail($b['problem']);
        }
        $institution = $this->store->institution($tenantId);
        if ($institution === null) {
            return $fail('INSTITUTION_NOT_READY');
        }
        $id = bin2hex(random_bytes(16));
        $limit = $this->store->atomic(function () use ($sessionKey, $now, $id, $tenantId, $offerId, $period, $b, $plan): ?string {
            $problem = SubsRules::limitProblem(count($this->store->contractsOf($sessionKey)), $this->store->countSince(substr($now, 0, 10) . ' 00:00:00'));
            if ($problem !== null) {
                return $problem;
            }
            $this->store->createContract([
                'id' => $id, 'tenant_id' => $tenantId, 'offer_id' => $offerId, 'period' => $period, 'session_key' => $sessionKey,
                'payer' => $b['buyer']['payer'], 'buyer_name' => $b['buyer']['name'], 'buyer_cpf_mask' => SubsRules::maskCpf($b['buyer']['cpf']),
                'amount_cents' => $plan['currentCents'], 'revshare_bp' => $this->revshareBp, 'subscription_id' => null, 'status' => 'active',
                'revoked' => false, 'cancelled_at' => null, 'created_at' => $now, 'updated_at' => $now,
            ]);
            return null;
        });
        if ($limit !== null) {
            return $fail($limit);
        }
        $key = $this->cipher->decrypt($institution['api_key_cipher']);
        $info = SubsRules::PERIODS[$period];
        $today = substr($now, 0, 10);
        try {
            $customer = self::step('o cliente', fn () => $this->gateway->createCustomer($key, $b['buyer']['name'], $b['buyer']['cpf']));
            $percent = SubsRules::splitPercent($this->revshareBp);
            if ($info['cycle'] === null) {
                $payment = self::step('a cobrança do vitalício', fn () => $this->gateway->createPayment($key, $customer, $plan['currentCents'], SubsRules::addDays($today, 3), $offer['title'], $id, $institution['pmlife_wallet_id'], $percent));
                $this->addCharge($id, $tenantId, $payment, $now);
            } else {
                $sub = self::step('a assinatura', fn () => $this->gateway->createSubscription($key, $customer, $plan['currentCents'], (string) $info['cycle'], $today, $info['maxPayments'], $offer['title'], $id, $institution['pmlife_wallet_id'], $percent));
                $this->store->updateContract($id, ['subscription_id' => $sub['id'], 'updated_at' => $now]);
                foreach (self::step('as cobranças da assinatura', fn () => $this->gateway->subscriptionPayments($key, $sub['id'])) as $payment) {
                    $this->addCharge($id, $tenantId, $payment, $now);
                }
            }
        } catch (GatewayError $e) {
            $this->store->updateContract($id, ['status' => 'cancelled', 'cancelled_at' => $now, 'updated_at' => $now]);
            throw $e;
        }
        return ['problem' => null, 'contract' => $this->store->contract($id)];
    }

    /**
     * Só no sandbox: a cobrança em aberto mais antiga confirmada como se o comprador tivesse pago (antes, as cobranças
     * novas da assinatura são lidas do gateway). O acesso chega pelo webhook. @return ?string o problema
     */
    public function confirmSandbox(string $contractId, string $sessionKey, string $now): ?string
    {
        $c = $this->mine($contractId, $sessionKey);
        if ($c === null) {
            return 'CONTRACT_NOT_FOUND';
        }
        $this->pullCharges($c, $now);
        foreach ($this->store->charges($contractId) as $charge) {
            if ($charge['state'] === 'pending' || $charge['state'] === 'overdue') {
                $this->gateway->confirmSandbox($this->keyOf((int) $c['tenant_id']), (string) $charge['payment_id']);
                return null;
            }
        }
        return 'NO_OPEN_CHARGE';
    }

    /**
     * O cancelamento pelo aluno (pela Secretaria, no produto). O gateway para de gerar cobranças e apaga as em aberto; o
     * acesso vai até o fim do período pago (decisão do Pablo, 2026-12-31). @return ?string o problema
     */
    public function cancel(string $contractId, string $sessionKey, string $now): ?string
    {
        $c = $this->mine($contractId, $sessionKey);
        if ($c === null) {
            return 'CONTRACT_NOT_FOUND';
        }
        if (($p = SubsRules::cancelProblem(['period' => $c['period'], 'status' => $c['status'], 'revoked' => $c['revoked']])) !== null) {
            return $p;
        }
        if ($c['subscription_id'] !== null) {
            self::step('o cancelamento da assinatura', fn () => $this->gateway->cancelSubscription($this->keyOf((int) $c['tenant_id']), (string) $c['subscription_id']));
        }
        $this->store->atomic(function () use ($c, $now): void {
            $this->store->updateContract((string) $c['id'], ['status' => 'cancelled', 'cancelled_at' => $now, 'updated_at' => $now]);
            foreach ($this->store->charges((string) $c['id']) as $charge) {
                if ($charge['state'] === 'pending' || $charge['state'] === 'overdue') {
                    $this->applyCharge("cancel:{$charge['payment_id']}", $c, ['id' => $charge['payment_id']], 'PAYMENT_DELETED', $now);
                }
            }
        });
        return null;
    }

    /**
     * O estorno da última cobrança paga, pedido pela instituição. O pedido aceito já tira a cobrança da conta (o
     * estorno por Pix leva um tempo, achado da US89). @return ?string o problema
     */
    public function refund(string $contractId, string $sessionKey, string $now): ?string
    {
        $c = $this->mine($contractId, $sessionKey);
        if ($c === null) {
            return 'CONTRACT_NOT_FOUND';
        }
        $paid = array_values(array_filter($this->store->charges($contractId), static fn (array $x): bool => $x['state'] === 'paid'));
        if ($paid === []) {
            return 'NOT_PAID';
        }
        $last = $paid[count($paid) - 1];
        self::step('o estorno', fn () => $this->gateway->refund($this->keyOf((int) $c['tenant_id']), (string) $last['payment_id']));
        $this->store->atomic(fn () => $this->applyCharge("refund:{$last['payment_id']}", $c, ['id' => $last['payment_id']], 'PAYMENT_REFUND_IN_PROGRESS', $now));
        return null;
    }

    /**
     * A reconciliação: as cobranças lidas do gateway (as novas entram), cada status aplicado como o evento equivalente
     * (com um id próprio), o líquido e a parte do PMLife das pagas, e a assinatura cancelada no gateway.
     * @return array{problem: ?string, result: ?string}
     */
    public function reconcile(string $contractId, string $now): array
    {
        $c = $this->store->contract($contractId);
        if ($c === null) {
            return ['problem' => 'CONTRACT_NOT_FOUND', 'result' => null];
        }
        $key = $this->keyOf((int) $c['tenant_id']);
        $remote = $this->pullCharges($c, $now);
        $pmlifeWallet = (string) ($this->store->institution((int) $c['tenant_id'])['pmlife_wallet_id'] ?? '');
        $changed = 0;
        foreach ($remote as $payment) {
            $event = SubsRules::STATUS_EVENT[$payment['status']] ?? null;
            if ($event !== null) {
                $r = $this->store->atomic(fn () => $this->applyCharge("sync:{$payment['id']}:{$payment['status']}", $c, $payment, $event, $now));
                $changed += in_array($r, ['duplicate', 'unchanged'], true) ? 0 : 1;
            }
            $local = $this->store->charge($payment['id']);
            if ($local !== null && $local['state'] === 'paid' && $local['net_cents'] === null) {
                $full = $this->gateway->payment($key, $payment['id']);
                $pmlife = null;
                foreach ($full['split'] as $s) {
                    $pmlife = $s['walletId'] === $pmlifeWallet ? $s['cents'] : $pmlife;
                }
                $this->store->updateCharge($payment['id'], ['net_cents' => $full['netCents'], 'pmlife_cents' => $pmlife, 'updated_at' => $now]);
            }
        }
        if ($c['subscription_id'] !== null && $c['status'] === 'active') {
            $sub = $this->gateway->subscription($key, (string) $c['subscription_id']);
            if ($sub['deleted'] || $sub['status'] === 'INACTIVE') {
                $this->store->updateContract($contractId, ['status' => 'cancelled', 'cancelled_at' => $now, 'updated_at' => $now]);
                $changed++;
            }
        }
        return ['problem' => null, 'result' => $changed > 0 ? 'changed' : 'unchanged'];
    }

    /**
     * O webhook do Asaas. Sem o token certo: 401 (e nada é lido). A cobrança é achada pelo id dela, pelo da assinatura
     * ou pela referência (o id do contrato). O evento repetido, o de outra loja e o que não muda nada respondem 200,
     * para o Asaas não pausar a fila.
     * @param array<string, mixed>|null $body
     * @return array{status: int, result: string}
     */
    public function webhook(?string $token, ?array $body, string $now): array
    {
        if ($token === null || !hash_equals(self::webhookToken($this->pmlifeKey), $token)) {
            return ['status' => 401, 'result' => 'TOKEN_INVALID'];
        }
        $id = static fn (mixed $v, int $max): ?string => is_string($v) && $v !== '' && strlen($v) <= $max ? $v : null;
        $eventId = $id($body['id'] ?? null, 80);
        $event = $id($body['event'] ?? null, 48);
        if ($eventId === null || $event === null) {
            return ['status' => 400, 'result' => 'INVALID_REQUEST'];
        }
        $payment = is_array($body['payment'] ?? null) ? $body['payment'] : null;
        $subscription = is_array($body['subscription'] ?? null) ? $body['subscription'] : null;
        if ($payment !== null) {
            $paymentId = $id($payment['id'] ?? null, 64);
            if ($paymentId === null) {
                return ['status' => 400, 'result' => 'INVALID_REQUEST'];
            }
            $c = $this->findContract($paymentId, $id($payment['subscription'] ?? null, 64), $payment['externalReference'] ?? null);
            if ($c === null) {
                return ['status' => 200, 'result' => 'unknown_payment'];
            }
            $row = ['id' => $paymentId, 'dueDate' => is_string($payment['dueDate'] ?? null) ? $payment['dueDate'] : '', 'invoiceUrl' => is_string($payment['invoiceUrl'] ?? null) ? $payment['invoiceUrl'] : ''];
            return ['status' => 200, 'result' => $this->store->atomic(fn () => $this->applyCharge($eventId, $c, $row, $event, $now))];
        }
        if ($subscription !== null) {
            $subId = $id($subscription['id'] ?? null, 64);
            if ($subId === null) {
                return ['status' => 400, 'result' => 'INVALID_REQUEST'];
            }
            if (!in_array($event, SubsRules::SUBSCRIPTION_END_EVENTS, true)) {
                return ['status' => 200, 'result' => 'ignored'];
            }
            $c = $this->findContract(null, $subId, $subscription['externalReference'] ?? null);
            if ($c === null) {
                return ['status' => 200, 'result' => 'unknown_subscription'];
            }
            return ['status' => 200, 'result' => $this->store->atomic(function () use ($eventId, $c, $event, $now): string {
                if (!$this->store->recordEvent($eventId, (int) $c['tenant_id'], (string) $c['id'], $event, $now)) {
                    return 'duplicate';
                }
                $fresh = $this->store->contract((string) $c['id']);
                if ($fresh['status'] === 'cancelled') {
                    return 'unchanged';
                }
                $this->store->updateContract((string) $c['id'], ['status' => 'cancelled', 'cancelled_at' => $now, 'updated_at' => $now]);
                return 'cancelled';
            })];
        }
        return ['status' => 400, 'result' => 'INVALID_REQUEST'];
    }

    /** @return array<string, mixed>|null */
    private function findContract(?string $paymentId, ?string $subscriptionId, mixed $reference): ?array
    {
        $charge = $paymentId === null ? null : $this->store->charge($paymentId);
        if ($charge !== null) {
            return $this->store->contract((string) $charge['contract_id']);
        }
        if ($subscriptionId !== null && ($c = $this->store->contractBySubscription($subscriptionId)) !== null) {
            return $c;
        }
        return is_string($reference) && preg_match('/^[0-9a-f]{32}$/', $reference) === 1 ? $this->store->contract($reference) : null;
    }

    /**
     * O evento, uma vez só, numa cobrança do contrato (a cobrança nova entra antes). Chamado dentro do atomic.
     * @param array<string, mixed> $c o contrato
     * @param array{id: string, dueDate?: string, invoiceUrl?: string} $payment
     */
    private function applyCharge(string $eventId, array $c, array $payment, string $event, string $now): string
    {
        if (!$this->store->recordEvent($eventId, (int) $c['tenant_id'], (string) $payment['id'], $event, $now)) {
            return 'duplicate';
        }
        if ($this->store->charge((string) $payment['id']) === null) {
            $this->addCharge((string) $c['id'], (int) $c['tenant_id'], $payment, $now);
        }
        $charge = $this->store->charge((string) $payment['id']);
        $t = SubsRules::transition((string) $charge['state'], $event);
        if (!$t['changed']) {
            return 'unchanged';
        }
        $this->store->updateCharge((string) $payment['id'], ['state' => $t['state'], 'updated_at' => $now]);
        if ($t['revoke']) {
            $this->store->updateContract((string) $c['id'], ['revoked' => true, 'updated_at' => $now]);
        }
        return $t['state'];
    }

    /** @param array{id: string, dueDate?: string, invoiceUrl?: string} $payment */
    private function addCharge(string $contractId, int $tenantId, array $payment, string $now): void
    {
        $due = (string) ($payment['dueDate'] ?? '');
        $invoice = (string) ($payment['invoiceUrl'] ?? '');
        $this->store->addCharge([
            'payment_id' => $payment['id'], 'tenant_id' => $tenantId, 'contract_id' => $contractId,
            'due_date' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $due) === 1 ? $due : substr($now, 0, 10),
            'state' => 'pending', 'invoice_url' => str_starts_with($invoice, 'https://') ? $invoice : null,
            'net_cents' => null, 'pmlife_cents' => null, 'updated_at' => $now,
        ]);
    }

    /**
     * As cobranças do contrato lidas do gateway; as novas entram como pendentes (o estado vem do evento ou da
     * reconciliação). @param array<string, mixed> $c @return list<array<string, mixed>>
     */
    private function pullCharges(array $c, string $now): array
    {
        $key = $this->keyOf((int) $c['tenant_id']);
        if ($c['subscription_id'] !== null) {
            try {
                $remote = $this->gateway->subscriptionPayments($key, (string) $c['subscription_id']);
            } catch (GatewayError $e) {
                if ($e->httpStatus !== 404) {
                    throw $e;
                }
                $remote = []; // a assinatura apagada no gateway: as cobranças que ficaram são as de cá
            }
        } else {
            $remote = [];
            foreach ($this->store->charges((string) $c['id']) as $charge) {
                $remote[] = $this->gateway->payment($key, (string) $charge['payment_id']);
            }
        }
        foreach ($remote as $payment) {
            $this->store->addCharge([
                'payment_id' => $payment['id'], 'tenant_id' => (int) $c['tenant_id'], 'contract_id' => (string) $c['id'],
                'due_date' => preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $payment['dueDate']) === 1 ? $payment['dueDate'] : substr($now, 0, 10),
                'state' => 'pending', 'invoice_url' => str_starts_with((string) $payment['invoiceUrl'], 'https://') ? $payment['invoiceUrl'] : null,
                'net_cents' => null, 'pmlife_cents' => null, 'updated_at' => $now,
            ]);
        }
        return $remote;
    }

    /**
     * O contrato no dia: a situação do acesso (calculada das cobranças), a cobertura e o que fica depois do acesso.
     * @param array<string, mixed> $c
     * @return array{access: array{state: string, access: bool}, coverage: array{paidUntil: ?string, cyclesPaid: int, lifetime: bool}, keep: array{keepProgress: bool, keepCertificates: bool}, charges: list<array<string, mixed>>}
     */
    public function snapshot(array $c, string $today): array
    {
        $charges = $this->store->charges((string) $c['id']);
        $rule = array_map(static fn (array $x): array => ['due' => (string) $x['due_date'], 'state' => (string) $x['state']], $charges);
        $access = SubsRules::accessState(['period' => $c['period'], 'status' => $c['status'], 'revoked' => (bool) $c['revoked'], 'charges' => $rule], $today);
        return ['access' => $access, 'coverage' => SubsRules::coverage($c['period'], $rule), 'keep' => SubsRules::afterAccess($access['state']), 'charges' => $charges];
    }

    /** @return array<string, mixed>|null o contrato, se for desta sessão */
    private function mine(string $contractId, string $sessionKey): ?array
    {
        $c = $this->store->contract($contractId);
        return $c !== null && hash_equals((string) $c['session_key'], $sessionKey) ? $c : null;
    }

    private function keyOf(int $tenantId): string
    {
        $i = $this->store->institution($tenantId) ?? throw new RuntimeException('INSTITUTION_NOT_READY');
        return $this->cipher->decrypt($i['api_key_cipher']);
    }
}
