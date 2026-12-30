<?php
declare(strict_types=1);

// O webhook do Asaas (US89). O Asaas manda o token no cabeçalho asaas-access-token; sem ele certo, 401 e nada é lido.
// O evento repetido e o de uma cobrança que não é desta demo respondem 200, para o Asaas não pausar a fila de envio.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Sales\Demo;

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    sales_json(405, ['error' => ['code' => 'METHOD_NOT_ALLOWED']]);
    return;
}
try {
    $app = Demo::boot();
    if ($app === null) {
        sales_json(503, ['error' => ['code' => 'ASAAS_UNAVAILABLE']]);
        return;
    }
    $token = $_SERVER['HTTP_ASAAS_ACCESS_TOKEN'] ?? null;
    $r = $app['service']->webhook(is_string($token) ? $token : null, $token === null ? null : sales_body(65536), Demo::now());
    sales_json($r['status'], $r['status'] === 200 ? ['received' => true, 'result' => $r['result']] : ['error' => ['code' => $r['result']]]);
} catch (Throwable $e) {
    error_log('[spike-asaas] webhook ' . get_class($e) . ': ' . $e->getMessage());
    sales_json(500, ['error' => ['code' => 'SERVER_ERROR']]);
}
