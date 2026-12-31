<?php
declare(strict_types=1);

// A API da demo (US101). Os contratos ficam num arquivo fora do webroot (o webhook chega sem a sessão); a sessão guarda
// só a chave dela, os dois compradores fictícios e o relógio da demo.
//   GET                                            a escola, os contratos desta sessão, as disciplinas e o relógio
//   POST {action: "subscribe", offer, period, profile}   a assinatura do plano (profile: "adult" ou "minor")
//   POST {action: "simulate", contract}            só no sandbox: a cobrança em aberto paga, como se o comprador pagasse
//   POST {action: "cancel", contract}              o aluno cancela: não renova, e o acesso vai até o fim do período pago
//   POST {action: "refund", contract}              a escola estorna a última cobrança paga
//   POST {action: "sync", contract}                confere as cobranças no Asaas (para quando o webhook atrasa)
//   POST {action: "clock", advance} | {action: "clock", reset: true}   o relógio da demo (só a tela: o Asaas segue no dia de hoje)
// O POST exige JSON (o que também barra o CSRF: o tipo força o preflight). Sem a chave do sandbox no servidor: 503.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Subs\Demo;
use Spike\Subs\GatewayError;
use Spike\Subs\SubsRules;

$fail = static fn (int $status, string $code, array $extra = []) => subs_json($status, ['error' => ['code' => $code] + $extra]);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    $fail(405, 'METHOD_NOT_ALLOWED');
    return;
}
$body = [];
if ($method === 'POST') {
    $body = subs_body();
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
    subs_session();
    $_SESSION['key'] ??= bin2hex(random_bytes(16));
    $_SESSION['profiles'] ??= Demo::profiles();
    $_SESSION['clock'] ??= 0;
    $session = (string) $_SESSION['key'];
    $service = $app['service'];
    $now = Demo::now();
    $id = static fn (mixed $v): ?string => is_string($v) && preg_match('/^[0-9a-f]{32}$/', $v) === 1 ? $v : null;
    $mine = static fn (?string $c): bool => $c !== null && in_array($c, array_column($app['store']->contractsOf($session), 'id'), true);
    $problem = null;
    $data = [];

    switch ($body['action'] ?? 'view') {
        case 'view':
            break;
        case 'subscribe':
            $offer = $body['offer'] ?? null;
            $period = $body['period'] ?? null;
            $profile = $body['profile'] ?? null;
            if (!is_string($offer) || !in_array($offer, array_column(array_column(Demo::OFFERS, 'offer'), 'id'), true) || !is_string($period) || !isset(SubsRules::PERIODS[$period]) || !in_array($profile, ['adult', 'minor'], true)) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $data['institution'] = $service->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), $app['webhookUrl'])['created'] ? 'created' : 'known';
            $r = $service->subscribe(Demo::AURORA, $offer, $period, $_SESSION['profiles'][$profile], $session, $now);
            $problem = $r['problem'];
            $data['contract'] = $r['contract']['id'] ?? null;
            break;
        case 'simulate':
        case 'cancel':
        case 'refund':
            $contract = $id($body['contract'] ?? null);
            if ($contract === null) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $problem = match ($body['action']) {
                'simulate' => $service->confirmSandbox($contract, $session, $now),
                'cancel' => $service->cancel($contract, $session, $now),
                default => $service->refund($contract, $session, $now),
            };
            break;
        case 'sync':
            $contract = $id($body['contract'] ?? null);
            if ($contract === null || !$mine($contract)) {
                $problem = $contract === null ? 'INVALID_REQUEST' : 'CONTRACT_NOT_FOUND';
                break;
            }
            $data['result'] = $service->reconcile($contract, $now)['result'];
            break;
        case 'clock':
            if (($body['reset'] ?? false) === true) {
                $_SESSION['clock'] = 0;
            } elseif (in_array($body['advance'] ?? null, Demo::CLOCK_STEPS, true)) {
                $_SESSION['clock'] = min(Demo::CLOCK_MAX, (int) $_SESSION['clock'] + (int) $body['advance']);
            } else {
                $problem = 'INVALID_REQUEST';
            }
            break;
        default:
            $problem = 'INVALID_REQUEST';
    }

    if ($problem !== null) {
        $status = match ($problem) {
            'INVALID_REQUEST' => 400,
            'CONTRACT_NOT_FOUND', 'OFFER_NOT_FOUND', 'PLAN_NOT_FOUND' => 404,
            'SESSION_LIMIT', 'DAILY_LIMIT' => 429,
            'NOT_PAID', 'NO_OPEN_CHARGE', 'NOT_CANCELLABLE', 'ALREADY_CANCELLED' => 409,
            default => 422,
        };
        $fail($status, $problem);
        return;
    }
    subs_json(200, ['data' => $data, 'state' => Demo::view($app, $session, $_SESSION['profiles'], (int) $_SESSION['clock'], $now)]);
} catch (GatewayError $e) {
    // 424, e não 502: o Cloudflare troca a 502 e a 504 pela página dele (achado da US89). Sem a chave nem um id.
    error_log('[spike-asaas-subs] gateway: ' . $e->getMessage());
    $fail(424, 'GATEWAY_ERROR', ['gateway' => $e->errorCode, 'httpStatus' => $e->httpStatus, 'detail' => mb_substr($e->description, 0, 240)]);
} catch (Throwable $e) {
    error_log('[spike-asaas-subs] ' . get_class($e) . ': ' . $e->getMessage());
    $fail(500, 'SERVER_ERROR');
}
