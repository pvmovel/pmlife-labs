<?php
declare(strict_types=1);

// O carregamento das classes e os auxiliares HTTP da demo. A demo guarda os dois "bancos" na sessão (o MemoryPlatform
// e o MemoryTenant): não precisa de tabelas no banco do labs. O MySQL de verdade roda no verify (o CI).

spl_autoload_register(static function (string $class): void {
    $prefix = 'Spike\\LegalHold\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }
    $name = substr($class, strlen($prefix));
    $file = match ($name) {
        'Platform', 'Tenant' => 'Ports',
        'MemoryPlatform', 'MemoryTenant' => 'MemoryStores',
        default => $name,
    };
    require_once __DIR__ . "/LegalHold/{$file}.php";
});

function legal_json(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/** A sessão PHP (cookie HttpOnly, SameSite=Strict; Secure no HTTPS), sem o limitador de cache que trocaria o no-store. */
function legal_session(): void
{
    session_cache_limiter('');
    session_name('SPIKELEGALHOLD');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Strict', 'secure' => ($_SERVER['HTTPS'] ?? '') !== '' && ($_SERVER['HTTPS'] ?? '') !== 'off']);
    session_start();
}

/** @return array<string, mixed>|null o corpo JSON do POST (até 8 KB), ou null se não for um objeto */
function legal_body(): ?array
{
    $type = strtolower(trim(explode(';', (string) ($_SERVER['CONTENT_TYPE'] ?? ''))[0]));
    if ($type !== 'application/json') {
        return null;
    }
    $body = json_decode((string) file_get_contents('php://input', false, null, 0, 8192), true, 6);
    return is_array($body) ? $body : null;
}
