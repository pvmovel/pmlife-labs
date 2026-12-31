<?php
declare(strict_types=1);

// A API da demo (US89). As compras ficam num arquivo fora do webroot (o webhook chega sem a sessão); a sessão guarda só
// a chave da sessão e os dois compradores fictícios.
//   GET                                          a loja, as compras desta sessão e o modo (sandbox ou fake)
//   POST {action: "buy", offer, profile}         a compra (profile: "adult" paga com o CPF dele; "minor", o responsável)
//   POST {action: "simulate", purchase}          só no sandbox: o pagamento confirmado, como se o comprador pagasse
//   POST {action: "refund", purchase}            o estorno total (a instituição devolve o dinheiro)
//   POST {action: "sync", purchase}              confere a cobrança no Asaas (para quando o webhook atrasa)
// O POST exige JSON (o que também barra o CSRF: o tipo força o preflight). Sem a chave do sandbox no servidor: 503.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Sales\Demo;
use Spike\Sales\GatewayError;

$fail = static fn (int $status, string $code, array $extra = []) => sales_json($status, ['error' => ['code' => $code] + $extra]);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    $fail(405, 'METHOD_NOT_ALLOWED');
    return;
}
$body = [];
if ($method === 'POST') {
    $body = sales_body();
    if ($body === null || !is_string($body['action'] ?? null)) {
        $fail(400, 'INVALID_REQUEST');
        return;
    }
}

try {
    $app = Demo::boot();
    if ($app === null) {
        $fail(503, 'ASAAS_UNAVAILABLE');
        return;
    }
    sales_session();
    $_SESSION['key'] ??= bin2hex(random_bytes(16));
    $_SESSION['profiles'] ??= Demo::profiles();
    $session = (string) $_SESSION['key'];
    $service = $app['service'];
    $now = Demo::now();
    $id = static fn (mixed $v): ?string => is_string($v) && preg_match('/^[0-9a-f]{32}$/', $v) === 1 ? $v : null;
    $problem = null;
    $data = [];

    switch ($body['action'] ?? 'view') {
        case 'view':
            break;
        case 'buy':
            $offer = $body['offer'] ?? null;
            $profile = $body['profile'] ?? null;
            if (!is_string($offer) || !isset(Demo::OFFERS[$offer]) || !in_array($profile, ['adult', 'minor'], true)) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $data['institution'] = $service->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), $app['webhookUrl'])['created'] ? 'created' : 'known';
            $r = $service->buy(Demo::AURORA, $offer, $_SESSION['profiles'][$profile], $session, $now);
            $problem = $r['problem'];
            $data['purchase'] = $r['purchase']['id'] ?? null;
            break;
        case 'simulate':
        case 'refund':
            $purchase = $id($body['purchase'] ?? null);
            if ($purchase === null) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $problem = $body['action'] === 'simulate' ? $service->confirmSandbox($purchase, $session) : $service->refund($purchase, $session);
            break;
        case 'sync':
            $purchase = $id($body['purchase'] ?? null);
            $mine = array_column($app['store']->purchasesOf($session), 'id');
            if ($purchase === null || !in_array($purchase, $mine, true)) {
                $problem = $purchase === null ? 'INVALID_REQUEST' : 'PURCHASE_NOT_FOUND';
                break;
            }
            $data['result'] = $service->reconcile($purchase, $now)['result'];
            break;
        default:
            $problem = 'INVALID_REQUEST';
    }

    if ($problem !== null) {
        $status = match ($problem) {
            'INVALID_REQUEST' => 400,
            'PURCHASE_NOT_FOUND', 'OFFER_NOT_FOUND' => 404,
            'SESSION_LIMIT', 'DAILY_LIMIT' => 429,
            'NOT_PAID' => 409,
            default => 422,
        };
        $fail($status, $problem);
        return;
    }
    sales_json(200, ['data' => $data, 'state' => Demo::view($app, $session, $_SESSION['profiles'], $now)]);
} catch (GatewayError $e) {
    // A resposta do gateway: o código e o status dele (nunca a chave nem o pedido), para a tela explicar.
    // 424, e não 502: o Cloudflare na frente do domínio troca a resposta 502 (e a 504) pela página dele, e a tela
    // perderia o motivo. O detalhe é o nome da chamada e a descrição do Asaas, sem a chave nem um id.
    error_log('[spike-asaas] gateway: ' . $e->getMessage());
    $fail(424, 'GATEWAY_ERROR', ['gateway' => $e->errorCode, 'httpStatus' => $e->httpStatus, 'detail' => mb_substr($e->description, 0, 240)]);
} catch (Throwable $e) {
    error_log('[spike-asaas] ' . get_class($e) . ': ' . $e->getMessage());
    $fail(500, 'SERVER_ERROR');
}
