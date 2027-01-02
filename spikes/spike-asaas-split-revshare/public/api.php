<?php
declare(strict_types=1);

// A API da demo do master da plataforma (US103). Tudo fica na sessão do visitante; só a venda de teste sai para o
// sandbox do Asaas, com a chave da venda avulsa (US89) do arquivo de ambiente do labs.
//   GET                                                     o estado da tela
//   POST {action: "plan", plan}                             troca o plano da instituição (auditado)
//   POST {action: "contract", monthlyFeeCents, revshareBp, mauQuota, start, end}   o contrato sob medida (auditado)
//   POST {action: "endContract"}                            encerra o contrato ontem: volta o plano (auditado)
//   POST {action: "legacy"}                                 o contrato das instituições de antes dos planos (auditado)
//   POST {action: "month", previousRevenueCents, mau}       o faturamento do mês anterior e os alunos ativos
//   POST {action: "enroll", existing}                       a matrícula de quem já estuda (true) ou de um aluno novo
//   POST {action: "sale", cents}                            a venda confirmada; no sandbox, a cobrança com o split
//   POST {action: "reset"}                                  volta ao começo
// O POST exige JSON (o que também barra o CSRF: o tipo força o preflight).

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Revshare\Demo;
use Spike\Revshare\Rules as R;
use Spike\Sales\GatewayError;

$fail = static fn (int $status, string $code, array $extra = []) => revshare_json($status, ['error' => ['code' => $code] + $extra]);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    $fail(405, 'METHOD_NOT_ALLOWED');
    return;
}
$body = ['action' => 'view'];
if ($method === 'POST') {
    $body = revshare_body();
    if ($body === null || !is_string($body['action'] ?? null)) {
        $fail(400, 'INVALID_REQUEST');
        return;
    }
}

try {
    $catalog = R::catalog();
    $env = Demo::env();
    $sandbox = $env['key'] !== null;
    revshare_session();
    $today = Demo::today();
    if (!is_array($_SESSION['rs'] ?? null) || ($_SESSION['rs']['today'] ?? null) !== $today) {
        $_SESSION['rs'] = Demo::initial($today);
    }
    $s = &$_SESSION['rs'];
    $int = static fn (mixed $v, int $min, int $max): ?int => is_int($v) && $v >= $min && $v <= $max ? $v : null;
    $problem = null;
    $data = [];

    switch ($body['action']) {
        case 'view':
            break;
        case 'reset':
            $s = Demo::initial($today);
            break;
        case 'plan':
            $plan = $body['plan'] ?? null;
            if (!is_string($plan) || !isset($catalog['plans'][$plan])) {
                $problem = 'PLAN_UNKNOWN';
                break;
            }
            Demo::audit($s, 'plan', "o plano passou de {$s['plan']} para {$plan}");
            $s['plan'] = $plan;
            break;
        case 'contract':
            $c = [
                'monthlyFeeCents' => $body['monthlyFeeCents'] ?? null,
                'revshareBp' => $body['revshareBp'] ?? null,
                'mauQuota' => $body['mauQuota'] ?? null,
                'start' => $body['start'] ?? null,
                'end' => ($body['end'] ?? '') === '' ? null : $body['end'],
            ];
            $problem = R::contractProblem($c);
            if ($problem === null) {
                Demo::audit($s, 'contract', 'o contrato sob medida: ' . Demo::describeContract($c));
                $s['contract'] = $c;
            }
            break;
        case 'endContract':
            if ($s['contract'] === null) {
                $problem = 'NO_CONTRACT';
                break;
            }
            $yesterday = gmdate('Y-m-d', (int) strtotime("{$today} -1 day"));
            if ($s['contract']['start'] > $yesterday) {
                $s['contract'] = null; // o contrato que começa hoje ou depois não tem "ontem": encerrar é tirar o contrato
            } else {
                $s['contract']['end'] = $yesterday; // o histórico fica: o contrato vale até ontem
            }
            Demo::audit($s, 'endContract', 'o contrato sob medida foi encerrado: vale o plano');
            break;
        case 'legacy':
            $l = $catalog['legacyContract'];
            $c = ['monthlyFeeCents' => $l['monthlyFeeCents'], 'revshareBp' => $l['revshareBp'], 'mauQuota' => $l['mauQuota'], 'start' => $l['start'], 'end' => $l['end']];
            Demo::audit($s, 'legacy', 'a instituição de antes dos planos: ' . Demo::describeContract($c));
            $s['contract'] = $c;
            break;
        case 'month':
            $revenue = $int($body['previousRevenueCents'] ?? null, 0, Demo::MAX_REVENUE_CENTS);
            $mau = $int($body['mau'] ?? null, 0, Demo::MAX_MAU);
            if ($revenue === null || $mau === null) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $s['previousRevenueCents'] = $revenue;
            $s['mau'] = $mau;
            break;
        case 'enroll':
            $existing = $body['existing'] ?? null;
            $t = R::terms(Demo::institution($s), $today, $s['previousRevenueCents'], $catalog);
            if (!is_bool($existing) || $t['terms'] === null) {
                $problem = $t['problem'] ?? 'INVALID_REQUEST';
                break;
            }
            $problem = R::enrollProblem($s['mau'], $t['terms']['mauQuota'], $existing);
            if ($problem === null && !$existing) {
                $s['mau']++; // o aluno novo entra e estuda no mês: passa a contar
            }
            $data['enrolled'] = $problem === null;
            break;
        case 'sale':
            $cents = $body['cents'] ?? null;
            $problem = R::saleProblem($cents);
            $t = R::terms(Demo::institution($s), $today, $s['previousRevenueCents'], $catalog);
            $problem ??= $t['problem'];
            if ($problem !== null) {
                break;
            }
            if ($sandbox) {
                $problem = R::limitProblem(count($s['sandbox']), Demo::dailyCount($env['dir'], false));
                if ($problem !== null) {
                    break;
                }
                Demo::dailyCount($env['dir'], true);
                $r = Demo::sandboxSale(Demo::gateway(), (string) $env['key'], $cents, $t['terms']['bp'], 'spike-revshare-' . bin2hex(random_bytes(6)));
                $s['sandbox'][] = $r + ['value' => R::formatBrl($cents), 'percent' => R::formatPercent($t['terms']['bp']), 'split' => $r['splitCents'] === null ? null : R::formatBrl($r['splitCents']), 'net' => $r['netCents'] === null ? null : R::formatBrl($r['netCents'])];
                $data['sandbox'] = end($s['sandbox']);
            }
            $s['sales'][] = $cents;
            break;
        default:
            $problem = 'INVALID_REQUEST';
    }

    if ($problem !== null) {
        $status = match ($problem) {
            'INVALID_REQUEST' => 400,
            'SESSION_LIMIT', 'DAILY_LIMIT' => 429,
            'MAU_QUOTA_REACHED', 'CONTRACT_REQUIRED', 'NO_CONTRACT' => 409,
            default => 422,
        };
        $fail($status, $problem);
        return;
    }
    revshare_json(200, ['data' => $data, 'state' => Demo::view($s, $catalog, $sandbox, $sandbox ? Demo::dailyCount($env['dir'], false) : 0)]);
} catch (GatewayError $e) {
    // 424, e não 502: o Cloudflare na frente do domínio troca a resposta 502 (e a 504) pela página dele.
    error_log('[spike-revshare] gateway: ' . $e->getMessage());
    $fail(424, 'GATEWAY_ERROR', ['gateway' => $e->errorCode, 'httpStatus' => $e->httpStatus, 'detail' => mb_substr($e->description, 0, 240)]);
} catch (Throwable $e) {
    error_log('[spike-revshare] ' . get_class($e) . ': ' . $e->getMessage());
    $fail(500, 'SERVER_ERROR');
}
