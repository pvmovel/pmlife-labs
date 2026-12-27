<?php
declare(strict_types=1);

// A prova do Programa (US73) no PHP:
//   1. os casos de cases/ (os mesmos do TypeScript): o validador e a situação do aluno;
//   2. o servidor, na sessão (a demo pública): a matrícula pelas três regras, a missão recusada sem a matrícula e pelo
//      pré-requisito, os certificados das disciplinas e o do programa, com as horas e uma vez só;
//   3. o endpoint de verdade (php -S): a sessão, o 403 com o que falta, o 415, o 400 e o 405;
//   4. com PROGRAM_MYSQL_* (o MySQL 5.7 da hospedagem, no CI): a migration idempotente, o mesmo caminho no banco, o
//      certificado único com dois pedidos ao mesmo tempo (duas conexões) e o EXPLAIN pela chave que começa no aluno.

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

$content = Demo::content();
$school = $content['program'];

// ------------------------------------------------------------------ 1. os casos
echo "-- Os casos de cases/ --\n";
$files = glob(dirname(__DIR__) . '/cases/*.json');
sort($files);
$docOf = static function (array $c) use ($school): mixed {
    if ($c['kind'] === 'validate' && array_key_exists('input', $c)) {
        return $c['input'];
    }
    $doc = $school;
    foreach ($c['set'] ?? [] as [$path, $value]) {
        $node = &$doc;
        foreach (explode('.', $path) as $part) {
            $node = &$node[ctype_digit($part) ? (int) $part : $part];
        }
        $node = $value;
        unset($node);
    }
    return $doc;
};
$project = static function (array $s): array {
    $states = [];
    foreach ($s['disciplines'] as $d) {
        $states[$d['courseId']] = $d['state'] === 'locked' ? 'locked:' . implode(',', $d['missing']) : $d['state'];
    }
    return [
        'complete' => $s['complete'],
        'certificate' => $s['certificate'],
        'hours' => $s['hours'],
        'minimumHours' => $s['minimumHours'],
        'periods' => array_map(static fn (array $p): array => [$p['id'], $p['missingRequired'], count($p['electivesDone']), $p['electivesCounted'], $p['complete']], $s['periods']),
        'states' => $states,
    ];
};
foreach ($files as $file) {
    $c = json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
    $doc = $docOf($c);
    if ($c['kind'] === 'validate') {
        $got = Program::validate($doc);
        $ok = $got === $c['expect'];
    } else {
        $got = $project(Program::status($doc, $c['completed'], $c['enrolled']));
        $ok = Program::validate($doc) === [] && $got === $c['expect'];
    }
    check($ok, basename($file) . ": {$c['description']}" . ($ok ? '' : ' => ' . json_encode($got, JSON_UNESCAPED_UNICODE)));
}
check(count($files) === 26, 'são 26 casos, os mesmos do TypeScript');
check(array_reduce([null, 'texto', 3, [1]], static fn (bool $ok, mixed $in): bool => $ok && Program::validate($in) === [['code' => 'NOT_AN_OBJECT', 'at' => '']], true), 'a entrada que não é objeto, de qualquer tipo');
$noPre = $school;
unset($noPre['prerequisites']);
check(Program::validate($noPre) === [] && Program::validate(['prerequisites' => []] + $school) === [] && Program::status($noPre, [], true)['disciplines'][4]['state'] === 'available', 'sem pré-requisitos (ausente ou {}), o documento é válido e nada trava');
check(Program::validate(['prerequisites' => ['logica']] + $school) === [['code' => 'INVALID_PREREQUISITES', 'at' => 'prerequisites']], 'a lista de pré-requisitos no lugar do objeto é recusada');

// ------------------------------------------------------------------ 2. o servidor
/** O caminho inteiro de um aluno, em qualquer ProgramStore. Devolve as verificações para a seção que chamou. */
function journey(ProgramStore $store, array $content, string $label): void
{
    $program = $content['program'];
    $clock = static fn (): string => '2026-12-27 10:00:00';
    $service = new ProgramService($store, $program, $content['missions'], null, $clock);
    $u = 10;
    [$s, $b] = $service->mission($u, 'caio', 'logica', 'variaveis');
    check($s === 403 && $b['error']['code'] === 'NOT_ENROLLED', "{$label}: sem a matrícula, a missão é recusada (403 NOT_ENROLLED)");
    [$s, $b] = $service->enroll($u, 'caio');
    check($s === 200 && $b['data']['enrollment'] === 'active', "{$label}: a matrícula livre no programa entra ativa");
    [$s, $b] = $service->mission($u, 'caio', 'javascript', 'funcoes');
    check($s === 403 && $b['error'] === ['code' => 'PREREQUISITE_MISSING', 'missing' => ['logica']], "{$label}: a missão do JavaScript sem a Lógica é recusada no servidor, com o que falta");
    check($service->mission($u, 'caio', 'nada', 'x')[0] === 404 && $service->mission($u, 'caio', 'logica', 'x')[0] === 404 && $service->mission($u, 'caio', ['logica'], 'x')[0] === 404, "{$label}: a disciplina ou a missão que não existe: 404");
    $service->mission($u, 'caio', 'logica', 'variaveis');
    [$s, $b] = $service->mission($u, 'caio', 'logica', 'variaveis');
    check($s === 200 && $b['data']['missions']['logica'] === ['variaveis'] && $b['data']['certificates'] === [], "{$label}: a missão repetida conta uma vez, e a disciplina pela metade não tem certificado");
    [$s, $b] = $service->mission($u, 'caio', 'logica', 'condicoes');
    $certs = $b['data']['certificates'];
    check($s === 200 && $b['data']['completed'] === ['logica'] && count($certs) === 1 && $certs[0]['kind'] === 'discipline' && $certs[0]['hours'] === 40 && preg_match('/^[A-F0-9]{12}$/', $certs[0]['code']) === 1, "{$label}: a Lógica concluída: o certificado da disciplina, com as 40 horas e o código de verificação");
    check($service->mission($u, 'caio', 'javascript', 'funcoes')[0] === 200, "{$label}: com a Lógica concluída, o JavaScript abre");
    foreach (['git' => ['commit', 'branch'], 'design' => ['prototipo'], 'ingles' => ['leitura'], 'javascript' => ['eventos'], 'banco' => ['tabelas', 'consultas'], 'testes' => ['unitario']] as $course => $list) {
        foreach ($list as $m) {
            $service->mission($u, 'caio', $course, $m);
        }
    }
    [$s, $b] = $service->mission($u, 'caio', 'projeto', 'entrega');
    $program = array_values(array_filter($b['data']['certificates'], static fn (array $c): bool => $c['kind'] === 'program'));
    check($s === 200 && count($program) === 1 && $program[0]['subjectId'] === 'formacao-web' && $program[0]['hours'] === 320 && count($program[0]['disciplines']) === 8, "{$label}: o programa concluído: o certificado do programa com as 320 horas (as duas optativas do 1º período contam) e as 8 disciplinas");
    check(count($b['data']['certificates']) === 9, "{$label}: e os certificados de cada disciplina continuam (8 disciplinas e o programa)");
    $service->certify($u);
    $service->mission($u, 'caio', 'projeto', 'entrega');
    check(count($service->state($u, 'caio')['certificates']) === 9, "{$label}: emitir de novo não duplica nenhum certificado");

    $approval = new ProgramService($store, ['enrollment' => 'approval'] + $content['program'], $content['missions'], null, $clock);
    [$s, $b] = $approval->enroll(11, 'bia');
    check($s === 200 && $b['data']['enrollment'] === 'pending' && $approval->mission(11, 'bia', 'logica', 'variaveis')[1]['error']['code'] === 'NOT_ENROLLED', "{$label}: a regra de aprovação: a matrícula pendente não libera as disciplinas");
    $code = new ProgramService($store, ['enrollment' => 'code'] + $content['program'], $content['missions'], 'HORIZONTE-2027', $clock);
    check($code->enroll(12, 'bia', 'errado')[0] === 422 && $code->enroll(12, 'bia')[0] === 422 && $code->enroll(12, 'bia', 'HORIZONTE-2027')[1]['data']['enrollment'] === 'active', "{$label}: a regra do código: o código errado ou ausente dá 422, o certo matricula");
    $store->enroll(10, $content['program']['programId'], 'pending');
    check($store->enrollment(10, $content['program']['programId']) === 'active', "{$label}: a matrícula ativa nunca volta a pendente");
}

echo "\n-- O servidor (a sessão da demo) --\n";
$session = [];
journey(new SessionProgramStore($session), $content, 'sessão');
check(isset($session['certificates'][10]['program:formacao-web']), 'sessão: tudo ficou no array da sessão, por referência');

// ------------------------------------------------------------------ 3. o endpoint
echo "\n-- O endpoint (php -S) --\n";
$port = 18000 + random_int(0, 999);
$server = proc_open('exec php -S 127.0.0.1:' . $port . ' -t ' . escapeshellarg(dirname(__DIR__) . '/public'), [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
$cookie = '';
$call = static function (string $method, string $query = '', ?array $json = null, string $type = 'application/json') use ($port, &$cookie): array {
    $headers = $cookie !== '' ? "Cookie: {$cookie}\r\n" : '';
    if ($json !== null) {
        $headers .= "Content-Type: {$type}\r\n";
    }
    $ctx = stream_context_create(['http' => ['method' => $method, 'ignore_errors' => true, 'timeout' => 10, 'header' => $headers, 'content' => $json === null ? '' : json_encode($json)]]);
    $body = @file_get_contents("http://127.0.0.1:{$port}/api/program.php{$query}", false, $ctx);
    $h = $http_response_header ?? [];
    foreach ($h as $line) {
        if (preg_match('/^Set-Cookie:\s*(POCPROGRAM=[^;]+)/i', $line, $m)) {
            $cookie = $m[1];
        }
    }
    preg_match('/\s(\d{3})\s/', $h[0] ?? '', $m);
    return [(int) ($m[1] ?? 0), json_decode((string) $body, true), implode("\n", $h)];
};
for ($i = 0; $i < 50 && $call('GET', '?as=bia')[0] === 0; $i++) {
    usleep(100_000);
}
try {
    $cookie = '';
    [$s, $b, $h] = $call('GET', '?as=caio');
    check($s === 200 && $b['data']['enrollment'] === 'active' && str_contains($h, 'no-store') && preg_match('/Set-Cookie:.*HttpOnly.*SameSite=Strict/i', $h) === 1, 'GET como o Caio: matriculado, sem cache, com o cookie HttpOnly e SameSite=Strict');
    check($call('GET', '?as=bia')[1]['data']['enrollment'] === null, 'a Bia começa sem matrícula');
    [$s, $b] = $call('POST', '', ['action' => 'mission', 'as' => 'caio', 'courseId' => 'projeto', 'missionId' => 'entrega']);
    check($s === 403 && $b['error'] === ['code' => 'PREREQUISITE_MISSING', 'missing' => ['javascript', 'banco']], 'o Projeto final sem o JavaScript e o Banco: 403, com o que falta');
    check($call('POST', '', ['action' => 'mission', 'as' => 'bia', 'courseId' => 'logica', 'missionId' => 'variaveis'])[1]['error']['code'] === 'NOT_ENROLLED', 'a Bia, sem matrícula: 403 NOT_ENROLLED');
    [$s, $b] = $call('POST', '', ['action' => 'enroll', 'as' => 'bia']);
    check($s === 200 && $b['data']['enrollment'] === 'active' && $call('POST', '', ['action' => 'mission', 'as' => 'bia', 'courseId' => 'logica', 'missionId' => 'variaveis'])[0] === 200, 'a Bia se matricula e conclui uma missão; a sessão guarda o que fez');
    check($call('POST', '', ['action' => 'mission', 'as' => 'bia'], 'text/plain')[0] === 415 && $call('GET', '?as=eve')[0] === 400 && $call('POST', '', ['action' => 'voar', 'as' => 'bia'])[0] === 400 && $call('PUT')[0] === 405, 'o POST sem JSON: 415; a pessoa ou a ação que não existe: 400; o PUT: 405');
    $call('POST', '', ['action' => 'reset']);
    check($call('GET', '?as=bia')[1]['data']['enrollment'] === null && $call('GET', '?as=caio')[1]['data']['missions'] === [], 'recomeçar volta ao início: a Bia sem matrícula e o Caio sem nada');
    $cookie = '';
    check($call('GET', '?as=bia')[1]['data']['enrollment'] === null, 'outro visitante (sem o cookie) tem a demo dele, do início');
} finally {
    proc_terminate($server);
    proc_close($server);
}

// ------------------------------------------------------------------ 4. o MySQL
$env = Demo::env();
if ($env === null) {
    echo "\n⚠️  Sem PROGRAM_MYSQL_*: o MySQL não foi testado (o CI testa no 5.7).\n";
    echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
    exit($failed ? 1 : 0);
}
echo "\n-- O MySQL --\n";
$pdo = Demo::pdo($env);
echo '   MySQL ' . (string) $pdo->query('SELECT VERSION()')->fetchColumn() . "\n";
foreach (['poc_program_certificates', 'poc_program_completions', 'poc_program_enrollments'] as $t) {
    $pdo->exec("DROP TABLE IF EXISTS {$t}");
}
Demo::migrate($pdo);
Demo::migrate($pdo);
check((int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE 'poc\\_program\\_%'")->fetchColumn() === 3, 'a migration cria as 3 tabelas e roda de novo sem erro');
journey(new MysqlProgramStore($pdo, 1), $content, 'MySQL');
check((int) $pdo->query("SELECT COUNT(*) FROM poc_program_certificates WHERE user_id = 10 AND kind = 'program'")->fetchColumn() === 1, 'MySQL: uma linha só do certificado do programa');

// Dois pedidos ao mesmo tempo: as duas conexões leem "sem certificado" e as duas gravam; a chave única deixa um.
$a = new MysqlProgramStore($pdo, 1);
$b2 = new MysqlProgramStore(Demo::pdo($env), 1);
$seenA = $a->certificates(20);
$seenB = $b2->certificates(20);
$wins = [$a->issue(20, 'program', 'formacao-web', 290, ['logica'], ProgramService::code(), '2026-12-27 10:00:00'), $b2->issue(20, 'program', 'formacao-web', 290, ['logica'], ProgramService::code(), '2026-12-27 10:00:00')];
$codes = [array_column($a->certificates(20), 'code'), array_column($b2->certificates(20), 'code')];
check($seenA === [] && $seenB === [] && $wins === [true, false] && count($codes[0]) === 1 && $codes[0] === $codes[1], 'dois pedidos ao mesmo tempo, em duas conexões: um grava, o outro não, e os dois leem o mesmo certificado');

// O EXPLAIN com o banco cheio: 300 alunos de outra instituição, cada um com as 15 missões e os 9 certificados.
$rows = [];
$certs = [];
for ($u = 1000; $u < 1300; $u++) {
    foreach ($content['missions'] as $course => $list) {
        foreach ($list as $m) {
            $rows[] = "(2, {$u}, '{$course}', '{$m}', '2026-12-01 00:00:00')";
        }
        $certs[] = "(2, {$u}, 'discipline', '{$course}', 20, '[]', '" . ProgramService::code() . "', '2026-12-01 00:00:00')";
    }
}
foreach (array_chunk($rows, 1000) as $chunk) {
    $pdo->exec('INSERT IGNORE INTO poc_program_completions (tenant_id, user_id, course_id, mission_id, completed_at) VALUES ' . implode(',', $chunk));
}
$pdo->exec('INSERT IGNORE INTO poc_program_certificates (tenant_id, user_id, kind, subject_id, hours, disciplines, code, issued_at) VALUES ' . implode(',', $certs));
$pdo->query('ANALYZE TABLE poc_program_completions, poc_program_certificates')->fetchAll();
$explain = $pdo->prepare('EXPLAIN SELECT course_id, mission_id FROM poc_program_completions WHERE tenant_id = ? AND user_id = ? ORDER BY completed_at, course_id, mission_id');
$explain->execute([1, 10]);
$plan = $explain->fetch(PDO::FETCH_ASSOC);
check(($plan['key'] ?? null) === 'PRIMARY', 'o EXPLAIN das missões do aluno: pela chave primária, que começa no aluno (' . ($plan['key'] ?? '—') . ')');
$explain = $pdo->prepare('EXPLAIN SELECT kind FROM poc_program_certificates WHERE tenant_id = ? AND user_id = ? ORDER BY id');
$explain->execute([1, 10]);
$plan = $explain->fetch(PDO::FETCH_ASSOC);
check(($plan['key'] ?? null) === 'uq_poc_program_certificates', 'e o dos certificados, pela chave única que começa no aluno (' . ($plan['key'] ?? '—') . ')');

echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
exit($failed ? 1 : 0);
