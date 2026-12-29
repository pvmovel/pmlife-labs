<?php
declare(strict_types=1);

// Prova o spike da US100: o responsável pelo aluno menor, a exclusão da conta com o "Anônimo #XXXXX" em todos os bancos
// e a guarda legal por tipo de documento.
// - Sem banco: as regras (os mesmos casos de cases/ que o TypeScript roda), a cifra do CPF e o roteiro inteiro nos
//   bancos da sessão (o MemoryPlatform e o MemoryTenant da demo).
// - Com o MySQL (LEGAL_HOLD_MYSQL_TARGETS ou SPIKE_MYSQL_HOST, e SPIKE_MYSQL_ROOT_PASS): o mesmo roteiro num banco da
//   plataforma e num banco por instituição, sem FK entre eles; a queda do Cron no meio e a retomada; e dois Crons ao
//   mesmo tempo. Em cada servidor da lista (no CI, o 8.4 e o 5.7).
// - Os endpoints da demo pelo servidor embutido do PHP.
// ATENÇÃO: o script apaga e recria os bancos spike_lh_platform, spike_lh_tenant_1 e spike_lh_tenant_2. Use um MySQL de
// teste.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\LegalHold\CpfCipher;
use Spike\LegalHold\Demo;
use Spike\LegalHold\MemoryPlatform;
use Spike\LegalHold\MemoryTenant;
use Spike\LegalHold\Mysql;
use Spike\LegalHold\Platform;
use Spike\LegalHold\PrivacyRules as R;
use Spike\LegalHold\PrivacyService;
use Spike\LegalHold\Tenant;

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

/** O resultado da regra para o caso, no mesmo formato do "expect" (o mesmo switch do src/privacy.test.ts). */
function run_case(array $c): array
{
    return match ($c['action']) {
        'cpf' => ['valid' => R::cpfValid($c['cpf'])],
        'mask' => ['masked' => R::maskCpf($c['cpf'])],
        'age' => ['age' => R::age($c['birthdate'], $c['today'])],
        'registration' => ['registration' => R::registration($c['institution'], $c['input'], $c['today'])],
        'guardian' => ['problem' => R::guardianProblem($c['guardian'])],
        'enroll' => ['canEnroll' => R::canEnroll($c['status'])],
        'terms' => ['outdated' => R::termsOutdated($c['accepted'])],
        'scheduledFor' => ['scheduledFor' => R::scheduledFor($c['requestedAt'])],
        'deletionRequest' => ['problem' => R::deletionRequestProblem($c['account'], $c['passwordOk'])],
        'login' => ['outcome' => R::loginOutcome($c['account'], $c['now'])],
        'due' => ['due' => R::isDue($c['deletion'], $c['now'])],
        'policy' => ['problem' => R::policyProblem($c['role'], $c['regulated'], $c['policy'])],
        'holdUntil' => ['until' => R::holdUntil($c['type'], $c['issuedAt'], $c['retention'])],
        'documentAction' => ['result' => R::documentAction($c['type'], $c['issuedAt'], $c['retention'], $c['now'])],
    };
}

echo "== As regras, sem banco (os casos de cases/, os mesmos do TypeScript) ==\n";
foreach (glob("{$root}/cases/*.json") ?: [] as $file) {
    $c = json_decode((string) file_get_contents($file), true);
    check(run_case($c) === $c['expect'], basename($file) . ': ' . $c['description']);
}
check(R::policyProblem('tenant_admin', true, R::defaultPolicy(true)) === null && R::policyProblem('tenant_admin', false, R::defaultPolicy(false)) === null, 'o padrão de cada tipo respeita o mínimo da lei, com e sem o MEC');
$codes = array_map(static fn () => R::newAnonCode(), range(1, 200));
check(count(array_filter($codes, [R::class, 'anonCodeValid'])) === 200 && count(array_unique($codes)) > 190, 'o código do "Anônimo" é sorteado no alfabeto sem I, L, O e U');

echo "\n== A cifra do CPF (sodium) ==\n";
$cipher = CpfCipher::fromBase64(CpfCipher::newKey());
$a = $cipher->encrypt('529.982.247-25');
$b = $cipher->encrypt('529.982.247-25');
check($cipher->decrypt($a) === '52998224725' && $a !== $b, 'cifra e decifra; o mesmo CPF dá dois textos diferentes (o nonce)');
check(!str_contains((string) base64_decode($a), '52998224725') && !str_contains($a, '982'), 'o texto guardado não tem os dígitos');
$wrong = CpfCipher::fromBase64(CpfCipher::newKey());
try {
    $wrong->decrypt($a);
    check(false, 'outra chave não decifra');
} catch (RuntimeException $e) {
    check($e->getMessage() === 'CPF_CIPHER_INVALID', 'outra chave não decifra (o banco vazado sem o arquivo de ambiente não expõe o CPF)');
}

/**
 * O roteiro inteiro, igual nos bancos da sessão e no MySQL.
 * @param array<int, Tenant> $tenants
 */
function scenario(string $where, Platform $platform, array $tenants, CpfCipher $cipher): void
{
    $svc = new PrivacyService($platform, $tenants, $cipher);
    $aurora = $tenants[1];
    $horizonte = $tenants[2];
    $now = '2027-01-04 12:00:00';
    $at = static fn (string $m): string => Demo::shift($now, $m);

    // O cadastro.
    check($svc->register(2, 'Ana Lima', 'ana@exemplo.test', 'segredo-123', ['birthdate' => '1996-05-10'], $now)['problem'] === 'BIRTHDATE_NOT_ALLOWED', "{$where}: a faculdade que não atende menores recusa a data de nascimento");
    $r = $svc->register(1, 'Ana Lima', 'ana@exemplo.test', 'segredo-123', ['birthdate' => '1996-05-10'], $now);
    $ana = (int) ($r['userId'] ?? 0);
    check($r['problem'] === null && $r['status'] === 'active' && $aurora->person($ana)['birthdate'] === '1996-05-10', "{$where}: a adulta entra ativa na escola que atende menores, com a data guardada no banco da instituição");
    check($svc->register(1, 'Outra Ana', 'ANA@exemplo.test', 'segredo-123', ['birthdate' => '1990-01-01'], $now)['problem'] === 'EMAIL_TAKEN', "{$where}: o mesmo e-mail não abre outra conta");
    $platform->addMembership($ana, 2);
    $horizonte->addPerson($ana, 'Ana Lima', null, 'active', 'robo-azul');
    $r = $svc->register(1, 'Bia Souza', 'bia@exemplo.test', 'segredo-123', ['birthdate' => '2011-09-12'], $now);
    $bia = (int) $r['userId'];
    check($r['status'] === 'pending_guardian' && !R::canEnroll($aurora->person($bia)['status']), "{$where}: a menor sem o responsável fica pendente e não se matricula");
    check($svc->addGuardian(1, $bia, ['name' => 'Marta Souza', 'cpf' => '529.982.247-24', 'consent' => true], $now) === 'CPF_INVALID', "{$where}: o CPF errado do responsável é recusado");
    check($svc->addGuardian(1, $bia, ['name' => 'Marta Souza', 'cpf' => '529.982.247-25', 'consent' => true], $now) === null && $aurora->person($bia)['status'] === 'active', "{$where}: com o aceite do responsável, a conta fica ativa");
    $g = $aurora->guardian($bia);
    check($g !== null && !str_contains($g['cpf_cipher'], '52998224725') && $svc->guardianView(1, $bia) === ['name' => 'Marta Souza', 'cpf' => '***.982.247-**', 'consentAt' => $now], "{$where}: o CPF fica cifrado no banco, e o admin o vê mascarado");
    check($svc->addGuardian(1, $ana, ['name' => 'Marta Souza', 'cpf' => '529.982.247-25', 'consent' => true], $now) === 'GUARDIAN_NOT_ALLOWED', "{$where}: a adulta não ganha responsável");

    // Os dados da Ana, nas duas instituições.
    $cert = $aurora->addDocument($ana, 'free_course_certificate', 'Certificado: Fotografia Básica', 'Ana Lima', $at('-2 years'));
    $recibo = $aurora->addDocument($ana, 'fiscal', 'Recibo: Fotografia Básica', 'Ana Lima', $at('-2 years'));
    $velho = $aurora->addDocument($ana, 'fiscal', 'Recibo: Desenho Livre', 'Ana Lima', $at('-7 years'));
    $aurora->addChat($ana, 'Alguém tem a lista da aula 3?', $at('-3 days'));
    $caio = $svc->register(1, 'Caio Reis', 'caio@exemplo.test', 'segredo-123', ['birthdate' => '1999-11-02'], $now)['userId'];
    $aurora->addChat((int) $caio, 'Tenho, Ana! Mando no privado.', $at('-3 days'));
    $aurora->addFile($ana, 'trabalho-final-ana.pdf', $at('-2 days'));
    $aurora->addProgress($ana, 'luz', $at('-2 years'));
    $aurora->addProgress($ana, 'cor', $at('-2 years'));
    $diploma = $horizonte->addDocument($ana, 'academic_record', 'Diploma: Tecnólogo em Gestão', 'Ana Lima', $at('-1 year'));
    $mensal = $horizonte->addDocument($ana, 'fiscal', 'Mensalidade: dezembro', 'Ana Lima', $at('-1 year'));
    $horizonte->addChat($ana, 'Obrigada pela revisão!', $at('-1 year'));

    // A política de guarda.
    check($svc->setPolicy(1, 'author', ['free_course_certificate' => 1], 'demo', $now) === 'FORBIDDEN', "{$where}: o autor não muda a guarda");
    check($svc->setPolicy(2, 'tenant_admin', ['academic_record' => 30], 'demo', $now) === 'RETENTION_BELOW_LEGAL_MINIMUM', "{$where}: a faculdade do MEC não tira o diploma do permanente");
    check($svc->setPolicy(1, 'tenant_admin', ['free_course_certificate' => 3], 'demo', $now) === null && $svc->policy(1) === ['academic_record' => 5, 'free_course_certificate' => 3, 'fiscal' => 5] && $svc->policy(2)['academic_record'] === 'permanent', "{$where}: a escola escolhe 3 anos para o certificado do curso livre; o resto fica no padrão");

    // O pedido, a carência e o login que cancela.
    check($svc->requestDeletion($ana, 'errada', $now)['problem'] === 'PASSWORD_INVALID', "{$where}: o pedido de exclusão pede a senha");
    $r = $svc->requestDeletion($ana, 'segredo-123', $now);
    check($r['problem'] === null && $r['scheduledFor'] === '2027-01-11 12:00:00', "{$where}: o pedido vira definitivo em 7 dias");
    check($svc->requestDeletion($ana, 'segredo-123', $now)['problem'] === 'ALREADY_REQUESTED', "{$where}: o pedido não se repete");
    $l = $svc->login('ana@exemplo.test', 'segredo-123', $at('+1 day'));
    check($l['problem'] === null && $l['cancelled'] === true && $platform->deletion($ana)['state'] === 'cancelled', "{$where}: entrar de novo na carência cancela a exclusão");
    $day1 = $at('+1 day');
    $due = Demo::shift($day1, '+7 days');
    check($svc->requestDeletion($ana, 'segredo-123', $day1)['scheduledFor'] === $due, "{$where}: depois de cancelada, a exclusão pode ser pedida de novo");
    check($svc->runDeletions(Demo::shift($due, '-1 second')) === [] && $platform->user($ana)['status'] === 'active', "{$where}: o Cron não apaga antes do prazo");
    check($svc->login('ana@exemplo.test', 'segredo-123', $due)['problem'] === 'ACCOUNT_DELETING', "{$where}: no prazo, o login não cancela mais (espera o Cron)");

    // O Cron cai no meio: a plataforma e a primeira instituição foram tratadas.
    try {
        $svc->runDeletions($due, 1);
        check(false, "{$where}: a queda simulada");
    } catch (RuntimeException $e) {
        check($e->getMessage() === 'SIMULATED_CRASH', "{$where}: o Cron cai depois da primeira instituição");
    }
    $d = $platform->deletion($ana);
    $code = (string) $d['anon_code'];
    $label = R::anonLabel($code);
    check($d['state'] === 'running' && R::anonCodeValid($code) && $platform->stepsDone($ana) === [1], "{$where}: o diário diz o que foi feito (a escola) e o pedido fica em andamento");
    check($platform->user($ana)['status'] === 'deleted' && $platform->user($ana)['display_name'] === $label && $platform->userIdByEmail('ana@exemplo.test') === null && $platform->sessionCount($ana) === 0, "{$where}: na plataforma, o nome vira \"{$label}\", o e-mail sai e as sessões caem");
    check($svc->login('ana@exemplo.test', 'segredo-123', $due)['problem'] === 'INVALID_CREDENTIALS', "{$where}: a conta apagada não entra");
    check($horizonte->person($ana)['display_name'] === 'Ana Lima', "{$where}: a faculdade ainda não foi tratada (não há FK entre os bancos)");
    check($svc->runDeletions(Demo::shift($due, '+5 minutes')) === [], "{$where}: antes de 10 min, outro Cron não pega o pedido em andamento");
    $resume = Demo::shift($due, '+11 minutes');
    $done = $svc->runDeletions($resume);
    check(count($done) === 1 && $done[0]['tenants'] === [2] && $done[0]['code'] === $code, "{$where}: a retomada trata só a faculdade, com o mesmo código");
    check($platform->deletion($ana)['state'] === 'done' && $platform->stepsDone($ana) === [1, 2], "{$where}: a exclusão termina, com as duas instituições no diário");

    // O que ficou em cada banco.
    $p = $aurora->person($ana);
    check($p['display_name'] === $label && $p['avatar'] === null && $p['birthdate'] === null && $horizonte->person($ana)['display_name'] === $label, "{$where}: o mesmo \"{$label}\" nas duas instituições, sem o avatar nem a data de nascimento");
    $chat = $aurora->chat();
    check($chat[0]['author'] === $label && $chat[0]['body'] === null && $chat[0]['removed_at'] !== null && $chat[1]['author'] === 'Caio Reis' && $chat[1]['body'] === 'Tenho, Ana! Mando no privado.', "{$where}: o texto do chat sai, assinado pelo Anônimo; a resposta do Caio fica");
    check(array_filter($aurora->files(), static fn (array $f): bool => $f['user_id'] === $ana) === [] && $aurora->progressCount($ana) === 2, "{$where}: os arquivos saem; o progresso fica, sem o nome (as estatísticas)");
    $c = $aurora->document($cert);
    check($c['holder_name'] === 'Ana Lima' && $c['hold_until'] === Demo::shift($at('-2 years'), '+3 years') && $c['anonymized_at'] === null, "{$where}: o certificado do curso livre continua com o nome até a guarda de 3 anos vencer");
    $rc = $aurora->document($recibo);
    check($rc['holder_name'] === 'Ana Lima' && $rc['hold_until'] === sprintf('%04d-01-01 00:00:00', (int) substr($at('-2 years'), 0, 4) + 6), "{$where}: o recibo fica até o 1º de janeiro, 5 anos depois do ano seguinte (CTN, art. 173)");
    check($aurora->document($velho)['holder_name'] === $label && $aurora->document($velho)['anonymized_at'] !== null, "{$where}: o recibo de 7 anos atrás, com a guarda vencida, vira Anônimo na hora");
    $dp = $horizonte->document($diploma);
    check($dp['holder_name'] === 'Ana Lima' && $dp['hold_permanent'] === 1 && $dp['hold_until'] === null, "{$where}: o diploma do MEC fica com o nome para sempre (a verificação pública continua valendo)");
    $before = [$aurora->documents(), $aurora->chat(), $aurora->person($ana)];
    $svc->anonymizeIn($aurora, $ana, $code, $resume);
    check([$aurora->documents(), $aurora->chat(), $aurora->person($ana)] === $before, "{$where}: tratar a escola de novo (a queda depois do COMMIT e antes do diário) não muda nada");
    check($svc->requestDeletion($ana, 'segredo-123', $resume)['problem'] === 'ACCOUNT_DELETED', "{$where}: a conta apagada não pede a exclusão de novo");
    $nova = $svc->register(1, 'Ana Lima', 'ana@exemplo.test', 'outra-senha-1', ['birthdate' => '1996-05-10'], $resume);
    check($nova['problem'] === null && $nova['userId'] !== $ana, "{$where}: o e-mail ficou livre para uma conta nova");

    // A guarda vencendo.
    check($svc->expireHolds(Demo::shift($resume, '+6 months')) === 0, "{$where}: em 6 meses, nada vence");
    check($svc->expireHolds(Demo::shift($at('-2 years'), '+3 years')) === 1 && $aurora->document($cert)['holder_name'] === $label, "{$where}: no dia em que os 3 anos vencem, o certificado vira Anônimo");
    check($svc->expireHolds('2100-01-01 00:00:00') === 2 && $aurora->document($recibo)['holder_name'] === $label && $horizonte->document($mensal)['holder_name'] === $label, "{$where}: os recibos e a mensalidade vencem no prazo fiscal");
    check($horizonte->document($diploma)['holder_name'] === 'Ana Lima', "{$where}: em 2100, o diploma continua com o nome");
    check($svc->expireHolds('2100-01-01 00:00:00') === 0, "{$where}: o Cron da guarda de novo não acha nada");
}

echo "\n== O roteiro nos bancos da sessão (a demo) ==\n";
$mem = ['platform' => [], 't1' => [], 't2' => []];
$mt1 = new MemoryTenant($mem['t1'], 1);
$mt1->configure('Escola Aurora (fictícia)', true, false);
$mt2 = new MemoryTenant($mem['t2'], 2);
$mt2->configure('Faculdade Horizonte (fictícia)', false, true);
scenario('sessão', new MemoryPlatform($mem['platform']), [1 => $mt1, 2 => $mt2], $cipher);

foreach (Mysql::targets() as $target) {
    $admin = Mysql::pdo($target, null);
    $version = (string) $admin->query('SELECT VERSION()')->fetchColumn();
    echo "\n== O roteiro no MySQL {$version}: um banco da plataforma e um por instituição ==\n";
    Mysql::reset($target, $root);
    [$platform, $tenants] = Mysql::stores($target);
    $tenants[1]->configure('Escola Aurora (fictícia)', true, false);
    $tenants[2]->configure('Faculdade Horizonte (fictícia)', false, true);
    $fks = (int) $admin->query("SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA LIKE 'spike\\_lh\\_%'")->fetchColumn();
    check($fks === 0, "MySQL {$version}: nenhuma FK entre os bancos (ADR-017)");
    scenario("MySQL {$version}", $platform, $tenants, $cipher);

    echo "\n== Dois Crons ao mesmo tempo, no MySQL {$version} ==\n";
    $svc = new PrivacyService($platform, $tenants, $cipher);
    $now = '2027-02-01 03:00:00';
    $ids = [];
    foreach (['davi', 'elis', 'fabio'] as $n) {
        $r = $svc->register(1, ucfirst($n), "{$n}@exemplo.test", 'segredo-123', ['birthdate' => '1990-01-01'], '2027-01-20 10:00:00');
        $id = (int) $r['userId'];
        $platform->addMembership($id, 2);
        $tenants[2]->addPerson($id, ucfirst($n), null, 'active', null);
        $tenants[1]->addDocument($id, 'free_course_certificate', 'Certificado', ucfirst($n), '2026-01-01 00:00:00');
        $svc->requestDeletion($id, 'segredo-123', '2027-01-20 10:00:00');
        $ids[] = $id;
    }
    $go = microtime(true) + 1.5;
    $procs = [];
    foreach ([1, 2] as $i) {
        $procs[$i] = proc_open([PHP_BINARY, "{$root}/scripts/cron-worker.php", "{$target['host']}:{$target['port']}", $now, (string) $go], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes[$i]);
    }
    $treated = [];
    foreach ([1, 2] as $i) {
        $out = (string) stream_get_contents($pipes[$i][1]);
        $err = (string) stream_get_contents($pipes[$i][2]);
        proc_close($procs[$i]);
        $j = json_decode($out, true);
        if (!is_array($j)) {
            echo "   saída do Cron {$i}: {$out} {$err}\n";
        }
        $treated = array_merge($treated, is_array($j) ? $j['treated'] : []);
    }
    sort($treated);
    check($treated === $ids, 'cada conta foi tratada por um Cron só (o UPDATE condicional do claim)');
    $steps = (int) Mysql::pdo($target, Mysql::PLATFORM_DB)->query('SELECT COUNT(*) FROM spike_lh_deletion_steps WHERE user_id IN (' . implode(',', $ids) . ')')->fetchColumn();
    $states = array_unique(array_map(static fn (int $id): string => (string) $platform->deletion($id)['state'], $ids));
    check($steps === 6 && $states === ['done'], 'o diário tem as 2 instituições de cada uma, e as três terminaram');
    $labels = array_map(static fn (int $id): string => (string) $tenants[1]->person($id)['display_name'], $ids);
    check(count(array_filter($labels, static fn (string $l): bool => str_starts_with($l, 'Anônimo #'))) === 3, 'as três viraram Anônimo na escola');
}
if (Mysql::targets() === []) {
    echo "\n⚠️  Sem LEGAL_HOLD_MYSQL_TARGETS (ou SPIKE_MYSQL_HOST) e SPIKE_MYSQL_ROOT_PASS: o MySQL não foi testado.\n";
}

echo "\n== Os endpoints da demo (php -S) ==\n";
$port = 18000 + random_int(0, 999);
$server = proc_open([PHP_BINARY, '-S', "127.0.0.1:{$port}", '-t', "{$root}/public"], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
    usleep(100000);
}
$cookie = '';
$raw = [];
$http = static function (?array $json, string $method = 'POST') use ($port, &$cookie, &$raw): array {
    // Sem o curl (a extensão nem sempre está no PHP local): o cliente HTTP do próprio PHP.
    $headers = "Content-Type: application/json\r\n" . ($cookie !== '' ? "Cookie: {$cookie}\r\n" : '');
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => $headers, 'content' => $json !== null ? json_encode($json) : '', 'ignore_errors' => true, 'timeout' => 10]]);
    $body = (string) @file_get_contents("http://127.0.0.1:{$port}/api.php", false, $ctx);
    $lines = function_exists('http_get_last_response_headers') ? (http_get_last_response_headers() ?? []) : ($http_response_header ?? []);
    $code = preg_match('#^HTTP/\S+ (\d{3})#', (string) ($lines[0] ?? ''), $m) === 1 ? (int) $m[1] : 0;
    $head = implode("\r\n", $lines);
    if (preg_match('/Set-Cookie: (SPIKELEGALHOLD=[^;]+)/i', $head, $m)) {
        $cookie = $m[1];
    }
    $raw[] = $body;
    return [$code, json_decode($body, true), $head];
};
try {
    [$c, $r, $head] = $http(null, 'GET');
    $ana = null;
    foreach ($r['state']['users'] ?? [] as $u) {
        $ana = $u['email'] === 'ana@exemplo.test' ? $u : $ana;
    }
    check($c === 200 && $ana !== null && count($r['state']['tenants']) === 2 && stripos($head, 'Cache-Control: no-store') !== false, 'a demo começa com as duas instituições e a Ana, sem cache');
    $bia = null;
    foreach ($r['state']['tenants'][0]['people'] as $p) {
        $bia = $p['name'] === 'Bia Souza' ? $p : $bia;
    }
    check($bia !== null && $bia['status'] === 'pending_guardian' && $bia['canEnroll'] === false, 'a Bia, de 15 anos, começa pendente');
    [$c, $r] = $http(['action' => 'guardian', 'tenant' => 1, 'userId' => $bia['userId'], 'name' => 'Marta Souza', 'cpf' => '111.444.777-35', 'consent' => true]);
    $biaNow = array_values(array_filter($r['state']['tenants'][0]['people'], static fn (array $p): bool => $p['userId'] === $bia['userId']))[0];
    check($c === 200 && $biaNow['status'] === 'active' && $biaNow['guardian']['cpf'] === '***.444.777-**', 'o responsável aceita: a Bia fica ativa, e o admin vê o CPF mascarado');
    check($http(['action' => 'register', 'tenant' => 2, 'name' => 'Gil', 'email' => 'gil@exemplo.test', 'password' => 'segredo-123', 'birthdate' => '2000-01-01'])[1]['error']['code'] === 'BIRTHDATE_NOT_ALLOWED', 'a faculdade recusa a data de nascimento (422)');
    [$c, $r] = $http(['action' => 'register', 'tenant' => 1, 'name' => 'Hugo', 'email' => 'hugo@exemplo.test', 'password' => 'segredo-123', 'birthdate' => '2012-03-03', 'guardian' => ['name' => 'Iara', 'cpf' => '52998224725', 'consent' => true]]);
    check($c === 200 && $r['data']['status'] === 'active' && $r['data']['minor'] === true, 'o menor com o responsável já no cadastro entra ativo');
    check($http(['action' => 'policy', 'tenant' => 2, 'role' => 'tenant_admin', 'policy' => ['academic_record' => 10]])[1]['error']['code'] === 'RETENTION_BELOW_LEGAL_MINIMUM', 'a guarda abaixo da lei é recusada');
    check($http(['action' => 'request_deletion', 'userId' => $ana['id'], 'password' => 'errada'])[0] === 401, 'sem a senha, o pedido é recusado (401)');
    [$c, $r] = $http(['action' => 'request_deletion', 'userId' => $ana['id'], 'password' => Demo::PASSWORD]);
    check($c === 200 && isset($r['data']['scheduledFor']), 'a Ana pede a exclusão');
    [$c, $r] = $http(['action' => 'login', 'email' => 'ana@exemplo.test', 'password' => Demo::PASSWORD]);
    check($c === 200 && $r['data']['cancelled'] === true && $r['data']['termsOutdated'] === true, 'o login na carência cancela, e pede o aceite dos termos novos');
    $http(['action' => 'accept_terms', 'userId' => $ana['id']]);
    $http(['action' => 'request_deletion', 'userId' => $ana['id'], 'password' => Demo::PASSWORD]);
    $http(['action' => 'clock', 'step' => '7d']);
    [$c, $r] = $http(['action' => 'cron', 'crash' => true]);
    check($c === 200 && $r['data']['crashed'] === true, 'o Cron cai no meio');
    [, $r] = $http(['action' => 'cron']);
    check(($r['data']['deleted'] ?? null) === [], 'logo depois, a retomada ainda não vem');
    $http(['action' => 'clock', 'step' => '1h']);
    [$c, $r] = $http(['action' => 'cron']);
    $u = array_values(array_filter($r['state']['users'], static fn (array $u): bool => $u['id'] === $ana['id']))[0];
    check($c === 200 && count($r['data']['deleted']) === 1 && $u['status'] === 'deleted' && $u['deletion']['state'] === 'done' && $u['deletion']['steps'] === [1, 2], 'uma hora depois, o Cron retoma e termina');
    $docs = array_merge($r['state']['tenants'][0]['documents'], $r['state']['tenants'][1]['documents']);
    $byTitle = array_column($docs, null, 'title');
    check($byTitle['Diploma: Tecnólogo em Gestão']['holder'] === 'Ana Lima' && $byTitle['Diploma: Tecnólogo em Gestão']['state'] === 'permanent' && str_starts_with($byTitle['Recibo: Desenho Livre']['holder'], 'Anônimo #'), 'o diploma fica com o nome para sempre; o recibo vencido vira Anônimo');
    $http(['action' => 'clock', 'step' => '5y']);
    [, $r] = $http(['action' => 'cron']);
    check(($r['data']['expired'] ?? 0) >= 2, 'cinco anos depois, o Cron da guarda anonimiza o que venceu');
    check($http(['action' => 'clock', 'step' => '100y'])[0] === 400 && $http(['action' => 'guardian', 'tenant' => 1, 'userId' => '1'])[0] === 400, 'o pedido fora do formato: 400');
    check($http(['action' => 'login'], 'PUT')[0] === 405, 'outro método: 405');
    $all = implode("\n", $raw);
    check(!str_contains($all, '52998224725') && !str_contains($all, '11144477735') && !str_contains($all, '111.444.777-35') && !str_contains($all, 'cpf_cipher'), 'nenhuma resposta leva o CPF em claro nem o cifrado');
} finally {
    proc_terminate($server);
}

echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
exit($failed ? 1 : 0);
