<?php
declare(strict_types=1);

// Um Cron da exclusão, para o verify rodar dois ao mesmo tempo: espera o instante combinado e roda o runDeletions.
// Uso: php scripts/cron-worker.php <host:porta> "<agora UTC>" <instante unix com fração>
// Imprime o JSON com as contas que ESTE processo tratou.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\LegalHold\CpfCipher;
use Spike\LegalHold\Mysql;
use Spike\LegalHold\PrivacyService;

[$host, $port] = explode(':', (string) ($argv[1] ?? ''), 2);
$now = (string) ($argv[2] ?? '');
$at = (float) ($argv[3] ?? 0);
[$platform, $tenants] = Mysql::stores(['host' => $host, 'port' => (int) $port]);
$service = new PrivacyService($platform, $tenants, CpfCipher::fromBase64(CpfCipher::newKey()));
while (microtime(true) < $at) {
    usleep(1000);
}
echo json_encode(['pid' => getmypid(), 'treated' => array_map(static fn (array $d): int => $d['userId'], $service->runDeletions($now))]);
