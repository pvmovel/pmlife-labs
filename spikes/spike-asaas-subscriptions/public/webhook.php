<?php
declare(strict_types=1);

// O webhook do Asaas (US101): as cobranças da assinatura e o cancelamento dela. O Asaas manda o token no cabeçalho
// asaas-access-token; sem ele certo, 401 e nada é lido. O evento repetido e o de outra loja respondem 200 (o Asaas não
// pausa a fila de envio). A mesma conta do sandbox tem também o webhook da venda avulsa (US89), com outro token.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Subs\Demo;

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    subs_json(405, ['error' => ['code' => 'METHOD_NOT_ALLOWED']]);
    return;
}
try {
    $app = Demo::boot();
    if ($app === null) {
        subs_json(503, ['error' => ['code' => 'ASAAS_UNAVAILABLE']]);
        return;
    }
    $token = $_SERVER['HTTP_ASAAS_ACCESS_TOKEN'] ?? null;
    $r = $app['service']->webhook(is_string($token) ? $token : null, $token === null ? null : subs_body(65536), Demo::now());
    subs_json($r['status'], $r['status'] === 200 ? ['received' => true, 'result' => $r['result']] : ['error' => ['code' => $r['result']]]);
} catch (Throwable $e) {
    error_log('[spike-asaas-subs] webhook ' . get_class($e) . ': ' . $e->getMessage());
    subs_json(500, ['error' => ['code' => 'SERVER_ERROR']]);
}
