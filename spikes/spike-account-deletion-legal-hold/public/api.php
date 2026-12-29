<?php
declare(strict_types=1);

// A API da demo (US100). Os dois "bancos" ficam na sessão do visitante; o servidor decide tudo pelas regras.
//   GET                                                           o retrato dos bancos e o relógio
//   POST {action: "reset"}                                        a demo do zero
//   POST {action: "register", tenant, name, email, password, birthdate?, guardian?: {name, cpf, consent}}
//   POST {action: "guardian", tenant, userId, name, cpf, consent} o responsável do menor pendente
//   POST {action: "policy", tenant, role, policy: {tipo: anos | "permanent"}}
//   POST {action: "request_deletion", userId, password}           o pedido de exclusão (7 dias de carência)
//   POST {action: "login", email, password}                       entrar (na carência, cancela a exclusão)
//   POST {action: "accept_terms", userId}                         aceitar os termos novos
//   POST {action: "clock", step: 1h | 1d | 7d | 1y | 5y}          avançar o relógio
//   POST {action: "cron", crash?: true}                           o Cron diário (a exclusão e a guarda); crash derruba no meio
// O POST exige JSON (o que também barra o CSRF: o tipo força o preflight). O CPF nunca sai em claro.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\LegalHold\Demo;
use Spike\LegalHold\PrivacyRules;

$fail = static fn (int $status, string $code) => legal_json($status, ['error' => ['code' => $code]]);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    $fail(405, 'METHOD_NOT_ALLOWED');
    return;
}
$body = [];
if ($method === 'POST') {
    $body = legal_body();
    if ($body === null || !is_string($body['action'] ?? null)) {
        $fail(400, 'INVALID_REQUEST');
        return;
    }
}

legal_session();
try {
    if (!isset($_SESSION['legal']) || ($body['action'] ?? null) === 'reset') {
        $_SESSION['legal'] = Demo::seed();
    }
    $s = &$_SESSION['legal'];
    $service = Demo::service($s);
    $now = (string) $s['clock'];
    $log = static function (string $text) use (&$s): void {
        $s['log'][] = ['at' => $s['clock'], 'text' => $text];
    };
    $int = static fn (mixed $v): ?int => is_int($v) ? $v : null;
    $str = static fn (mixed $v, int $max): ?string => is_string($v) && mb_strlen($v) <= $max ? $v : null;
    $tenantOf = static fn (mixed $v): ?int => in_array($v, [Demo::AURORA, Demo::HORIZONTE], true) ? $v : null;
    $problem = null;
    $data = [];

    switch ($body['action'] ?? 'view') {
        case 'view':
        case 'reset':
            break;
        case 'register':
            $tenant = $tenantOf($body['tenant'] ?? null);
            $name = $str($body['name'] ?? null, 40);
            $email = $str($body['email'] ?? null, 254);
            $password = $str($body['password'] ?? null, 72);
            if ($tenant === null || $name === null || trim($name) === '' || preg_match('/[\x00-\x1F\x7F<>]/u', $name) === 1
                || $email === null || filter_var($email, FILTER_VALIDATE_EMAIL) === false || $password === null || strlen($password) < 8) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $guardian = is_array($body['guardian'] ?? null) ? $body['guardian'] : null;
            $r = $service->register($tenant, trim($name), $email, $password, ['birthdate' => $body['birthdate'] ?? null, 'guardian' => $guardian], $now);
            $problem = $r['problem'];
            if ($problem === null) {
                $data = ['userId' => $r['userId'], 'status' => $r['status'], 'minor' => $r['minor']];
                $log("Cadastro de {$name}: " . ($r['status'] === 'active' ? 'ativo' : 'pendente (falta o responsável)') . '.');
            }
            break;
        case 'guardian':
            $tenant = $tenantOf($body['tenant'] ?? null);
            $userId = $int($body['userId'] ?? null);
            if ($tenant === null || $userId === null) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $problem = $service->addGuardian($tenant, $userId, ['name' => $body['name'] ?? null, 'cpf' => $body['cpf'] ?? null, 'consent' => $body['consent'] ?? null], $now);
            if ($problem === null) {
                $log('O responsável aceitou: a conta do menor fica ativa.');
            }
            break;
        case 'policy':
            $tenant = $tenantOf($body['tenant'] ?? null);
            $role = $str($body['role'] ?? null, 20);
            if ($tenant === null || $role === null || !is_array($body['policy'] ?? null)) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $problem = $service->setPolicy($tenant, $role, $body['policy'], "demo:{$role}", $now);
            if ($problem === null) {
                $log('A política de guarda mudou.');
            }
            break;
        case 'request_deletion':
            $userId = $int($body['userId'] ?? null);
            $password = $str($body['password'] ?? null, 72) ?? '';
            if ($userId === null) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $r = $service->requestDeletion($userId, $password, $now);
            $problem = $r['problem'];
            if ($problem === null) {
                $data = ['scheduledFor' => $r['scheduledFor']];
                $log("Pedido de exclusão: definitivo em {$r['scheduledFor']} UTC.");
            }
            break;
        case 'login':
            $r = $service->login((string) $str($body['email'] ?? null, 254), (string) $str($body['password'] ?? null, 72), $now);
            $problem = $r['problem'];
            if ($problem === null) {
                $data = ['userId' => $r['userId'], 'cancelled' => $r['cancelled'], 'termsOutdated' => $r['termsOutdated']];
                $log('Login' . ($r['cancelled'] ? ': a exclusão foi cancelada.' : '.'));
            }
            break;
        case 'accept_terms':
            $userId = $int($body['userId'] ?? null);
            if ($userId === null || Demo::platform($s)->user($userId) === null) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            Demo::platform($s)->acceptTerms($userId, PrivacyRules::TERMS_VERSION);
            $log('Os termos ' . PrivacyRules::TERMS_VERSION . ' foram aceitos.');
            break;
        case 'clock':
            $step = $body['step'] ?? null;
            if (!is_string($step) || !isset(Demo::CLOCK_STEPS[$step])) {
                $problem = 'INVALID_REQUEST';
                break;
            }
            $s['clock'] = Demo::shift($now, Demo::CLOCK_STEPS[$step]);
            $log("O relógio avançou {$step}.");
            break;
        case 'cron':
            $crash = ($body['crash'] ?? false) === true;
            try {
                $done = $service->runDeletions($now, $crash ? 1 : null);
                $expired = $service->expireHolds($now);
                $data = ['deleted' => $done, 'expired' => $expired];
                $log('Cron: ' . count($done) . ' exclusão(ões), ' . $expired . ' documento(s) com a guarda vencida.');
            } catch (RuntimeException $e) {
                if ($e->getMessage() !== 'SIMULATED_CRASH') {
                    throw $e;
                }
                $data = ['crashed' => true];
                $log('Cron caiu no meio: a primeira instituição foi tratada, e a retomada vem depois de ' . Spike\LegalHold\PrivacyService::STALE_MINUTES . ' min.');
            }
            break;
        default:
            $problem = 'INVALID_REQUEST';
    }

    if ($problem !== null) {
        $status = match ($problem) {
            'INVALID_REQUEST' => 400,
            'INVALID_CREDENTIALS', 'PASSWORD_INVALID' => 401,
            'FORBIDDEN', 'ACCOUNT_DELETED', 'ACCOUNT_DELETING' => 403,
            'ALREADY_REQUESTED', 'EMAIL_TAKEN' => 409,
            default => 422,
        };
        $fail($status, $problem);
        return;
    }
    legal_json(200, ['data' => $data, 'state' => Demo::view($s)]);
} catch (Throwable $e) {
    error_log('[spike-legal-hold] ' . get_class($e) . ': ' . $e->getMessage());
    $fail(500, 'SERVER_ERROR');
}
