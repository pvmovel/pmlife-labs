<?php
declare(strict_types=1);

// Prova o spike da US98: a revogação do certificado, com a verificação pública dizendo a verdade na hora.
// Sem banco: as regras (os mesmos casos de cases/ que o TypeScript roda) e o Open Badges revogado. Com um MySQL
// (SPIKE_MYSQL_*): revogar, desfazer, a corrida de dois admins e a auditoria; e os endpoints pelo servidor embutido do
// PHP (a página pública em cada estado, o JSON revoked, quem pode, a inadimplência recusada e o motivo que nunca sai do
// admin).
// ATENÇÃO: o script apaga e recria as tabelas spike_revocable_certificates e spike_revocation_audit do banco
// informado. Use um MySQL de teste.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Revocation\CertificateStore;
use Spike\Revocation\OpenBadges;
use Spike\Revocation\RevocationRules;

$root = dirname(__DIR__);
$failed = false;
$total = 0;

function check(bool $ok, string $label): void
{
    global $failed, $total;
    $total++;
    echo ($ok ? '✅ ' : '❌ ') . $label . "\n";
    if (!$ok) {
        $failed = true;
    }
}

echo "== As regras, sem banco (os casos de cases/, os mesmos do TypeScript) ==\n";
foreach (glob("{$root}/cases/*.json") ?: [] as $file) {
    $c = json_decode((string) file_get_contents($file), true);
    $cert = $c['certificate'];
    $got = match ($c['action']) {
        'revoke' => ['problem' => RevocationRules::revokeProblem($c['actor'], $cert, $c['input'])],
        'unrevoke' => ['problem' => RevocationRules::unrevokeProblem($c['actor'], $cert)],
        'public' => ['view' => RevocationRules::publicView($cert)],
        'student' => ['view' => RevocationRules::studentView($cert)],
    };
    check($got === $c['expect'], basename($file) . ': ' . $c['description']);
}
check(RevocationRules::REASONS === ['chargeback', 'academic_fraud', 'issuance_error'], 'a inadimplência não está entre os motivos');

$row = ['code' => 'ABCDEFGHJKMNPQRSTVWX', 'tenant_id' => 1000, 'course_id' => 'curso-a', 'salt' => str_repeat('a', 32), 'identity_hash' => str_repeat('b', 64), 'issued_at' => '2026-12-20 10:00:00', 'revoked_at' => null, 'revoked_reason' => null];
$valid = OpenBadges::assertion($row, 'https://labs.exemplo');
$revoked = OpenBadges::assertion(['revoked_at' => '2026-12-21 09:00:00', 'revoked_reason' => 'academic_fraud'] + $row, 'https://labs.exemplo');
$json = (string) json_encode($revoked, JSON_UNESCAPED_UNICODE);
check(!isset($valid['revoked']) && !isset($valid['revocationReason']), 'Open Badges: a Assertion válida não leva o revoked');
check($revoked['revoked'] === true && $revoked['revocationReason'] === OpenBadges::PUBLIC_REASON && !str_contains($json, 'academic_fraud') && !str_contains($json, 'fraude'), 'Open Badges: a revogada leva "revoked": true e o texto fixo, nunca o motivo interno');

$host = getenv('SPIKE_MYSQL_HOST');
if (!$host) {
    echo "\n⚠️  Sem SPIKE_MYSQL_*: só as regras foram testadas.\n";
    echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
    exit($failed ? 1 : 0);
}

$pdo = revocation_pdo();
$version = (string) $pdo->query('SELECT VERSION()')->fetchColumn();
echo "\n== A revogação no banco, no MySQL {$version} ==\n";
$pdo->exec('DROP TABLE IF EXISTS spike_revocation_audit');
$pdo->exec('DROP TABLE IF EXISTS spike_revocable_certificates');
foreach (array_filter(array_map('trim', explode(';', (string) preg_replace('/^--.*$/m', '', (string) file_get_contents("{$root}/migrations/mysql/001_create_spike_revocable_certificates.sql"))))) as $sql) {
    $pdo->exec($sql);
}
$store = new CertificateStore($pdo);
$ana = $store->issue(1000, 'Ana Lima', 'curso-a', 'Curso de exemplo A', 'Escola Aurora (fictícia)', 'ana@exemplo.test');
check($ana['revoked_at'] === null && $ana['revoked_reason'] === null, 'o certificado nasce válido (as duas colunas nulas)');
check($store->revoke($ana, 'chargeback', '  Estorno no cartão.  ', 'demo:tenant_admin') === true, 'revogar grava');
$again = $store->byCode((string) $ana['code']);
check($again['revoked_at'] !== null && $again['revoked_reason'] === 'chargeback', 'a revogação fica na linha: a data em UTC e o motivo');
check($store->revoke($ana, 'academic_fraud', null, 'demo:tenant_admin') === false && $store->byCode((string) $ana['code'])['revoked_reason'] === 'chargeback', 'a corrida: o segundo pedido de revogar não grava (o UPDATE condicional), e o motivo do primeiro fica');
check($store->unrevoke($again, 'demo:tenant_admin') === true && $store->byCode((string) $ana['code'])['revoked_at'] === null, 'desfazer limpa as duas colunas');
check($store->unrevoke($again, 'demo:tenant_admin') === false, 'desfazer duas vezes: o segundo não grava');
$audit = $store->audit((int) $ana['id']);
check(count($audit) === 2 && $audit[0]['action'] === 'revoked' && $audit[0]['reason'] === 'chargeback' && $audit[0]['note'] === 'Estorno no cartão.' && $audit[1]['action'] === 'unrevoked' && $audit[1]['reason'] === null, 'a auditoria: a revogação (com o motivo e a nota, sem os espaços) e o desfazer, na ordem, sem linha a mais da corrida');
$bruno = $store->issue(1000, 'Bruno Souza', 'curso-b', 'Curso de exemplo B', 'Escola Aurora (fictícia)', 'bruno@exemplo.test');
$store->issue(2000, 'Outra Pessoa', 'curso-a', 'Curso de exemplo A', 'Outra escola', 'outra@exemplo.test');
$names = static fn (array $l): array => array_map(static fn (array $c): string => (string) $c['student_name'], $l);
check($names($store->list(1000)) === ['Bruno Souza', 'Ana Lima'] && $names($store->list(1000, 'bruno')) === ['Bruno Souza'] && $names($store->list(1000, strtolower(implode('-', str_split((string) $ana['code'], 5))))) === ['Ana Lima'] && $names($store->list(1000, '', 'curso-b')) === ['Bruno Souza'], 'a lista: só a instituição, a busca pelo nome ou pelo código (com hífens e minúsculas) e o filtro por curso');
check($store->list(1000, '%') === [] && $store->list(1000, '_') === [], 'a busca trata % e _ como letras, não como curinga');

// A demo sorteia a instituição entre 1000 e 65000: as linhas acima não podem cair na lista dela.
$pdo->exec('DELETE FROM spike_revocation_audit');
$pdo->exec('DELETE FROM spike_revocable_certificates');

echo "\n== Os endpoints de verdade (php -S) ==\n";
$port = 18000 + random_int(0, 999);
$env = sprintf('SPIKE_MYSQL_HOST=%s SPIKE_MYSQL_PORT=%s SPIKE_MYSQL_DB=%s SPIKE_MYSQL_USER=%s SPIKE_MYSQL_PASS=%s', ...array_map(static fn ($k) => escapeshellarg((string) getenv($k)), ['SPIKE_MYSQL_HOST', 'SPIKE_MYSQL_PORT', 'SPIKE_MYSQL_DB', 'SPIKE_MYSQL_USER', 'SPIKE_MYSQL_PASS']));
$server = proc_open("{$env} exec " . escapeshellarg(PHP_BINARY) . " -S 127.0.0.1:{$port} -t " . escapeshellarg("{$root}/public"), [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
    usleep(100000);
}
$http = static function (string $method, string $path, ?array $json, string &$cookie) use ($port): array {
    $ch = curl_init("http://127.0.0.1:{$port}/{$path}");
    $headers = ['Content-Type: application/json'];
    if ($cookie !== '') {
        $headers[] = "Cookie: {$cookie}";
    }
    curl_setopt_array($ch, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_HTTPHEADER => $headers] + ($json !== null ? [CURLOPT_POSTFIELDS => json_encode($json)] : []));
    $raw = (string) curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $size = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    curl_close($ch);
    $head = substr($raw, 0, $size);
    if (preg_match('/Set-Cookie: (spike_revocation=[^;]+)/i', $head, $m)) {
        $cookie = $m[1];
    }
    $body = substr($raw, $size);
    return [$code, json_decode($body, true), $head, $body];
};
try {
    $none = '';
    check($http('GET', 'admin.php', null, $none)[0] === 401, 'sem sessão, o admin responde 401');
    $me = '';
    $http('POST', 'admin.php', ['action' => 'start'], $me);
    [$c, $state] = $http('GET', 'admin.php', null, $me);
    $certs = $state['data']['certificates'] ?? [];
    check($c === 200 && count($certs) === 3 && $state['data']['role'] === 'tenant_admin' && $state['data']['reasons'] === RevocationRules::REASONS, 'a demo começa com três certificados, como master, e os três motivos');
    $carla = $certs[0];
    $code = str_replace('-', '', (string) $carla['code']);
    [$c, , $head, $html] = $http('GET', "verify.php?code={$code}", null, $none);
    check($c === 200 && str_contains($html, '✓ Certificado verificado') && stripos($head, 'Cache-Control: no-cache') !== false && stripos($head, 'X-Robots-Tag: noindex') !== false, 'a página pública do válido: "verificado", sem cache e fora dos buscadores');

    check($http('POST', 'admin.php', ['action' => 'revoke', 'code' => $carla['code'], 'reason' => 'nonpayment'], $me)[1]['error']['code'] === 'REASON_INVALID', 'Gherkin "Nunca por inadimplência": o motivo é recusado (422)');
    $http('POST', 'admin.php', ['action' => 'role', 'role' => 'tutor'], $me);
    [$c, $r] = $http('POST', 'admin.php', ['action' => 'revoke', 'code' => $carla['code'], 'reason' => 'chargeback'], $me);
    check($c === 403 && $r['error']['code'] === 'FORBIDDEN', 'o tutor não revoga (403)');
    check($http('GET', "admin.php?audit={$code}", null, $me)[0] === 403, 'o tutor não vê a auditoria');
    $http('POST', 'admin.php', ['action' => 'role', 'role' => 'tenant_admin'], $me);

    [$c, $r] = $http('POST', 'admin.php', ['action' => 'revoke', 'code' => $carla['code'], 'reason' => 'academic_fraud', 'note' => 'Plágio confirmado.'], $me);
    check($c === 200 && ($r['data']['certificate']['revokedReason'] ?? '') === 'academic_fraud' && ($r['data']['certificate']['student'] ?? null) === ['status' => 'revoked', 'revokedOn' => gmdate('Y-m-d'), 'share' => false], 'Gherkin "Revogar por fraude": o master revoga; o admin vê o motivo, e a vista do aluno é "revogado em <hoje>", sem o motivo e sem o link');
    [$c, , , $html] = $http('GET', "verify.php?code={$code}", null, $none);
    check($c === 200 && str_contains($html, '✗ Certificado revogado em ' . gmdate('d/m/Y')) && !str_contains($html, 'verificado') && !str_contains($html, 'Imprimir'), 'Gherkin "A verificação diz a verdade na hora": a página pública diz "revogado em <data>" na mesma hora, sem o "verificado" e sem o imprimir');
    check(!preg_match('/fraud|fraude|Plágio|academic|chargeback|estorno/i', $html), 'a página pública nunca mostra o motivo nem a nota');
    [$c, $ob, , $obRaw] = $http('GET', "ob.php?type=assertion&code={$code}", null, $none);
    check($c === 200 && ($ob['revoked'] ?? null) === true && ($ob['revocationReason'] ?? '') === OpenBadges::PUBLIC_REASON && !preg_match('/fraud|fraude|Plágio/i', $obRaw), 'o Open Badges responde "revoked": true, com o texto fixo e sem o motivo');
    [$c, $r] = $http('POST', 'admin.php', ['action' => 'revoke', 'code' => $carla['code'], 'reason' => 'chargeback'], $me);
    check($c === 409 && $r['error']['code'] === 'ALREADY_REVOKED', 'revogar de novo: 409 ALREADY_REVOKED');

    $other = '';
    $http('POST', 'admin.php', ['action' => 'start'], $other);
    [$c, $r] = $http('POST', 'admin.php', ['action' => 'unrevoke', 'code' => $carla['code']], $other);
    check($c === 404 && $r['error']['code'] === 'CERTIFICATE_NOT_FOUND' && $http('GET', "admin.php?audit={$code}", null, $other)[0] === 404, 'o master de outra instituição nem acha o certificado (404, como se não existisse)');

    [$c, $r] = $http('POST', 'admin.php', ['action' => 'unrevoke', 'code' => $carla['code']], $me);
    // array_key_exists, e não o ??: o null do revokedAt é a resposta certa, e o ?? o trataria como ausente.
    check($c === 200 && array_key_exists('revokedAt', $r['data']['certificate'] ?? []) && $r['data']['certificate']['revokedAt'] === null && $r['data']['certificate']['revokedReason'] === null && $r['data']['certificate']['student'] === ['status' => 'valid', 'share' => true], 'o master desfaz a revogação: as duas colunas limpas e o link de compartilhar de volta');
    [, , , $html] = $http('GET', "verify.php?code={$code}", null, $none);
    [, $ob] = $http('GET', "ob.php?type=assertion&code={$code}", null, $none);
    check(str_contains($html, '✓ Certificado verificado') && !isset($ob['revoked']), 'desfeita, a página pública e o Open Badges voltam a "verificado" na hora');
    [$c, $audit] = $http('GET', "admin.php?audit={$code}", null, $me);
    $a = $audit['data']['audit'] ?? [];
    check($c === 200 && count($a) === 2 && $a[0]['action'] === 'revoked' && $a[0]['reason'] === 'academic_fraud' && $a[0]['note'] === 'Plágio confirmado.' && $a[0]['actor'] === 'demo:tenant_admin' && $a[1]['action'] === 'unrevoked', 'a auditoria guarda a revogação (o motivo, a nota e quem) e o desfazer');
    check($http('POST', 'admin.php', ['action' => 'unrevoke', 'code' => $carla['code']], $me)[1]['error']['code'] === 'NOT_REVOKED', 'desfazer o válido: NOT_REVOKED');

    [$c, , , $nf] = $http('GET', 'verify.php?code=ZZZZZZZZZZZZZZZZZZZZ', null, $none);
    check($c === 404 && str_contains($nf, 'não encontrado') && $http('GET', 'verify.php?code=%3Cscript%3E', null, $none)[0] === 404, 'um código que não existe (ou fora do formato): 404');
    [$c, $found] = $http('GET', 'admin.php?q=' . rawurlencode('lima'), null, $me);
    check($c === 200 && array_column($found['data']['certificates'], 'studentName') === ['Ana Lima'], 'a busca da lista pelo nome, pelo admin (o alfabeto do código não tem L nem I, então "lima" só acha o nome)');
    check($http('POST', 'admin.php', ['action' => 'issue', 'name' => '<script>', 'course' => 'curso-a'], $me)[0] === 400 && $http('POST', 'admin.php', ['action' => 'issue', 'name' => 'Davi', 'course' => 'outro'], $me)[0] === 400, 'emitir com HTML no nome ou num curso que não existe: 400');
} finally {
    proc_terminate($server);
}

echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
exit($failed ? 1 : 0);
