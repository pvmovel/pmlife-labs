<?php
declare(strict_types=1);

// A prova do painel de engajamento (US80) no PHP:
//   1. os casos de cases/ (os mesmos do TypeScript);
//   2. os dados sintéticos: a queda proposital, a ação fora das missões contando como ativo, a equipe e quem saiu de fora;
//   3. a resposta por papel (o autor sem a lista, o curso alheio 403, a turma de outro curso 400), sem e-mail;
//   4. com ENGAGE_MYSQL_* (o MySQL 5.7 da hospedagem, no CI): a migration idempotente, as consultas do produto dando o
//      mesmo painel que a memória, o EXPLAIN pelos índices, o tempo com 2.000 alunos e o endpoint de verdade (php -S).

require_once dirname(__DIR__) . '/php/Demo.php';

$total = 0;
$failed = false;
function check(bool $ok, string $msg): void
{
    global $total, $failed;
    $total++;
    echo ($ok ? '✅ ' : '❌ ') . $msg . "\n";
    if (!$ok) {
        $failed = true;
    }
}

// ------------------------------------------------------------------ 1. os casos
echo "-- Os casos de cases/ --\n";
$files = glob(dirname(__DIR__) . '/cases/*.json');
sort($files);
$expand = static function (array $groups): array {
    $id = 0;
    $out = [];
    foreach ($groups as $g) {
        for ($i = 1; $i <= $g['count']; $i++) {
            $out[] = ['id' => ++$id, 'name' => $g['name'] . ' ' . str_pad((string) $i, 2, '0', STR_PAD_LEFT), 'cohortId' => $g['cohortId'], 'status' => $g['status'], 'lastActivity' => $g['lastActivity'], 'completed' => $g['completed']];
        }
    }
    return $out;
};
$courseOf = static fn (array $c): array => ['id' => $c['id'], 'phases' => array_map(static fn (array $p): array => ['id' => $p['id'], 'missions' => array_map(static fn (string $m): array => ['id' => $m], $p['missions'])], $c['phases'])];
foreach ($files as $file) {
    $c = json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
    $name = basename($file);
    if ($c['kind'] === 'report') {
        $r = Engagement::report($courseOf($c['course']), $c['cohorts'], $expand($c['learners']), $c['now'], $c['cohortId'] ?? null);
        $ok = $r['summary'] === $c['expect']['summary']
            && array_map(static fn (array $f): array => [$f['completed'], $f['percent']], $r['funnel']) === $c['expect']['funnel']
            && $r['stop'] === $c['expect']['stop']
            && $r['cohorts'] === $c['expect']['cohorts']
            && (!isset($c['expect']['learners']) || array_map(static fn (array $l): array => [$l['name'], $l['phase'], $l['lastActivity']], $r['learners']) === $c['expect']['learners']);
    } elseif ($c['kind'] === 'percent') {
        $ok = array_reduce($c['pairs'], static fn (bool $acc, array $p): bool => $acc && Engagement::percent($p[0], $p[1]) === $p[2], true);
    } elseif ($c['kind'] === 'visibility') {
        $ok = array_reduce($c['checks'], static fn (bool $acc, array $k): bool => $acc && Engagement::visibility($k[0], $k[1]) === $k[2], true);
    } else {
        $ok = Engagement::csv($c['rows']) === $c['expect'];
    }
    check($ok, "{$name}: {$c['description']}");
}
check(count($files) === 19, 'são 19 casos, os mesmos do TypeScript');

// ------------------------------------------------------------------ 2. os dados sintéticos
echo "\n-- Os dados sintéticos --\n";
const NOW = '2026-12-25 12:00:00';
$content = Demo::content();
$course = static fn (string $id): array => array_values(array_filter($content['courses'], static fn (array $c): bool => $c['id'] === $id))[0];
$data = Synthetic::dataset($content, NOW);
$memory = new MemorySource($data);
$dados = Engagement::report($course('dados'), $memory->cohorts('dados'), $memory->learners('dados'), NOW);
$idiomas = Engagement::report($course('idiomas'), $memory->cohorts('idiomas'), $memory->learners('idiomas'), NOW);
check(Synthetic::dataset($content, NOW) === $data, 'determinístico: a mesma semente dá as mesmas linhas');
$moments = array_merge(array_column($data['completions'], 'completed_at'), array_column($data['quiz'], 'started_at'), array_column($data['chat'], 'created_at'));
check(max($moments) <= NOW . '.999' && max(array_column($data['flashcards'], 'reviewed_at')) <= (int) Engagement::momentSeconds(NOW) * 1000 + 999 && min($moments) >= '2026-11-01', 'toda ação fica no passado, nos últimos 45 dias');
check(($dados['stop']['phaseId'] ?? '') === 'estatistica' && ($dados['stop']['mission']['id'] ?? '') === 'e2', 'a queda proposital do "Análise de dados": a Estatística, na missão "Desvio padrão"');
check(($idiomas['stop']['phaseId'] ?? '') === 'reunioes' && ($idiomas['stop']['mission']['id'] ?? '') === 'r3', 'e a do "Inglês para o trabalho": as Reuniões, em "Resumir decisões"');
$sevenDaysAgo = gmdate('Y-m-d H:i:s', (int) Engagement::momentSeconds(NOW) - 7 * 86400);
$completedRecently = count(array_unique(array_column(array_filter($data['completions'], static fn (array $r): bool => $r['track_id'] === 'dados' && $r['user_id'] !== Synthetic::STAFF_ID && $r['completed_at'] >= $sevenDaysAgo), 'user_id')));
check($dados['summary']['active7'] > $completedRecently, "a ação fora das missões conta (o quiz, o flashcard e o chat): {$dados['summary']['active7']} ativos em 7 dias, {$completedRecently} com missão concluída");
$names = array_column($dados['learners'], 'name');
check(!in_array('Prof. Rui Mendes', $names, true) && !in_array(Synthetic::name(3), $names, true), 'a equipe matriculada e a pessoa desligada da instituição ficam de fora');
check($dados['summary']['pending'] > 0 && $dados['summary']['enrolled'] + $dados['summary']['pending'] < 40, "a matrícula pendente só conta como pendente ({$dados['summary']['enrolled']} matriculados, {$dados['summary']['pending']} pendentes)");
echo "   Análise de dados: {$dados['summary']['enrolled']} matriculados, {$dados['summary']['active7']} ativos em 7 dias, {$dados['summary']['active30']} em 30, a parada na {$dados['stop']['phaseId']} (−{$dados['stop']['dropPercent']}%)\n";

// ------------------------------------------------------------------ 3. a resposta por papel
echo "\n-- A resposta por papel --\n";
$panel = static fn (mixed $role, mixed $c = null, mixed $cohort = null): array => Demo::panel($memory, $content, $role, $c, $cohort, NOW);
[$s, $b] = $panel('master');
check($s === 200 && $b['data']['course']['id'] === 'dados' && count($b['data']['courses']) === 2 && $b['data']['report']['learners'] !== [], 'o master: os dois cursos e a lista por aluno');
[$s, $b] = $panel('author', 'idiomas');
check($s === 200 && $b['data']['visibility'] === 'aggregate' && $b['data']['report']['learners'] === [] && array_column($b['data']['courses'], 'id') === ['idiomas'], 'Gherkin "Autor vê só os cursos dele": a autora do Idiomas vê só ele, sem a lista por aluno');
check($panel('author', 'dados')[0] === 403 && $panel('author')[1]['data']['course']['id'] === 'idiomas', 'o curso de outro autor: 403; sem o curso, o primeiro que ela vê');
[$s, $b] = $panel('tutor', 'dados', '2');
check($s === 200 && $b['data']['cohortId'] === 2 && $b['data']['report']['learners'] !== [] && count($b['data']['report']['cohorts']) === 1, 'o tutor do curso: a turma B com a lista por aluno');
check($panel('tutor', 'idiomas')[0] === 403 && $panel('student')[0] === 403, 'o tutor no curso que não é dele e o aluno: 403');
check($panel('master', 'outro')[0] === 404 && $panel('master', 'dados', '3')[0] === 400 && $panel('master', 'dados', 'x')[0] === 400 && $panel(['master'])[0] === 400 && $panel('master', ['dados'])[0] === 400, 'o curso que não existe: 404; a turma de outro curso, fora do formato ou o parâmetro em lista: 400');
check(!str_contains((string) json_encode($panel('master')[1], JSON_UNESCAPED_UNICODE), '@'), 'nenhum e-mail na resposta');

// ------------------------------------------------------------------ 4. o MySQL
$host = getenv('ENGAGE_MYSQL_HOST');
if (!$host) {
    echo "\n⚠️  Sem ENGAGE_MYSQL_*: o MySQL não foi testado (o CI testa no 5.7).\n";
    echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
    exit($failed ? 1 : 0);
}
echo "\n-- O MySQL --\n";
$pdo = Demo::pdo((array) Demo::env());
$version = (string) $pdo->query('SELECT VERSION()')->fetchColumn();
echo "   MySQL {$version}\n";
Demo::migrate($pdo);
Demo::migrate($pdo);
check((int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'poc\\_engagement\\_%'")->fetchColumn() === 8, 'a migration cria as 8 tabelas e roda de novo sem erro');
Demo::seed($pdo, $data, NOW);
$mysql = new MysqlSource($pdo);
$same = true;
foreach (['dados', 'idiomas'] as $id) {
    foreach ([null, ...array_column($memory->cohorts($id), 'id')] as $cohortId) {
        $a = Engagement::report($course($id), $memory->cohorts($id), $memory->learners($id), NOW, $cohortId);
        $b = Engagement::report($course($id), $mysql->cohorts($id), $mysql->learners($id), NOW, $cohortId);
        $same = $same && $a === $b;
    }
}
check($same, 'as consultas do produto dão o mesmo painel que a memória, em cada curso e em cada turma');
$plain = static function (array $learners): array {
    foreach ($learners as &$l) {
        sort($l['completed']);
    }
    return $learners;
};
check($plain($mysql->learners('dados')) === $plain($memory->learners('dados')), 'e os mesmos alunos, com a última ação de cada fonte (o flashcard em milissegundos e o chat em DATETIME(3))');

$big = Synthetic::dataset($content, NOW, 2000);
$t0 = microtime(true);
Demo::seed($pdo, $big, NOW);
$seedMs = (int) round((microtime(true) - $t0) * 1000);
$rows = array_sum(array_map('count', $big));
$times = [];
for ($i = 0; $i < 3; $i++) {
    $t = microtime(true);
    $r = Engagement::report($course('dados'), $mysql->cohorts('dados'), $mysql->learners('dados'), NOW);
    $times[] = (microtime(true) - $t) * 1000;
}
$best = (int) round(min($times));
echo "   2.000 alunos no curso de 30 missões ({$rows} linhas, gravadas em {$seedMs} ms): o painel em {$best} ms (o melhor de 3)\n";
check($r['summary']['enrolled'] > 1500 && $best < 300, "o painel de 2.000 alunos sai em menos de 300 ms ({$best} ms)");
$explain = $pdo->prepare('EXPLAIN ' . MysqlSource::LEARNERS_SQL);
$explain->execute([Synthetic::TENANT, 'dados']);
$plan = $explain->fetchAll(PDO::FETCH_ASSOC);
$keys = array_map(static fn (array $r): string => "{$r['table']}:" . ($r['key'] ?? '—'), $plan);
echo '   EXPLAIN: ' . implode(', ', $keys) . "\n";
$keyed = array_filter($plan, static fn (array $r): bool => in_array($r['table'], ['p', 'q', 'a', 'f', 'c'], true) && ($r['key'] ?? null) !== null);
check(count($plan) === 6 && count($keyed) === 5, 'o EXPLAIN com 2.000 alunos: as pessoas e as 4 fontes da última ação, cada uma pelo índice que começa no aluno (as matrículas do curso podem ser lidas inteiras: são quase todas dele)');


echo "\n-- O endpoint (php -S) --\n";
$pdo->exec('DELETE FROM poc_engagement_meta');
$port = 18000 + random_int(0, 999);
$env = implode(' ', array_map(static fn (string $k): string => $k . '=' . escapeshellarg((string) getenv($k)), ['ENGAGE_MYSQL_HOST', 'ENGAGE_MYSQL_PORT', 'ENGAGE_MYSQL_DB', 'ENGAGE_MYSQL_USER', 'ENGAGE_MYSQL_PASS']));
$server = proc_open("exec env {$env} php -S 127.0.0.1:{$port} -t " . escapeshellarg(dirname(__DIR__) . '/public'), [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
$get = static function (string $query, string $method = 'GET') use ($port): array {
    $ctx = stream_context_create(['http' => ['method' => $method, 'ignore_errors' => true, 'timeout' => 20]]);
    $body = @file_get_contents("http://127.0.0.1:{$port}/api/engagement.php?{$query}", false, $ctx);
    $headers = $http_response_header ?? [];
    preg_match('/\s(\d{3})\s/', $headers[0] ?? '', $m);
    return [(int) ($m[1] ?? 0), json_decode((string) $body, true), implode("\n", $headers)];
};
for ($i = 0; $i < 50 && $get('role=master')[0] === 0; $i++) {
    usleep(100_000);
}
try {
    [$s, $b, $h] = $get('role=master&course=dados');
    check($s === 200 && $b['data']['report']['summary']['enrolled'] > 0 && $b['data']['report']['learners'] !== [] && str_contains($h, 'no-store'), 'GET como master: 200, com a lista por aluno e Cache-Control: no-store');
    check((int) $pdo->query('SELECT learners FROM poc_engagement_meta WHERE id = 1')->fetchColumn() < 100, 'a demo gerou de novo os dados de hoje (os 2.000 do teste de tempo saíram)');
    [$s, $b] = $get('role=author&course=idiomas');
    check($s === 200 && $b['data']['report']['learners'] === [], 'como autora do Idiomas: os números, sem a lista por aluno');
    check($get('role=author&course=dados')[0] === 403 && $get('role=student')[0] === 403 && $get('role=master&course=dados&cohort=3')[0] === 400, 'o curso alheio e o aluno: 403; a turma de outro curso: 400');
    check($get('role=master', 'POST')[0] === 405, 'só GET: o POST dá 405');
} finally {
    proc_terminate($server);
    proc_close($server);
}

echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
exit($failed ? 1 : 0);
