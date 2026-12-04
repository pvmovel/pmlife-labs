<?php
declare(strict_types=1);

namespace Poc\ImageSign;

use RuntimeException;

/**
 * O disco: <raiz>/t<instituição>/<chave de 32 hex>, sem extensão (a técnica do spike da US62). A raiz vem da
 * configuração e é recusada dentro do webroot: a imagem nunca é chamada pela URL nem executada. A gravação vai para um
 * temporário na mesma pasta e entra com rename (ninguém lê um arquivo pela metade), com a permissão 640.
 */
final class DiskStore
{
    private string $root;

    public function __construct(string $root, ?string $webroot = null)
    {
        if (!is_dir($root) && !@mkdir($root, 0750, true) && !is_dir($root)) {
            throw new RuntimeException('STORAGE_ROOT_UNAVAILABLE');
        }
        $real = (string) realpath($root);
        $web = $webroot !== null ? realpath($webroot) : false;
        if ($web !== false && ($real === $web || str_starts_with($real . '/', rtrim($web, '/') . '/'))) {
            throw new RuntimeException('STORAGE_ROOT_INSIDE_WEBROOT');
        }
        $this->root = $real;
    }

    public function put(int $tenantId, string $bytes): string
    {
        $dir = $this->dir($tenantId);
        if (!is_dir($dir) && !@mkdir($dir, 0750) && !is_dir($dir)) {
            throw new RuntimeException('STORAGE_WRITE_FAILED');
        }
        $tmp = tempnam($dir, '.up-');
        if ($tmp === false || file_put_contents($tmp, $bytes) !== strlen($bytes)) {
            if ($tmp !== false) {
                @unlink($tmp);
            }
            throw new RuntimeException('STORAGE_WRITE_FAILED');
        }
        chmod($tmp, 0640);
        $key = bin2hex(random_bytes(16));
        if (!rename($tmp, $dir . '/' . $key)) {
            @unlink($tmp);
            throw new RuntimeException('STORAGE_WRITE_FAILED');
        }
        return $key;
    }

    public function delete(int $tenantId, string $key): void
    {
        $path = $this->path($tenantId, $key);
        if ($path !== null && is_file($path)) {
            unlink($path);
        }
    }

    public function path(int $tenantId, string $key): ?string
    {
        return $tenantId > 0 && preg_match('/^[0-9a-f]{32}$/', $key) === 1 ? $this->dir($tenantId) . '/' . $key : null;
    }

    /** @return list<string> as chaves gravadas da instituição (os testes conferem que nada sobra numa recusa) */
    public function keys(int $tenantId): array
    {
        return array_values(array_filter(scandir($this->dir($tenantId)) ?: [], static fn (string $f): bool => preg_match('/^[0-9a-f]{32}$/', $f) === 1));
    }

    private function dir(int $tenantId): string
    {
        if ($tenantId <= 0) {
            throw new RuntimeException('TENANT_INVALID');
        }
        return $this->root . '/t' . $tenantId;
    }
}
