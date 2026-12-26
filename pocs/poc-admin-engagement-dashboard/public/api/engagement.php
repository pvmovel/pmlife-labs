<?php
declare(strict_types=1);

// GET engagement.php?role=master|author|tutor|student&course=<id>&cohort=<id>: o painel de engajamento da demo (US80),
// já filtrado pelo papel. Só leitura; os dados são sintéticos e gerados de novo a cada dia.

require_once dirname(__DIR__, 2) . '/php/Demo.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    echo json_encode(['error' => ['code' => 'METHOD_NOT_ALLOWED']]);
    return;
}

try {
    $now = Demo::now();
    [$status, $body] = Demo::panel(Demo::source($now), Demo::content(), $_GET['role'] ?? 'master', $_GET['course'] ?? null, $_GET['cohort'] ?? null, $now);
} catch (Throwable $e) {
    error_log('[poc-engagement] ' . $e->getMessage());
    [$status, $body] = [503, ['error' => ['code' => 'UNAVAILABLE']]];
}
http_response_code($status);
echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
