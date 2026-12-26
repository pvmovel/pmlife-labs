<?php
declare(strict_types=1);

// A API da demo do simulado (US99):
//   GET  exam.php?lang=                         os simulados
//   GET  exam.php?teacher=<id>&lang=             a tela do professor: as tentativas, a nota, o tempo e os sinais
//   POST {action, examId|attemptId, ...}         start, view, takeover, goTo, answer, mark, pause, resume, submit, reset
// O POST exige JSON e o X-Device da aba (o que também barra o CSRF: o cabeçalho próprio força o preflight). As
// tentativas ficam na sessão do visitante; o servidor decide o tempo, e o gabarito nunca sai no modo prova.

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

// Sem o limitador de cache da sessão: ele trocaria o no-store acima.
session_cache_limiter('');
session_name('POCEXAM');
session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => ($_SERVER['HTTPS'] ?? '') !== '' && ($_SERVER['HTTPS'] ?? '') !== 'off', 'httponly' => true, 'samesite' => 'Strict']);
session_start();
$_SESSION['exam'] ??= [];
$bank = Demo::bank();
$clock = static fn (): int => time();

try {
    if ($method === 'GET') {
        $lang = in_array($_GET['lang'] ?? null, ExamService::LOCALES, true) ? $_GET['lang'] : 'pt-BR';
        $visitor = new SessionExamStore($_SESSION['exam'], $lang === 'en-US' ? 'You (visitor)' : 'Você (visitante)');
        session_write_close();
        $teacher = $_GET['teacher'] ?? null;
        if (is_string($teacher)) {
            if (!isset($bank[$teacher])) {
                $send(404, ['error' => ['code' => 'EXAM_NOT_FOUND']]);
                return;
            }
            $store = new DemoTeacherStore($visitor, Demo::synthetic($bank[$teacher], time(), $lang));
            $send(200, ['attempts' => (new ExamService($store, $bank, $clock, 1))->teacher($teacher)]);
            return;
        }
        $send(200, ['exams' => (new ExamService($visitor, $bank, $clock, 1))->exams($lang)]);
        return;
    }

    $device = $_SERVER['HTTP_X_DEVICE'] ?? '';
    $type = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    $raw = (string) file_get_contents('php://input', false, null, 0, 16384);
    $input = $type === 'application/json' ? json_decode($raw, true, 8) : null;
    if ($type !== 'application/json') {
        $send(415, ['error' => ['code' => 'UNSUPPORTED_MEDIA_TYPE']]);
        return;
    }
    if (!is_string($device) || preg_match(Demo::DEVICE, $device) !== 1 || !is_array($input)) {
        $send(400, ['error' => ['code' => 'INVALID_REQUEST']]);
        return;
    }
    $lang = in_array($input['lang'] ?? null, ExamService::LOCALES, true) ? $input['lang'] : 'pt-BR';
    $store = new SessionExamStore($_SESSION['exam'], 'Você (visitante)');
    $service = new ExamService($store, $bank, $clock, 1);
    $hash = Demo::deviceHash($device);
    $ip = Demo::ipHash($_SERVER['REMOTE_ADDR'] ?? null);
    $exits = $input['exits'] ?? 0;
    $action = $input['action'] ?? null;
    if ($action === 'reset') {
        $_SESSION['exam'] = [];
        $send(200, ['reset' => true]);
        return;
    }
    if ($action === 'start') {
        [$status, $body] = is_string($input['examId'] ?? null) ? $service->start($input['examId'], $hash, $ip, $exits, $lang) : [400, ['error' => ['code' => 'INVALID_REQUEST']]];
        $send($status, $body);
        return;
    }
    $ops = ['view', 'takeover', 'goTo', 'answer', 'mark', 'pause', 'resume', 'submit'];
    if (!in_array($action, $ops, true) || !is_int($input['attemptId'] ?? null)) {
        $send(400, ['error' => ['code' => 'INVALID_REQUEST']]);
        return;
    }
    [$status, $body] = $service->act($input['attemptId'], ['op' => $action] + array_intersect_key($input, array_flip(['index', 'questionId', 'value', 'flagged'])), $hash, $ip, $exits, $lang);
    $send($status, $body);
} catch (Throwable $e) {
    error_log('[poc-exam] ' . $e->getMessage());
    $send(503, ['error' => ['code' => 'UNAVAILABLE']]);
}
