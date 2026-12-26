<?php
declare(strict_types=1);

// A verificação do PHP da PoC do simulado (US99):
//   1. os casos de cases/ (os mesmos do Vitest) contra php/Exam.php;
//   2. o serviço com a sessão e um relógio de teste: o modo prova sem o gabarito, o modo estudo com a resposta depois,
//      o aparelho novo que assume, a resposta conferida contra as alternativas e as salas para revisar;
//   3. com o MySQL (EXAM_MYSQL_*; no CI, o 5.7 da hospedagem): a migration idempotente, a tentativa que volta igual do
//      banco, dois pedidos ao mesmo tempo (a troca contada uma vez e o envio automático uma vez só), o EXPLAIN pelos
//      índices e o tempo de uma resposta;
//   4. o endpoint de verdade (php -S): o JSON, o X-Device, a sessão, a troca de aparelho e a tela do professor.

require_once dirname(__DIR__) . '/php/Demo.php';

$failed = false;
function check(bool $ok, string $msg): void
{
    global $failed;
    echo ($ok ? '✅ ' : '❌ ') . $msg . "\n";
    if (!$ok) {
        $failed = true;
    }
}

// ---------------------------------------------------------------------------------------------------------------- 1
echo "-- Os casos (os mesmos do TypeScript) --\n";
$final = static fn (array $s): array => [
    'submittedAt' => $s['submittedAt'], 'autoSubmitted' => $s['autoSubmitted'], 'current' => $s['current'], 'pausedSeconds' => $s['pausedSeconds'],
    'pauses' => $s['pauses'], 'takeovers' => $s['takeovers'], 'tabExits' => $s['tabExits'], 'lateAnswers' => $s['lateAnswers'], 'device' => $s['device'],
    'ipCount' => count($s['ips']), 'answers' => array_column($s['slots'], 'answer'), 'closed' => array_column($s['slots'], 'closedBy'), 'spent' => array_column($s['slots'], 'spent'),
];
$files = glob(dirname(__DIR__) . '/cases/*.json') ?: [];
sort($files);
$kinds = [];
foreach ($files as $file) {
    $name = basename($file, '.json');
    $c = json_decode((string) file_get_contents($file), true, 32, JSON_THROW_ON_ERROR);
    $kinds[$c['kind']] = ($kinds[$c['kind']] ?? 0) + 1;
    $problems = [];
    switch ($c['kind']) {
        case 'run':
            $config = Exam::config($c['config']);
            $ids = array_map(static fn (int $i): string => 'q' . ($i + 1), range(0, $c['questions'] - 1));
            $state = null;
            foreach ($c['steps'] as $i => $step) {
                $device = $step['device'] ?? 'A';
                $error = null;
                if ($step['op'] === 'start') {
                    $state = Exam::start($ids, $device, $step['ip'] ?? null, $step['at']);
                } elseif ($step['op'] === 'takeover') {
                    [$state, $error] = Exam::takeover($state, $device);
                    if ($error === null) {
                        $state = Exam::addSignals($state, $step['exits'] ?? 0, $step['ip'] ?? null);
                    }
                } else {
                    if ($device === $state['device']) {
                        $state = Exam::addSignals($state, $step['exits'] ?? 0, $step['ip'] ?? null);
                    }
                    [$state, $error] = Exam::apply($state, $config, ['op' => $step['op'], 'index' => $step['index'] ?? 0, 'value' => $step['value'] ?? '', 'flagged' => $step['flagged'] ?? false], $device, $step['at']);
                }
                $want = $step['expect']['error'] ?? null;
                if ($error !== $want) {
                    $problems[] = "passo {$i}: erro " . json_encode($error) . ', esperado ' . json_encode($want);
                }
                foreach ($step['expect']['view'] ?? [] as $k => $wantView) {
                    $v = Exam::progressView($state, $config, $step['at']);
                    $v['slots'] = array_map(static fn (array $x): string => $x['status'] . ($x['flagged'] ? '*' : ''), $v['slots']);
                    if ($v[$k] !== $wantView) {
                        $problems[] = "passo {$i}: view.{$k} " . json_encode($v[$k]) . ', esperado ' . json_encode($wantView);
                    }
                }
            }
            $got = $final($state);
            foreach ($c['final'] as $k => $want) {
                if ($got[$k] !== $want) {
                    $problems[] = "final.{$k} " . json_encode($got[$k]) . ', esperado ' . json_encode($want);
                }
            }
            break;
        case 'grade':
            $slots = array_map(static fn (array $k, mixed $a): array => ['id' => $k['id'], 'answer' => $a], $c['keys'], $c['answers']);
            $g = Exam::grade($c['keys'], $slots, $c['passPercent']);
            $got = ['correct' => $g['correct'], 'total' => $g['total'], 'score' => $g['score'], 'passed' => $g['passed'], 'rooms' => $g['rooms']];
            if ($got !== $c['expect']) {
                $problems[] = json_encode($got) . ', esperado ' . json_encode($c['expect']);
            }
            break;
        case 'signals':
            $got = Exam::signals($c['state'] + Exam::start(['q1'], 'A', null, 0));
            if ($got !== $c['expect']) {
                $problems[] = json_encode($got) . ', esperado ' . json_encode($c['expect']);
            }
            break;
        case 'config':
            $got = Exam::config($c['raw']);
            if ($got !== $c['expect']) {
                $problems[] = json_encode($got) . ', esperado ' . json_encode($c['expect']);
            }
            break;
    }
    check($problems === [], "{$name}: {$c['description']}" . ($problems === [] ? '' : ' — ' . implode('; ', $problems)));
}
check(($kinds['run'] ?? 0) >= 20 && isset($kinds['grade'], $kinds['signals'], $kinds['config']), 'há casos de cada tipo (' . json_encode($kinds) . ')');

// ---------------------------------------------------------------------------------------------------------------- 2
echo "\n-- O serviço (a sessão e um relógio de teste) --\n";
$bank = Demo::bank();
$now = 1_800_000_000;
$clock = static function () use (&$now): int {
    return $now;
};
$bag = [];
$service = new ExamService(new SessionExamStore($bag, 'Teste'), $bank, $clock, 1);
$A = Demo::deviceHash('aparelho-a-0000000001');
$B = Demo::deviceHash('aparelho-b-0000000002');
$keysOf = static fn (string $exam): array => array_column($bank[$exam]['questions'], null, 'id');

[$st, $body] = $service->start('prova-dev', $A, Demo::ipHash('10.0.0.1'), 0, 'pt-BR');
$a = $body['attempt'];
$json = json_encode($body, JSON_UNESCAPED_UNICODE);
$rationales = array_map(static fn (array $q): string => $q['rationale']['pt-BR'], $bank['prova-dev']['questions']);
check($st === 200 && count($a['questions']) === 6 && $a['progress']['status'] === 'running' && $a['progress']['remainingTotal'] === 480 && $a['progress']['remainingQuestion'] === 90, 'abrir a prova: 6 questões, 8 min no total e 90 s na questão, pelo relógio do servidor');
check(!str_contains($json, '"key"') && array_filter($rationales, static fn (string $r): bool => str_contains($json, $r)) === [], 'o modo prova não manda o gabarito nem a justificativa');
$order = array_column($a['questions'], 'id');
check($order === ExamService::order($bag['attempts'][1]['seed'], 'q', array_column($bank['prova-dev']['questions'], 'id')), 'a ordem das questões sai da semente (o sorteio conferível)');
$first = $a['questions'][0];
$key = $keysOf('prova-dev')[$first['id']]['key'];
[$st, $body] = $service->act($a['id'], ['op' => 'answer', 'questionId' => $first['id'], 'value' => 'nao-existe'], $A, null, 0, 'pt-BR');
check($st === 400 && $body['error']['code'] === 'INVALID_ANSWER', 'a resposta fora das alternativas: 400 INVALID_ANSWER');
$now += 10;
[$st, $body] = $service->act($a['id'], ['op' => 'answer', 'questionId' => $first['id'], 'value' => $key], $A, null, 2, 'pt-BR');
check($st === 200 && !str_contains(json_encode($body), '"key"') && (array) $body['attempt']['feedback'] === [], 'a resposta guardada, ainda sem o certo ou errado (o modo prova)');
[$st, $body] = $service->start('prova-dev', $B, Demo::ipHash('10.0.0.2'), 0, 'pt-BR');
check($st === 200 && $body['resumed'] === true && $body['attempt']['id'] === $a['id'] && $bag['attempts'][1]['state']['takeovers'] === 1 && $bag['attempts'][1]['state']['device'] === $B, 'o aparelho novo abre a mesma tentativa e assume (a troca contada)');
[$st, $body] = $service->act($a['id'], ['op' => 'view'], $A, null, 0, 'pt-BR');
check($st === 409 && $body === ['error' => ['code' => 'EXAM_MOVED']], 'o aparelho antigo recebe só EXAM_MOVED, sem a prova');
[$st, $body] = $service->act($a['id'], ['op' => 'takeover'], $A, null, 0, 'pt-BR');
check($st === 200 && $bag['attempts'][1]['state']['takeovers'] === 2, '"Continuar aqui" no aparelho antigo é outra troca');
$now += 1000;
[$st, $body] = $service->act($a['id'], ['op' => 'view'], $A, null, 0, 'pt-BR');
$r = $body['attempt']['result'];
check($st === 200 && $body['attempt']['progress']['status'] === 'submitted' && $r['autoSubmitted'] === true && $r['total'] === 6 && $r['correct'] === 1, 'o tempo total acabou: a prova enviada sozinha, com a resposta guardada (1 de 6)');
check(!str_contains(json_encode($r), '"key"') && count($r['results']) === 6 && is_string($r['results'][0]['rationale']), 'o resultado do modo prova: certo ou errado e a justificativa, sem a resposta certa (ADR-028)');
$expectedRooms = [];
foreach ($order as $qid) {
    $ref = $keysOf('prova-dev')[$qid]['roomRef'];
    if ($qid !== $first['id'] && !in_array($ref, $expectedRooms, true)) {
        $expectedRooms[] = $ref;
    }
}
check($r['rooms'] === $expectedRooms, 'as salas para revisar: as das erradas, sem repetir, na ordem da prova (' . count($r['rooms']) . ')');
$rows = $service->teacher('prova-dev');
check(count($rows) === 1 && $rows[0]['autoSubmitted'] === true && array_column($rows[0]['signals'], 'count', 'code') === ['tab-exits' => 2, 'device-switches' => 2, 'ip-changes' => 1], 'a tela do professor: as saídas da aba, as trocas e os IPs, sem veredito');

[$st, $body] = $service->start('estudo-produto', $A, null, 0, 'pt-BR');
$s = $body['attempt'];
$q = $s['questions'][0];
$k = $keysOf('estudo-produto')[$q['id']];
check($st === 200 && (array) $s['feedback'] === [] && !str_contains(json_encode($s), '"key"'), 'o modo estudo também não manda a resposta antes de responder');
$wrong = $q['kind'] === 'single' ? array_values(array_diff(array_column($q['options'], 'id'), [$k['key']]))[0] : [array_values(array_diff(array_column($q['options'], 'id'), $k['key']))[0]];
[$st, $body] = $service->act($s['id'], ['op' => 'answer', 'questionId' => $q['id'], 'value' => $wrong], $A, null, 0, 'pt-BR');
$fb = (array) $body['attempt']['feedback'];
check($st === 200 && $fb[$q['id']]['correct'] === false && $fb[$q['id']]['key'] === $k['key'] && $fb[$q['id']]['rationale'] === $k['rationale']['pt-BR'], 'o modo estudo: logo depois da resposta, errado, a resposta certa e a justificativa');
[$st, $body] = $service->act($s['id'], ['op' => 'answer', 'questionId' => $q['id'], 'value' => $k['key']], $A, null, 0, 'pt-BR');
check($st === 409 && $body['error']['code'] === 'ANSWER_LOCKED' && isset($body['attempt']), 'e a questão respondida trava (409, com a tentativa para a tela se acertar)');
[$st, $body] = $service->act($s['id'], ['op' => 'mark', 'questionId' => $s['questions'][2]['id'], 'flagged' => true], $A, null, 0, 'en-US');
check($st === 200 && $body['attempt']['progress']['slots'][2]['flagged'] === true && $body['attempt']['title'] === 'Study: product and leadership', 'a marcação de dúvida fica no servidor (vale na troca de aparelho), e o idioma vem do pedido');
[$st] = $service->act(999, ['op' => 'view'], $A, null, 0, 'pt-BR');
check($st === 404, 'a tentativa que não existe (ou de outro aluno): 404');

// ---------------------------------------------------------------------------------------------------------------- 3
echo "\n-- O MySQL --\n";
$env = Demo::env();
if ($env === null) {
    echo "   (sem EXAM_MYSQL_*: o MySQL roda no CI, no 5.7 da hospedagem)\n";
} else {
    $pdo = Demo::pdo($env);
    $version = (string) $pdo->query('SELECT VERSION()')->fetchColumn();
    echo "   MySQL {$version}\n";
    foreach (['poc_exam_answers', 'poc_exam_attempts', 'poc_exam_people'] as $t) {
        $pdo->exec("DROP TABLE IF EXISTS {$t}");
    }
    Demo::migrate($pdo);
    Demo::migrate($pdo);
    check(true, 'a migration roda duas vezes (idempotente)');
    $pdo->exec("INSERT INTO poc_exam_people (id, display_name) VALUES (1, 'Ana (fictícia)'), (2, 'Bruno (fictício)')");
    $store = new MysqlExamStore($pdo, 7);
    $now = 1_800_000_000;
    $mysql = new ExamService($store, $bank, $clock, 1);
    [$st, $body] = $mysql->start('relampago', $A, Demo::ipHash('10.0.0.1'), 0, 'pt-BR');
    $id = $body['attempt']['id'];
    $qs = $body['attempt']['questions'];
    $now += 5;
    [$st] = $mysql->act($id, ['op' => 'answer', 'questionId' => $qs[0]['id'], 'value' => $keysOf('relampago')[$qs[0]['id']]['key']], $A, Demo::ipHash('10.0.0.9'), 3, 'pt-BR');
    $now += 1;
    $mysql->act($id, ['op' => 'mark', 'questionId' => $qs[2]['id'], 'flagged' => true], $A, null, 0, 'pt-BR');
    $row = $store->find(1, $id);
    check($st === 200 && $row['state']['slots'][0]['answer'] === $keysOf('relampago')[$qs[0]['id']]['key'] && $row['state']['slots'][2]['flagged'] === true && $row['state']['tabExits'] === 3 && count($row['state']['ips']) === 2, 'a tentativa volta igual do banco: a resposta, a marcação, as saídas da aba e os IPs em hash');
    check(strlen((string) $pdo->query('SELECT ip_hashes FROM poc_exam_attempts WHERE id = ' . $id)->fetchColumn()) === 65 && !str_contains((string) $pdo->query('SELECT ip_hashes FROM poc_exam_attempts')->fetchColumn(), '10.0.0'), 'o IP fica só em hash (nenhum IP em claro no banco)');
    $now += 30;
    [$st, $body] = $mysql->act($id, ['op' => 'answer', 'questionId' => $qs[0]['id'], 'value' => 'b'], $A, null, 0, 'pt-BR');
    $row = $store->find(1, $id);
    check($st === 409 && $body['error']['code'] === 'QUESTION_TIME_UP' && $row['state']['lateAnswers'] === 1 && $row['state']['current'] === 1, 'a resposta depois do tempo da questão: recusada, vira um sinal, e a prova já avançou');
    [$st, $body] = $mysql->act($id, ['op' => 'goTo', 'index' => 0], $A, null, 0, 'pt-BR');
    check($st === 409 && $body['error']['code'] === 'BACK_NOT_ALLOWED', 'sem voltar: a questão 1 não reabre (409 BACK_NOT_ALLOWED)');

    // Dois pedidos ao mesmo tempo: o RacyStore grava, logo antes do 1º save, o pedido concorrente pela outra conexão.
    $other = new MysqlExamStore(Demo::pdo($env), 7);
    $racy = new class ($store, $other, $bank, $clock) implements ExamStore {
        public ?Closure $competitor = null;
        public int $saves = 0;

        public function __construct(private readonly MysqlExamStore $inner, private readonly MysqlExamStore $other, private readonly array $bank, private readonly Closure $clock)
        {
        }

        public function open(int $u, string $e): ?array
        {
            return $this->inner->open($u, $e);
        }

        public function find(int $u, int $id): ?array
        {
            return $this->inner->find($u, $id);
        }

        public function create(int $u, string $e, int $seed, array $s): int
        {
            return $this->inner->create($u, $e, $seed, $s);
        }

        public function save(int $id, int $v, array $s, ?array $g): bool
        {
            $this->saves++;
            if ($this->competitor !== null) {
                $c = $this->competitor;
                $this->competitor = null;
                $c(new ExamService($this->other, $this->bank, $this->clock, 1));
            }
            return $this->inner->save($id, $v, $s, $g);
        }

        public function attempts(string $e): array
        {
            return $this->inner->attempts($e);
        }
    };
    $raceService = new ExamService($racy, $bank, $clock, 1);
    $before = (int) $pdo->query("SELECT version FROM poc_exam_attempts WHERE id = {$id}")->fetchColumn();
    $racy->competitor = static fn (ExamService $s) => $s->act($id, ['op' => 'takeover'], $B, null, 0, 'pt-BR');
    [$st] = $raceService->act($id, ['op' => 'takeover'], $B, null, 0, 'pt-BR');
    $row = $store->find(1, $id);
    check($st === 200 && $row['state']['takeovers'] === 1 && $row['version'] === $before + 1 && $racy->saves === 1, 'o mesmo aparelho novo duas vezes ao mesmo tempo: uma troca só (o 2º pedido relê e não grava)');
    $now += 1000;
    $racy->competitor = static fn (ExamService $s) => $s->act($id, ['op' => 'view'], $B, null, 0, 'pt-BR');
    $before = (int) $pdo->query("SELECT version FROM poc_exam_attempts WHERE id = {$id}")->fetchColumn();
    [$st, $body] = $raceService->act($id, ['op' => 'view'], $B, null, 0, 'pt-BR');
    $row = $store->find(1, $id);
    $db = $pdo->query("SELECT submitted_at, auto_submitted, score, version FROM poc_exam_attempts WHERE id = {$id}")->fetch(PDO::FETCH_ASSOC);
    check($st === 200 && $body['attempt']['progress']['status'] === 'submitted' && (int) $db['version'] === $before + 1 && (int) $db['auto_submitted'] === 1 && $db['score'] !== null, 'dois pedidos depois do prazo: o envio automático acontece uma vez só, com a nota');
    check($row['state']['submittedAt'] < $now - 900, 'e no instante do prazo, não no do pedido');

    for ($u = 3; $u <= 200; $u++) {
        $pdo->exec("INSERT INTO poc_exam_people (id, display_name) VALUES ({$u}, 'Aluno {$u}')");
        (new ExamService($store, $bank, $clock, $u))->start($u % 2 === 0 ? 'prova-dev' : 'relampago', $A, null, 0, 'pt-BR');
    }
    $pdo->query('ANALYZE TABLE poc_exam_attempts, poc_exam_answers, poc_exam_people')->fetchAll(); // devolve linhas: lidas, para não ficar pendente
    $plan = static function (string $sql, array $args) use ($pdo): array {
        $st = $pdo->prepare('EXPLAIN ' . $sql);
        $st->execute($args);
        return $st->fetchAll(PDO::FETCH_ASSOC);
    };
    $teacher = $plan(MysqlExamStore::ATTEMPTS_SQL, [7, 'prova-dev']);
    $open = $plan('SELECT * FROM poc_exam_attempts WHERE tenant_id = ? AND user_id = ? AND quiz_id = ? AND submitted_at IS NULL ORDER BY id DESC LIMIT 1', [7, 5, 'prova-dev']);
    $answers = $plan('SELECT question_id FROM poc_exam_answers WHERE attempt_id = ? ORDER BY position', [5]);
    echo '   EXPLAIN professor: ' . implode(', ', array_map(static fn (array $r): string => "{$r['table']}:" . ($r['key'] ?? '—'), $teacher)) . "\n";
    $byTable = array_column($teacher, 'key', 'table');
    check(($byTable['a'] ?? '') === 'idx_poc_exam_quiz' && ($byTable['p'] ?? '') === 'PRIMARY' && ($open[0]['key'] ?? '') === 'idx_poc_exam_learner' && in_array($answers[0]['key'] ?? '', ['PRIMARY', 'idx_poc_exam_answers_order'], true), 'o EXPLAIN: a lista do professor, a tentativa aberta e as respostas, cada uma pelo seu índice');
    $times = [];
    $svc = new ExamService($store, $bank, $clock, 50);
    [, $b] = $svc->start('prova-dev', $A, null, 0, 'pt-BR');
    foreach ($b['attempt']['questions'] as $i => $qq) {
        $t = microtime(true);
        $svc->act($b['attempt']['id'], ['op' => 'answer', 'questionId' => $qq['id'], 'value' => $qq['kind'] === 'single' ? $qq['options'][0]['id'] : [$qq['options'][0]['id']]], $A, null, 0, 'pt-BR');
        $times[] = (microtime(true) - $t) * 1000;
        if ($i + 1 < count($b['attempt']['questions'])) {
            $svc->act($b['attempt']['id'], ['op' => 'goTo', 'index' => $i + 1], $A, null, 0, 'pt-BR');
        }
    }
    sort($times);
    $median = (int) round($times[intdiv(count($times), 2)]);
    echo "   uma resposta gravada (ler, aplicar as regras e gravar com a versão): {$median} ms na mediana, com 200 tentativas no banco\n";
    check($median < 100, "a resposta grava em menos de 100 ms ({$median} ms)");
    $list = (new ExamService($store, $bank, $clock, 1))->teacher('prova-dev');
    // Os alunos pares (4 a 200) abriram a prova-dev: 99 tentativas; o aluno 50 continuou a dele.
    check(count($list) === 99 && isset($list[0]['signals']), 'a lista do professor sai do banco (' . count($list) . ' tentativas)');
}

// ---------------------------------------------------------------------------------------------------------------- 4
echo "\n-- O endpoint (php -S) --\n";
$port = 18000 + random_int(0, 900);
$server = proc_open('exec php -S 127.0.0.1:' . $port . ' -t ' . escapeshellarg(dirname(__DIR__) . '/public'), [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
$jar = [];
$http = static function (string $method, string $query = '', ?array $body = null, array $headers = []) use ($port, &$jar): array {
    $typed = array_filter($headers, static fn (string $x): bool => stripos($x, 'Content-Type:') === 0) !== [];
    $h = array_merge($typed ? [] : ['Content-Type: application/json'], $headers);
    if ($jar !== []) {
        $h[] = 'Cookie: ' . implode('; ', array_map(static fn ($k, $v) => "{$k}={$v}", array_keys($jar), $jar));
    }
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $h), 'content' => $body === null ? '' : json_encode($body), 'ignore_errors' => true, 'timeout' => 5]]);
    $raw = @file_get_contents("http://127.0.0.1:{$port}/api/exam.php{$query}", false, $ctx);
    $status = 0;
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('#^HTTP/\S+ (\d+)#', $line, $m)) {
            $status = (int) $m[1];
        }
        if (preg_match('/^Set-Cookie: ([^=]+)=([^;]*)/i', $line, $m)) {
            $jar[$m[1]] = $m[2];
        }
    }
    return [$status, json_decode((string) $raw, true), $http_response_header ?? []];
};
for ($i = 0; $i < 50; $i++) {
    [$st] = $http('GET');
    if ($st === 200) {
        break;
    }
    usleep(100_000);
}
try {
    [$st, $b] = $http('GET', '?lang=en-US');
    check($st === 200 && count($b['exams']) === 3 && $b['exams'][1]['config']['mode'] === 'study' && $b['exams'][0]['title'] === 'Mock exam: Git, SQL and Docker', 'GET: os três simulados, no idioma pedido');
    $devA = ['X-Device: aba-a-0123456789abcdef'];
    $devB = ['X-Device: aba-b-0123456789abcdef'];
    [$st] = $http('POST', '', ['action' => 'start', 'examId' => 'prova-dev']);
    check($st === 400, 'POST sem o X-Device da aba: 400');
    [$st] = $http('POST', '', ['action' => 'start', 'examId' => 'prova-dev'], ['Content-Type: text/plain', ...$devA]);
    check($st === 415, 'POST sem JSON: 415 (o formulário de outro site não chega)');
    [$st, $b, $headers] = $http('POST', '', ['action' => 'start', 'examId' => 'prova-dev'], $devA);
    $raw = json_encode($b, JSON_UNESCAPED_UNICODE);
    check($st === 200 && !str_contains($raw, '"key"') && in_array('Cache-Control: no-store', $headers, true), 'abrir pela API: a prova sem o gabarito, com no-store');
    $att = $b['attempt'];
    $q0 = $att['questions'][0]; // sorteada: pode ser a de múltipla escolha, que responde com uma lista
    $v0 = $q0['kind'] === 'single' ? $q0['options'][0]['id'] : [$q0['options'][0]['id']];
    [$st, $b] = $http('POST', '', ['action' => 'answer', 'attemptId' => $att['id'], 'questionId' => $q0['id'], 'value' => $v0, 'exits' => 1], $devA);
    check($st === 200 && $b['attempt']['progress']['slots'][0]['status'] === 'answered', 'responder pela API');
    [$st, $b] = $http('POST', '', ['action' => 'start', 'examId' => 'prova-dev'], $devB);
    check($st === 200 && $b['resumed'] === true && $b['attempt']['id'] === $att['id'], 'outra aba (outro aparelho) abre a mesma prova e assume');
    [$st, $b] = $http('POST', '', ['action' => 'view', 'attemptId' => $att['id']], $devA);
    check($st === 409 && $b['error']['code'] === 'EXAM_MOVED', 'a aba antiga recebe EXAM_MOVED');
    [$st, $b] = $http('GET', '?teacher=prova-dev');
    $signals = array_column($b['attempts'][0]['signals'] ?? [], 'count', 'code');
    check($st === 200 && count($b['attempts']) === 4 && $b['attempts'][0]['student'] === 'Você (visitante)' && $signals === ['tab-exits' => 1, 'device-switches' => 1], 'a tela do professor: a tentativa do visitante (1 saída da aba, 1 troca) e os três alunos fictícios');
    $fict = array_column($b['attempts'], null, 'student');
    check(($fict['Ana (fictícia)']['signals'] ?? null) === [] && ($fict['Bruno (fictício)']['autoSubmitted'] ?? null) === true && count($fict['Carla (fictícia)']['signals'] ?? []) === 2, 'os fictícios: a Ana sem sinais, o Bruno enviado pelo tempo, a Carla com a troca e o IP');
    [$st, $b] = $http('POST', '', ['action' => 'submit', 'attemptId' => $att['id']], $devB);
    check($st === 200 && $b['attempt']['result']['total'] === 6, 'enviar pela API: a nota');
    [$st] = $http('PUT');
    check($st === 405, 'só GET e POST (405)');
} finally {
    proc_terminate($server);
}

echo $failed ? "\nFALHOU\n" : "\nTudo certo.\n";
exit($failed ? 1 : 0);
