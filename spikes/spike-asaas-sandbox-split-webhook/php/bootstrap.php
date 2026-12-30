<?php
declare(strict_types=1);

// O carregamento das classes e os auxiliares HTTP da demo (US89).

spl_autoload_register(static function (string $class): void {
    $prefix = 'Spike\\Sales\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }
    $name = substr($class, strlen($prefix));
    $file = match ($name) {
        'PaymentGateway', 'GatewayError', 'SalesStore' => 'Ports',
        default => $name,
    };
    require_once __DIR__ . "/Sales/{$file}.php";
});

function sales_json(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/** A sessão PHP (cookie HttpOnly, SameSite=Strict; Secure no HTTPS), sem o limitador de cache que trocaria o no-store. */
function sales_session(): void
{
    session_cache_limiter('');
    session_name('SPIKEASAAS');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Strict', 'secure' => ($_SERVER['HTTPS'] ?? '') !== '' && ($_SERVER['HTTPS'] ?? '') !== 'off']);
    session_start();
}

/** @return array<string, mixed>|null o corpo JSON do POST (até $max bytes), ou null se não for um objeto */
function sales_body(int $max = 8192): ?array
{
    $type = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if ($type !== 'application/json') {
        return null;
    }
    $body = json_decode((string) file_get_contents('php://input', false, null, 0, $max), true, 8);
    return is_array($body) ? $body : null;
}
