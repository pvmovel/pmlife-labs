<?php
declare(strict_types=1);

// A seção "Certificados" da demo (no produto, o admin da instituição, com CSRF e a reautenticação):
//   GET  ?q=&course=                         a lista da instituição da sessão (a busca pelo código ou pelo nome e o
//                                            filtro por curso), com a vista do aluno de cada certificado
//   GET  ?audit=<código>                     a auditoria de um certificado (só quem pode revogar)
//   POST {action: "start"}                   começa a demo (instituição fictícia nova, três certificados)
//   POST {action: "role", role}              troca o papel: tenant_admin, author ou tutor
//   POST {action: "issue", name, course}     emite mais um certificado fictício
//   POST {action: "revoke", code, reason, note?}
//   POST {action: "unrevoke", code}
// A instituição e o papel vêm só da sessão. O certificado de outra instituição responde como se não existisse (404).

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Revocation\CertificateCode;
use Spike\Revocation\CertificateStore;
use Spike\Revocation\Demo;
use Spike\Revocation\RevocationRules;

$fail = static fn (int $status, string $code) => revocation_json($status, ['status' => 'error', 'error' => ['code' => $code]]);
$view = static function (array $c): array {
    return [
        'code' => CertificateCode::pretty((string) $c['code']),
        'studentName' => (string) $c['student_name'],
        'course' => (string) $c['course_id'],
        'courseTitle' => (string) $c['course_title'],
        'completedOn' => (string) $c['completed_on'],
        // O admin vê o motivo; a página pública, o Open Badges e o aluno, não.
        'revokedAt' => $c['revoked_at'] === null ? null : str_replace(' ', 'T', (string) $c['revoked_at']) . 'Z',
        'revokedReason' => $c['revoked_reason'],
        'student' => RevocationRules::studentView(RevocationRules::fromRow($c)),
    ];
};

try {
    $store = new CertificateStore(revocation_pdo());
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        revocation_session();
        $actor = Demo::actor();
        if ($actor === null) {
            $fail(401, 'UNAUTHENTICATED');
            exit;
        }
        if (isset($_GET['audit'])) {
            $code = CertificateCode::normalize($_GET['audit']);
            $cert = $code === null ? null : $store->byCode($code);
            if ($cert === null || (int) $cert['tenant_id'] !== $actor['tenant']) {
                $fail(404, 'CERTIFICATE_NOT_FOUND');
            } elseif (!RevocationRules::canManage($actor, RevocationRules::fromRow($cert))) {
                $fail(403, 'FORBIDDEN');
            } else {
                revocation_json(200, ['status' => 'success', 'data' => ['audit' => $store->audit((int) $cert['id'])]]);
            }
            exit;
        }
        $course = is_string($_GET['course'] ?? null) && isset(Demo::COURSES[$_GET['course']]) ? $_GET['course'] : null;
        $q = is_string($_GET['q'] ?? null) ? mb_substr($_GET['q'], 0, 40) : '';
        revocation_json(200, ['status' => 'success', 'data' => [
            'role' => $actor['tenantRole'],
            'canManage' => RevocationRules::canManage($actor, ['tenant' => $actor['tenant']]),
            'reasons' => RevocationRules::REASONS,
            'certificates' => array_map($view, $store->list($actor['tenant'], $q, $course)),
        ]]);
        exit;
    }
    $body = revocation_body();
    if ($method !== 'POST' || $body === null || !is_string($body['action'] ?? null)) {
        $fail(400, 'INVALID_REQUEST');
        exit;
    }
    revocation_session(true);
    if ($body['action'] === 'start') {
        $store->purgeDemo();
        $actor = Demo::start($store);
        session_write_close();
        revocation_json(200, ['status' => 'success', 'data' => ['role' => $actor['tenantRole']]]);
        exit;
    }
    $actor = Demo::actor();
    if ($actor === null) {
        $fail(401, 'UNAUTHENTICATED');
        exit;
    }
    if ($body['action'] === 'role') {
        $ok = Demo::setRole((string) ($body['role'] ?? ''));
        session_write_close();
        $ok ? revocation_json(200, ['status' => 'success', 'data' => ['role' => $body['role']]]) : $fail(400, 'INVALID_REQUEST');
        exit;
    }
    session_write_close();
    if ($body['action'] === 'issue') {
        $name = Demo::name($body['name'] ?? null);
        $course = is_string($body['course'] ?? null) && isset(Demo::COURSES[$body['course']]) ? $body['course'] : null;
        if ($name === null || $course === null) {
            $fail(400, 'INVALID_REQUEST');
        } else {
            revocation_json(201, ['status' => 'success', 'data' => ['certificate' => $view(Demo::issue($store, $name, $course))]]);
        }
        exit;
    }
    if ($body['action'] !== 'revoke' && $body['action'] !== 'unrevoke') {
        $fail(400, 'INVALID_REQUEST');
        exit;
    }
    $code = CertificateCode::normalize($body['code'] ?? null);
    $cert = $code === null ? null : $store->byCode($code);
    if ($cert === null || (int) $cert['tenant_id'] !== $actor['tenant']) {
        $fail(404, 'CERTIFICATE_NOT_FOUND');
        exit;
    }
    $rules = RevocationRules::fromRow($cert);
    $who = "demo:{$actor['tenantRole']}";
    if ($body['action'] === 'revoke') {
        $problem = RevocationRules::revokeProblem($actor, $rules, $body);
        if ($problem === null && !$store->revoke($cert, (string) $body['reason'], $body['note'] ?? null, $who)) {
            $problem = 'ALREADY_REVOKED';
        }
    } else {
        $problem = RevocationRules::unrevokeProblem($actor, $rules);
        if ($problem === null && !$store->unrevoke($cert, $who)) {
            $problem = 'NOT_REVOKED';
        }
    }
    if ($problem !== null) {
        $fail(['FORBIDDEN' => 403, 'ALREADY_REVOKED' => 409, 'NOT_REVOKED' => 409][$problem] ?? 422, $problem);
        exit;
    }
    revocation_json(200, ['status' => 'success', 'data' => ['certificate' => $view((array) $store->byCode((string) $cert['code']))]]);
} catch (Throwable $e) {
    error_log('[spike-revocation] ' . get_class($e) . ': ' . $e->getMessage());
    $fail(500, 'SERVER_ERROR');
}
