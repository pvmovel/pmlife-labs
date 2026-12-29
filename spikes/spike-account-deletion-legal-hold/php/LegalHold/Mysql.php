<?php
declare(strict_types=1);

namespace Spike\LegalHold;

use PDO;

/**
 * Os bancos de verdade do verify e do CI: um MySQL com o banco da plataforma e um banco por instituição, criados pelo
 * root (no produto, quem cria é o cPanel). LEGAL_HOLD_MYSQL_TARGETS lista os servidores ("host:porta host:porta", o
 * 8.4 e o 5.7 no CI); sem ela, vale o SPIKE_MYSQL_HOST:SPIKE_MYSQL_PORT. O root vem de SPIKE_MYSQL_ROOT_USER/PASS.
 */
final class Mysql
{
    public const PLATFORM_DB = 'spike_lh_platform';
    public const TENANTS = [1, 2];

    /** @return list<array{host: string, port: int}> */
    public static function targets(): array
    {
        $list = trim((string) getenv('LEGAL_HOLD_MYSQL_TARGETS'));
        if ($list === '' && getenv('SPIKE_MYSQL_HOST')) {
            $list = getenv('SPIKE_MYSQL_HOST') . ':' . (getenv('SPIKE_MYSQL_PORT') ?: '3306');
        }
        if ($list === '' || getenv('SPIKE_MYSQL_ROOT_PASS') === false) {
            return [];
        }
        $out = [];
        foreach (preg_split('/\s+/', $list) ?: [] as $t) {
            [$host, $port] = array_pad(explode(':', $t, 2), 2, '3306');
            $out[] = ['host' => $host, 'port' => (int) $port];
        }
        return $out;
    }

    public static function tenantDb(int $id): string
    {
        return "spike_lh_tenant_{$id}";
    }

    public static function pdo(array $target, ?string $db): PDO
    {
        $dsn = sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $target['host'], $target['port']) . ($db === null ? '' : ";dbname={$db}");
        $pdo = new PDO($dsn, (string) (getenv('SPIKE_MYSQL_ROOT_USER') ?: 'root'), (string) getenv('SPIKE_MYSQL_ROOT_PASS'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]);
        $pdo->exec("SET time_zone = '+00:00'");
        return $pdo;
    }

    /** Apaga e recria os três bancos com as migrations. ATENÇÃO: só num MySQL de teste. */
    public static function reset(array $target, string $root): void
    {
        $admin = self::pdo($target, null);
        $dbs = [self::PLATFORM_DB => 'mysql-platform'];
        foreach (self::TENANTS as $id) {
            $dbs[self::tenantDb($id)] = 'mysql-tenant';
        }
        foreach ($dbs as $db => $dir) {
            $admin->exec("DROP DATABASE IF EXISTS `{$db}`");
            $admin->exec("CREATE DATABASE `{$db}` CHARACTER SET utf8mb4");
            $pdo = self::pdo($target, $db);
            foreach (glob("{$root}/migrations/{$dir}/*.sql") ?: [] as $file) {
                $sql = (string) preg_replace('/^--.*$/m', '', (string) file_get_contents($file));
                foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) {
                    $pdo->exec($stmt);
                }
            }
        }
    }

    /** @return array{0: PdoPlatform, 1: array<int, PdoTenant>} uma conexão por banco, como no produto */
    public static function stores(array $target): array
    {
        $tenants = [];
        foreach (self::TENANTS as $id) {
            $tenants[$id] = new PdoTenant(self::pdo($target, self::tenantDb($id)), $id);
        }
        return [new PdoPlatform(self::pdo($target, self::PLATFORM_DB)), $tenants];
    }
}
