<?php
declare(strict_types=1);

// Prova o spike da US103: os planos B2B, o revshare por faixas pelo split, a cota de alunos ativos e o contrato sob
// medida.
// - Sem rede: as regras (os mesmos casos de cases/ que o TypeScript roda), as propriedades do catálogo, a venda de
//   teste com o FakeGateway da venda avulsa e a API da demo pelo servidor embutido do PHP.
// - Com o MySQL (REVSHARE_MYSQL_TARGETS e SPIKE_MYSQL_ROOT_PASS): a contagem dos alunos ativos em dois bancos de
//   instituição, a matrícula com a trava e o tempo da contagem com muitos alunos, em cada servidor da lista (no CI, o
//   8.4 e o 5.7).
// - Com ASAAS_SANDBOX_API_KEY no ambiente (só o CI, pelo segredo do repositório): as cobranças de verdade no sandbox,
//   com o split em duas faixas e sem split no Pro. A saída deste script vai para a página pública do item: ela nunca
//   mostra a chave nem um identificador.
// ATENÇÃO: o script apaga e recria os bancos spike_revshare_a e spike_revshare_b. Use um MySQL de teste.

require_once dirname(__DIR__) . '/php/bootstrap.php';
// O cliente das assinaturas é o da US101 (dependsOn do labs.json).
require_once dirname(__DIR__, 2) . '/spike-asaas-subscriptions/php/bootstrap.php';

use Spike\Revshare\Demo;
use Spike\Revshare\MauCounter;
use Spike\Revshare\Rules as R;
use Spike\Sales\AsaasGateway;
use Spike\Sales\FakeGateway;
use Spike\Sales\GatewayError;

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

$catalog = R::catalog();

/** O resultado da regra para o caso, no mesmo formato do "expect" (o mesmo switch do src/revshare.test.ts). */
function run_case(array $c, array $catalog): array
{
    return match ($c['action']) {
        'terms' => R::terms($c['institution'], $c['today'], $c['previousRevenueCents'], $catalog),
        'contract' => ['problem' => R::contractProblem($c['contract'])],
        'split' => ['split' => R::split($c['cents'], $c['bp'])],
        'splitPercent' => ['percent' => R::splitPercent($c['bp'])],
        'formatPercent' => ['text' => R::formatPercent($c['bp'])],
        'formatBrl' => ['text' => R::formatBrl($c['cents'])],
        'sale' => ['problem' => R::saleProblem($c['cents'])],
        'quota' => ['quota' => R::quotaState($c['mau'], $c['mauQuota'])],
        'enroll' => ['problem' => R::enrollProblem($c['mau'], $c['mauQuota'], $c['alreadyStudent'])],
        'invoice' => (static function () use ($c, $catalog): array {
            $t = R::terms($c['institution'], $c['today'], $c['previousRevenueCents'], $catalog);
            return ['problem' => $t['problem'], 'invoice' => $t['terms'] === null ? null : R::invoice($t['terms'], $c['salesCents'])];
        })(),
        'previousMonth' => ['month' => R::previousMonth($c['date'])],
        'monthRange' => ['range' => R::monthRange($c['month'])],
        'isDate' => ['valid' => R::isDate($c['value'])],
        'catalog' => ['problem' => R::catalogProblem($c['catalog'])],
        'limit' => ['problem' => R::limitProblem($c['inSession'], $c['today'])],
    };
}

echo "== As regras, sem rede (os casos de cases/, os mesmos do TypeScript) ==\n";
$files = glob("{$root}/cases/*.json") ?: [];
foreach ($files as $file) {
    $c = json_decode((string) file_get_contents($file), true);
    check(run_case($c, $catalog) === $c['expect'], basename($file) . ': ' . $c['description']);
}
check(count($files) >= 50, 'há ao menos 50 casos compartilhados (' . count($files) . ')');
$boundary = true;
foreach ($catalog['plans'] as $p) {
    if (array_key_exists('custom', $p)) {
        continue;
    }
    foreach ($p['tiers'] as $i => $tier) {
        if ($tier['upToCents'] !== null) {
            $boundary = $boundary && R::tierFor($p['tiers'], $tier['upToCents'])['index'] === $i && R::tierFor($p['tiers'], $tier['upToCents'] + 1)['index'] === $i + 1;
        }
    }
}
check($boundary, 'a faixa muda só na virada do teto, centavo a centavo (como no TypeScript)');
$published = ['free' => [1200, 1500], 'growth' => [500, 800], 'pro' => [0, 0]];
$inRange = true;
foreach ($published as $id => [$min, $max]) {
    $bps = array_column($catalog['plans'][$id]['tiers'], 'bp');
    $inRange = $inRange && min($bps) === $min && max($bps) === $max && $bps[0] === $max && $bps[count($bps) - 1] === $min;
}
check($inRange, 'as faixas ficam dentro do que a página de planos do PMLife publica, da mais alta para a mais baixa');
$sums = true;
for ($cents = R::MIN_SALE_CENTS; $cents <= 20_000; $cents += 37) {
    foreach ([0, 1, 650, 1350, 1500, 3000] as $bp) {
        $sp = R::split($cents, $bp);
        $sums = $sums && $sp['pmlifeCents'] + $sp['institutionCents'] === $cents && $sp['pmlifeCents'] >= 0;
    }
}
check($sums, 'a soma das partes do split é sempre a venda');
$apiSource = (string) file_get_contents("{$root}/public/api.php");
check(preg_match('/\$fail\(50[24]\b/', $apiSource) === 0, 'a API nunca responde 502 nem 504 (o Cloudflare troca essas respostas pela página dele)');

echo "\n== A venda de teste com o gateway falso (o mesmo código da demo no sandbox) ==\n";
$fake = new FakeGateway();
$r15 = Demo::sandboxSale($fake, FakeGateway::PMLIFE_KEY, 10000, 1500, 'spike-revshare-fake-1');
check($r15['percentSent'] === '15.00' && $r15['splits'] === 1 && $r15['confirmed'] && $r15['matches'] && $r15['base'] === 'net' && $r15['splitCents'] === intdiv((10000 - FakeGateway::FEE_CENTS) * 1500, 10_000), 'a cobrança sai com "15.00" no split, e o valor devolvido confere com 15% do líquido');
$r12 = Demo::sandboxSale($fake, FakeGateway::PMLIFE_KEY, 10000, 1200, 'spike-revshare-fake-2');
check($r12['matches'] && $r12['splitCents'] < $r15['splitCents'], 'a mesma venda na faixa de 12% manda menos ao PMLife');
$r0 = Demo::sandboxSale($fake, FakeGateway::PMLIFE_KEY, 10000, 0, 'spike-revshare-fake-3');
check($r0['percentSent'] === '0.00' && $r0['splits'] === 0 && $r0['matches'] && !$r0['confirmed'], 'no Pro (0%), a cobrança vai sem split nenhum');
check(!str_contains((string) json_encode([$r15, $r12, $r0]), 'fake_') && !str_contains((string) json_encode([$r15, $r12, $r0]), 'pay_'), 'o resultado não traz a chave nem o id da cobrança');

echo "\n== A API da demo pelo servidor embutido do PHP (sem o sandbox) ==\n";
$port = 18000 + random_int(0, 999);
$home = sys_get_temp_dir() . '/spike-revshare-home-' . bin2hex(random_bytes(4));
mkdir($home, 0700);
$proc = proc_open([PHP_BINARY, '-S', "127.0.0.1:{$port}", '-t', "{$root}/public"], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes, null, ['HOME' => $home, 'PATH' => (string) getenv('PATH')]);
$cookie = '';
$http = static function (string $method, ?array $body = null) use ($port, &$cookie): array {
    $h = "Content-Type: application/json\r\n" . ($cookie !== '' ? "Cookie: {$cookie}\r\n" : '');
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => $h, 'content' => $body === null ? '' : (string) json_encode($body), 'ignore_errors' => true, 'timeout' => 10]]);
    $raw = (string) @file_get_contents("http://127.0.0.1:{$port}/api.php", false, $ctx);
    $lines = function_exists('http_get_last_response_headers') ? (http_get_last_response_headers() ?? []) : ($http_response_header ?? []);
    $code = preg_match('#^HTTP/\S+ (\d{3})#', (string) ($lines[0] ?? ''), $m) === 1 ? (int) $m[1] : 0;
    $head = implode("\r\n", $lines);
    if (preg_match('/Set-Cookie: (SPIKEREVSHARE=[^;]+)/i', $head, $m)) {
        $cookie = $m[1];
    }
    return ['code' => $code, 'headers' => $head, 'json' => json_decode($raw, true)];
};
$up = false;
for ($i = 0; $i < 50 && !$up; $i++) {
    usleep(100_000);
    $up = @fsockopen('127.0.0.1', $port) !== false;
}
if (!$up) {
    check(false, 'o servidor embutido do PHP subiu');
} else {
    $v = $http('GET');
    $s = $v['json']['state'] ?? [];
    check($v['code'] === 200 && ($s['mode'] ?? null) === 'offline' && ($s['terms']['percent'] ?? null) === '15%' && ($s['quota']['state'] ?? null) === 'ok' && stripos($v['headers'], 'cache-control: no-store') !== false, 'sem a chave, a demo abre no modo calculado: o Free, 15% e a cota normal, com no-store');
    $m = $http('POST', ['action' => 'month', 'previousRevenueCents' => 500001, 'mau' => 55]);
    check(($m['json']['state']['terms']['percent'] ?? null) === '13,5%' && ($m['json']['state']['quota']['state'] ?? null) === 'locked', 'R$ 5.000,01 no mês anterior leva à faixa de 13,5%; 55 ativos de 50 travam');
    $e = $http('POST', ['action' => 'enroll', 'existing' => false]);
    $e2 = $http('POST', ['action' => 'enroll', 'existing' => true]);
    check($e['code'] === 409 && ($e['json']['error']['code'] ?? null) === 'MAU_QUOTA_REACHED' && $e2['code'] === 200 && ($e2['json']['state']['mau'] ?? null) === 55, 'com a trava, o aluno novo é recusado (409), e quem já estuda entra sem mudar a contagem');
    $bad = $http('POST', ['action' => 'contract', 'monthlyFeeCents' => 150000, 'revshareBp' => 300, 'mauQuota' => null, 'start' => '2027-06-01', 'end' => '2027-05-01']);
    $today = gmdate('Y-m-d');
    $ok = $http('POST', ['action' => 'contract', 'monthlyFeeCents' => 150000, 'revshareBp' => 300, 'mauQuota' => null, 'start' => $today, 'end' => '']);
    $os = $ok['json']['state'] ?? [];
    check($bad['code'] === 422 && ($bad['json']['error']['code'] ?? null) === 'END_BEFORE_START' && ($os['terms']['source'] ?? null) === 'contract' && ($os['terms']['percent'] ?? null) === '3%' && ($os['quota']['state'] ?? null) === 'none' && count($os['audit'] ?? []) === 1, 'o contrato errado é recusado sem auditoria; o certo vale sobre o plano (3%, sem cota) e entra na auditoria');
    $sale = $http('POST', ['action' => 'sale', 'cents' => 10000]);
    check(($sale['json']['state']['invoice']['revshare'] ?? null) === 'R$ 3,00' && ($sale['json']['state']['invoice']['total'] ?? null) === 'R$ 1.503,00' && ($sale['json']['data'] ?? null) === [], 'a venda de R$ 100,00 entra na fatura de referência (R$ 1.500,00 + 3%), sem ir ao Asaas');
    $end = $http('POST', ['action' => 'endContract']);
    $corp = $http('POST', ['action' => 'plan', 'plan' => 'corporate']);
    $sell = $http('POST', ['action' => 'sale', 'cents' => 10000]);
    check(($end['json']['state']['terms']['source'] ?? null) === 'plan' && ($corp['json']['state']['problem'] ?? null) === 'CONTRACT_REQUIRED' && $sell['code'] === 409 && count($corp['json']['state']['audit'] ?? []) === 3, 'encerrado o contrato, vale o plano; o Corporativo sem contrato não vende (409), e cada mudança ficou na auditoria');
    $small = $http('POST', ['action' => 'sale', 'cents' => 499]);
    $put = $http('PUT');
    $notJson = $http('POST', null);
    check($small['code'] === 422 && ($small['json']['error']['code'] ?? null) === 'SALE_VALUE_INVALID' && $put['code'] === 405 && $notJson['code'] === 400, 'a venda abaixo de R$ 5,00 (422), o PUT (405) e o POST sem JSON (400) são recusados');
    proc_terminate($proc);
}
@rmdir($home);

echo "\n== A contagem dos alunos ativos no MySQL ==\n";
$targets = trim((string) getenv('REVSHARE_MYSQL_TARGETS'));
if ($targets === '' || getenv('SPIKE_MYSQL_ROOT_PASS') === false) {
    echo "⚠️  Sem REVSHARE_MYSQL_TARGETS e SPIKE_MYSQL_ROOT_PASS: o MySQL não foi testado.\n";
} else {
    foreach (preg_split('/\s+/', $targets) as $target) {
        [$host, $port] = explode(':', $target) + [1 => '3306'];
        $pdo = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $host, (int) $port), (string) (getenv('SPIKE_MYSQL_ROOT_USER') ?: 'root'), (string) getenv('SPIKE_MYSQL_ROOT_PASS'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]);
        $version = (string) $pdo->query('SELECT VERSION()')->fetchColumn();
        $label = 'MySQL ' . implode('.', array_slice(explode('.', $version), 0, 2));
        $migration = (string) file_get_contents("{$root}/migrations/mysql/001_create_spike_revshare_tenant.sql");
        foreach (['spike_revshare_a', 'spike_revshare_b'] as $db) {
            $pdo->exec("DROP DATABASE IF EXISTS `{$db}`");
            $pdo->exec("CREATE DATABASE `{$db}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
            $pdo->exec("USE `{$db}`");
            $pdo->exec($migration);
            $pdo->exec($migration); // a migration roda de novo sem erro
        }
        $pdo->exec('USE `spike_revshare_a`');
        // A escola A (tenant 1), no mês 2027-01. Contam: 1 (progresso), 2 (só a entrada), 3 (os dois, várias vezes) e
        // 8 (progresso no último segundo do mês). Não contam: 4 (equipe), 5 (anonimizado), 6 (só no mês anterior),
        // 7 (matrícula encerrada), 9 (no 1º segundo do mês seguinte), 10 (matrícula só pendente) e a linha perdida do
        // tenant 2 neste banco.
        $people = [[1, 0, 0], [2, 0, 0], [3, 0, 0], [4, 1, 0], [5, 0, 1], [6, 0, 0], [7, 0, 0], [8, 0, 0], [9, 0, 0], [10, 0, 0]];
        $ins = $pdo->prepare('INSERT INTO spike_rs_people (tenant_id, id, staff, anonymized) VALUES (1, ?, ?, ?)');
        foreach ($people as $p) {
            $ins->execute($p);
        }
        $en = $pdo->prepare("INSERT INTO spike_rs_enrollments (tenant_id, person_id, course, status) VALUES (1, ?, 'dev-a-pm', ?)");
        foreach ([1 => 'active', 2 => 'active', 3 => 'active', 4 => 'active', 5 => 'active', 6 => 'active', 7 => 'ended', 8 => 'active', 9 => 'active', 10 => 'pending'] as $id => $st) {
            $en->execute([$id, $st]);
        }
        $pr = $pdo->prepare('INSERT INTO spike_rs_progress (tenant_id, person_id, at) VALUES (?, ?, ?)');
        foreach ([[1, 1, '2027-01-10 12:00:00'], [1, 3, '2027-01-02 08:00:00'], [1, 3, '2027-01-20 08:00:00'], [1, 4, '2027-01-05 09:00:00'], [1, 6, '2026-12-31 23:59:59'], [1, 7, '2027-01-15 10:00:00'], [1, 8, '2027-01-31 23:59:59'], [1, 9, '2027-02-01 00:00:00'], [1, 10, '2027-01-11 10:00:00'], [2, 1, '2027-01-12 10:00:00']] as $row) {
            $pr->execute($row);
        }
        $vi = $pdo->prepare('INSERT IGNORE INTO spike_rs_visits (tenant_id, day, person_id) VALUES (1, ?, ?)');
        foreach ([['2027-01-03', 2], ['2027-01-03', 2], ['2027-01-04', 3], ['2027-01-07', 5]] as $row) {
            $vi->execute($row);
        }
        $a = new MauCounter($pdo, 'spike_revshare_a');
        $first = $a->count(1, '2027-01');
        check($first === 4 && $a->count(1, '2027-01') === 4, "{$label}: a escola A tem 4 alunos ativos em janeiro (o progresso ou a entrada, uma vez cada, sem a equipe, o anonimizado, a matrícula encerrada ou pendente e os dias fora do mês); contar de novo dá o mesmo");
        check($a->count(1, '2026-12') === 1 && $a->count(1, '2027-02') === 1, "{$label}: dezembro e fevereiro contam só quem estudou naqueles meses");
        check((int) $pdo->query('SELECT COUNT(*) FROM spike_rs_visits WHERE person_id = 2')->fetchColumn() === 1, "{$label}: a entrada repetida no mesmo dia fica uma linha só");
        $pdo->exec('USE `spike_revshare_b`');
        $pdo->exec("INSERT INTO spike_rs_people (tenant_id, id, staff, anonymized) VALUES (2, 1, 0, 0), (2, 2, 0, 0), (2, 3, 0, 0)");
        $pdo->exec("INSERT INTO spike_rs_enrollments (tenant_id, person_id, course, status) VALUES (2, 1, 'ingles', 'active'), (2, 2, 'ingles', 'active')");
        $pdo->exec("INSERT INTO spike_rs_progress (tenant_id, person_id, at) VALUES (2, 1, '2027-01-09 10:00:00'), (2, 2, '2027-01-09 11:00:00'), (2, 3, '2027-01-09 12:00:00')");
        $b = new MauCounter($pdo, 'spike_revshare_b');
        check($b->count(2, '2027-01') === 2 && $a->count(2, '2027-01') === 0, "{$label}: a escola B conta os 2 dela no banco dela, e o tenant 2 perdido no banco A não conta em lugar nenhum");
        // A trava: a escola A com a cota 4 (limite da folga 4): o novo é recusado; quem já estuda entra em outro curso.
        $pdo->exec('USE `spike_revshare_a`');
        $pdo->exec('INSERT INTO spike_rs_people (tenant_id, id, staff, anonymized) VALUES (1, 11, 0, 0)');
        check($a->enroll(1, 11, 'dev-a-pm', '2027-01', 4) === 'MAU_QUOTA_REACHED' && !$a->isStudent(1, 11), "{$label}: com 4 ativos e a cota 4 (a folga arredonda para 4), o aluno novo é recusado e nada é gravado");
        check($a->enroll(1, 1, 'sql', '2027-01', 4) === null && $a->isStudent(1, 1) && $a->count(1, '2027-01') === 4, "{$label}: quem já estuda entra em outro curso, e a contagem não muda");
        check($a->enroll(1, 11, 'dev-a-pm', '2027-01', 50) === null && $a->isStudent(1, 11) && $a->enroll(1, 99, 'x', '2027-01', 50) === 'PERSON_NOT_FOUND', "{$label}: com folga na cota, o aluno novo entra; a pessoa que não existe é recusada");
        // O tempo: 5.000 alunos, 60.000 progressos e 30.000 entradas no banco B, em dois meses.
        $pdo->exec('USE `spike_revshare_b`');
        $pdo->beginTransaction();
        $values = [];
        for ($i = 100; $i < 5100; $i++) {
            $values[] = "(2, {$i}, " . ($i % 50 === 0 ? 1 : 0) . ', ' . ($i % 97 === 0 ? 1 : 0) . ')';
        }
        $pdo->exec('INSERT INTO spike_rs_people (tenant_id, id, staff, anonymized) VALUES ' . implode(',', $values));
        $values = [];
        for ($i = 100; $i < 5100; $i++) {
            $values[] = "(2, {$i}, 'curso', '" . ($i % 10 === 0 ? 'ended' : 'active') . "')";
        }
        $pdo->exec('INSERT INTO spike_rs_enrollments (tenant_id, person_id, course, status) VALUES ' . implode(',', $values));
        for ($chunk = 0; $chunk < 6; $chunk++) {
            $values = [];
            for ($j = 0; $j < 10000; $j++) {
                $n = $chunk * 10000 + $j;
                $person = 100 + ($n * 7919) % 5000;
                $day = 1 + $n % 28;
                $month = $n % 3 === 0 ? '2026-12' : '2027-01';
                $values[] = sprintf("(2, %d, '%s-%02d %02d:%02d:00')", $person, $month, $day, $n % 24, $n % 60);
            }
            $pdo->exec('INSERT INTO spike_rs_progress (tenant_id, person_id, at) VALUES ' . implode(',', $values));
        }
        for ($chunk = 0; $chunk < 3; $chunk++) {
            $values = [];
            for ($j = 0; $j < 10000; $j++) {
                $n = $chunk * 10000 + $j;
                $values[] = sprintf("(2, '2027-01-%02d', %d)", 1 + $n % 28, 100 + ($n * 104729) % 5000);
            }
            $pdo->exec('INSERT IGNORE INTO spike_rs_visits (tenant_id, day, person_id) VALUES ' . implode(',', $values));
        }
        $pdo->commit();
        $pdo->query('ANALYZE TABLE spike_rs_progress, spike_rs_visits, spike_rs_people, spike_rs_enrollments')->fetchAll();
        $times = [];
        $counts = [];
        for ($i = 0; $i < 5; $i++) {
            $t0 = hrtime(true);
            $counts[] = $b->count(2, '2027-01');
            $times[] = (hrtime(true) - $t0) / 1e6;
        }
        sort($times);
        $expected = (int) $pdo->query("SELECT COUNT(*) FROM spike_rs_people p WHERE p.tenant_id = 2 AND p.staff = 0 AND p.anonymized = 0 AND EXISTS (SELECT 1 FROM spike_rs_enrollments e WHERE e.tenant_id = 2 AND e.person_id = p.id AND e.status = 'active') AND (EXISTS (SELECT 1 FROM spike_rs_progress r WHERE r.tenant_id = 2 AND r.person_id = p.id AND r.at >= '2027-01-01' AND r.at < '2027-02-01') OR EXISTS (SELECT 1 FROM spike_rs_visits v WHERE v.tenant_id = 2 AND v.person_id = p.id AND v.day >= '2027-01-01' AND v.day < '2027-02-01'))")->fetchColumn();
        check(count(array_unique($counts)) === 1 && $counts[0] === $expected && $expected > 1000, sprintf('%s: com 5.000 alunos, 60.000 progressos e 30.000 entradas, a contagem (%d) confere com a consulta direta e sai igual 5 vezes, na mediana de %.1f ms', $label, $expected, $times[2]));
        foreach (['spike_revshare_a', 'spike_revshare_b'] as $db) {
            $pdo->exec("DROP DATABASE IF EXISTS `{$db}`");
        }
    }
}

echo "\n== As cobranças de verdade no sandbox do Asaas ==\n";
$key = getenv('ASAAS_SANDBOX_API_KEY');
if (!is_string($key) || $key === '') {
    echo "⚠️  Sem ASAAS_SANDBOX_API_KEY: o sandbox não foi testado (só o CI tem a chave).\n";
} else {
    try {
        $gateway = new AsaasGateway();
        $inst = ['plan' => 'free', 'contract' => null];
        $jan = R::terms($inst, '2027-01-15', 400000, $catalog)['terms'];
        $feb = R::terms($inst, '2027-02-15', 3000000, $catalog)['terms'];
        $pro = R::terms(['plan' => 'pro', 'contract' => null], '2027-02-15', 3000000, $catalog)['terms'];
        $a = Demo::sandboxSale($gateway, $key, 10000, $jan['bp'], 'spike-revshare-ci-' . bin2hex(random_bytes(4)));
        check($jan['bp'] === 1500 && $a['percentSent'] === '15.00' && $a['splits'] === 1 && $a['matches'], sprintf('o mês com R$ 4.000,00 no anterior: a cobrança de R$ 100,00 foi com "15.00" no split, e o Asaas devolveu %s (%s)', $a['splitCents'] === null ? '—' : R::formatBrl($a['splitCents']), $a['base'] === 'net' ? '15% do líquido' : ($a['base'] === 'gross' ? '15% do bruto' : 'não confere')));
        $b = Demo::sandboxSale($gateway, $key, 10000, $feb['bp'], 'spike-revshare-ci-' . bin2hex(random_bytes(4)));
        check($feb['bp'] === 1200 && $b['percentSent'] === '12.00' && $b['splits'] === 1 && $b['matches'] && $b['splitCents'] < $a['splitCents'], sprintf('o mês seguinte com R$ 30.000,00 no anterior: a mesma venda foi com "12.00", e o Asaas devolveu %s, menos que no mês de 15%%', $b['splitCents'] === null ? '—' : R::formatBrl($b['splitCents'])));
        $c = Demo::sandboxSale($gateway, $key, 10000, $pro['bp'], 'spike-revshare-ci-' . bin2hex(random_bytes(4)));
        check($pro['bp'] === 0 && $c['splits'] === 0 && $c['matches'], 'no Pro (0%), a cobrança foi sem split, e o Asaas não devolveu split nenhum');
        echo 'ℹ️  A base do percentual no Asaas: ' . ($a['base'] === 'net' ? 'o valor líquido (o bruto menos a taxa do Asaas)' : ($a['base'] === 'gross' ? 'o valor bruto' : 'indefinida')) . ($a['confirmed'] ? '; o valor do split só veio depois do pagamento simulado.' : '; o valor do split já veio na criação da cobrança.') . "\n";
    } catch (GatewayError $e) {
        check(false, "o sandbox respondeu {$e->errorCode} (HTTP {$e->httpStatus})");
    }

    echo "\n== A troca do split numa assinatura que já existe ==\n";
    $subs = new Spike\Subs\AsaasGateway();
    $sub = null;
    $step = 'a subconta';
    try {
        $account = $subs->existingAccount($key) ?? $subs->createAccount($key, Spike\Sales\Demo::institutionAccount());
        $wallet = $account['walletId'];
        $splitOf = static function () use ($subs, $key, $wallet, &$sub): ?int {
            $mine = array_values(array_filter($subs->subscriptionSplit($key, (string) $sub), static fn (array $x): bool => $x['walletId'] === $wallet));
            return $mine[0]['bp'] ?? null;
        };
        $step = 'a criação com 15%';
        $customer = $subs->createCustomer($key, 'Comprador fictício (PMLife Labs)', Spike\Sales\Demo::randomCpf());
        $sub = $subs->createSubscription($key, $customer, 10000, 'MONTHLY', gmdate('Y-m-d', time() + 86400 * 3), null, 'US103 (spike): assinatura de teste', 'spike-revshare-ci-' . bin2hex(random_bytes(4)), $wallet, '15.00')['id'];
        $charges = $subs->subscriptionPayments($key, $sub);
        $chargeSplit = static function () use ($subs, $key, $wallet, $charges): ?int {
            foreach ($subs->payment($key, $charges[0]['id'])['split'] as $x) {
                if ($x['walletId'] === $wallet) {
                    return $x['cents'];
                }
            }
            return null;
        };
        $before = $chargeSplit();
        check($splitOf() === 1500 && count($charges) >= 1 && $before !== null, 'a assinatura nasce com 15% no split, e a 1ª cobrança também o leva');
        $step = 'a troca para 12%';
        $subs->updateSubscriptionSplit($key, $sub, $wallet, '12.00');
        check($splitOf() === 1200, 'a faixa mudou: a assinatura passa a 12%, sem cancelar nem criar outra');
        $pending = $chargeSplit();
        check($pending === $before, 'a cobrança que já existia continua com o percentual do mês em que nasceu');
        $step = 'a troca repetida';
        $subs->updateSubscriptionSplit($key, $sub, $wallet, '12.00');
        check(count($subs->subscriptionSplit($key, $sub)) === 1 && $splitOf() === 1200, 'repetir a troca não soma outro split (o Cron pode rodar de novo)');
        $step = 'a retirada do split';
        $subs->updateSubscriptionSplit($key, $sub, '', '0.00');
        check($splitOf() === null, 'a instituição foi para o Pro: a assinatura fica sem split');
        $step = 'a volta do split';
        $subs->updateSubscriptionSplit($key, $sub, $wallet, '13.50');
        check($splitOf() === 1350, 'de volta ao Free, a assinatura recebe o split outra vez, com 13,5%');
    } catch (Spike\Subs\GatewayError $e) {
        check(false, "o sandbox recusou ({$step}): {$e->getMessage()}");
    } finally {
        // Nada fica renovando no sandbox depois do CI.
        if ($sub !== null) {
            try {
                $subs->cancelSubscription($key, $sub);
            } catch (Spike\Subs\GatewayError) {
                echo "   ↳ a assinatura de teste não foi apagada no sandbox\n";
            }
        }
    }
}

echo "\n" . ($failed ? "❌ Falhou" : "✅ Tudo certo") . ": {$total} verificações.\n";
exit($failed ? 1 : 0);
