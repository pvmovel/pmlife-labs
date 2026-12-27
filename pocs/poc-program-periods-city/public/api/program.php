<?php
declare(strict_types=1);

// A API da demo do programa (US73):
//   GET  program.php?as=bia|caio                     a situação do aluno: a matrícula, as missões e os certificados
//   POST {action: enroll|mission|reset, as, ...}      matricular, concluir uma missão ({courseId, missionId}) ou recomeçar
// O POST exige JSON (o que também barra o CSRF: o tipo força o preflight). Os alunos ficam na sessão do visitante; o
// servidor decide a matrícula, a trava do pré-requisito e os certificados.

require_once dirname(__DIR__, 2) . '/php/Demo.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

$send = static function (int $status, array $body): void {
    http_response_code($status);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
};

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    $send(405, ['error' => ['code' => 'METHOD_NOT_ALLOWED']]);
    return;
}

$input = [];
if ($method === 'POST') {
    $type = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if ($type !== 'application/json') {
        $send(415, ['error' => ['code' => 'UNSUPPORTED_MEDIA_TYPE']]);
        return;
    }
    $input = json_decode((string) file_get_contents('php://input', false, null, 0, 4096), true, 4);
    if (!is_array($input)) {
        $send(400, ['error' => ['code' => 'INVALID_REQUEST']]);
        return;
    }
} else {
    $input = ['as' => $_GET['as'] ?? null];
}

// Sem o limitador de cache da sessão: ele trocaria o no-store acima.
session_cache_limiter('');
session_name('POCPROGRAM');
session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => ($_SERVER['HTTPS'] ?? '') !== '' && ($_SERVER['HTTPS'] ?? '') !== 'off', 'httponly' => true, 'samesite' => 'Strict']);
session_start();

try {
    $content = Demo::content();
    $programId = $content['program']['programId'];
    if (($input['action'] ?? null) === 'reset' || !isset($_SESSION['program'])) {
        $_SESSION['program'] = [];
        Demo::seed(new SessionProgramStore($_SESSION['program']), $programId);
        if (($input['action'] ?? null) === 'reset') {
            $send(200, ['reset' => true]);
            return;
        }
    }
    $persona = $input['as'] ?? null;
    if (!is_string($persona) || !isset(Demo::PERSONAS[$persona])) {
        $send(400, ['error' => ['code' => 'INVALID_REQUEST']]);
        return;
    }
    $userId = Demo::PERSONAS[$persona];
    $service = new ProgramService(new SessionProgramStore($_SESSION['program']), $content['program'], $content['missions'], null, static fn (): string => gmdate('Y-m-d H:i:s'));
    [$status, $body] = match ($method === 'GET' ? 'state' : ($input['action'] ?? null)) {
        'state' => [200, ['data' => $service->state($userId, $persona)]],
        'enroll' => $service->enroll($userId, $persona),
        'mission' => $service->mission($userId, $persona, $input['courseId'] ?? null, $input['missionId'] ?? null),
        default => [400, ['error' => ['code' => 'INVALID_REQUEST']]],
    };
} catch (Throwable $e) {
    error_log('[poc-program] ' . $e->getMessage());
    [$status, $body] = [503, ['error' => ['code' => 'UNAVAILABLE']]];
}
session_write_close();
if (isset($body['data']['missions'])) {
    // As missões são um objeto (a disciplina ➔ as missões), também quando vazias.
    $body['data']['missions'] = (object) $body['data']['missions'];
}
$send($status, $body);
