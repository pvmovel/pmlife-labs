<?php
declare(strict_types=1);

// Prova o spike da US89: a venda avulsa com o Asaas, o split e o webhook idempotente.
// - Sem rede: as regras (os mesmos casos de cases/ que o TypeScript roda), a cifra da chave e o roteiro inteiro com o
//   FakeGateway, na store de arquivo (a da demo).
// - Com o MySQL (SALES_MYSQL_TARGETS ou SPIKE_MYSQL_HOST, e SPIKE_MYSQL_ROOT_PASS): o mesmo roteiro no PdoStore, em
//   cada servidor da lista (no CI, o 8.4 e o 5.7), e o webhook repetido em duas conexões ao mesmo tempo.
// - Os endpoints da demo e o webhook pelo servidor embutido do PHP, com o FakeGateway.
// - Com ASAAS_SANDBOX_API_KEY no ambiente (só o CI, pelo segredo do repositório): o ciclo de verdade no sandbox do
//   Asaas. A saída deste script vai para a página pública do item: ela nunca mostra a chave nem um identificador.
// ATENÇÃO: o script apaga e recria o banco spike_sales. Use um MySQL de teste.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Sales\AsaasGateway;
use Spike\Sales\Demo;
use Spike\Sales\FakeGateway;
use Spike\Sales\FileStore;
use Spike\Sales\GatewayError;
use Spike\Sales\KeyCipher;
use Spike\Sales\PdoStore;
use Spike\Sales\SalesRules as R;
use Spike\Sales\SalesService;
use Spike\Sales\SalesStore;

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

/** O resultado da regra para o caso, no mesmo formato do "expect" (o mesmo switch do src/sales.test.ts). */
function run_case(array $c): array
{
    return match ($c['action']) {
        'offer' => ['problem' => R::offerProblem($c['offer'])],
        'discount' => ['percent' => R::discountPercent($c['offer'])],
        'apiValue' => ['value' => R::apiValue($c['cents'])],
        'centsFromApi' => ['cents' => R::centsFromApi($c['value'])],
        'formatBrl' => ['text' => R::formatBrl($c['cents'])],
        'revshare' => ['problem' => R::revshareProblem($c['bp'])],
        'splitPercent' => ['percent' => R::splitPercent($c['bp'])],
        'split' => ['split' => R::split($c['cents'], $c['bp'])],
        'buyer' => R::buyer($c['input']),
        'transition' => ['result' => R::transition($c['current'], $c['event'])],
        'accessUntil' => ['until' => R::accessUntil($c['paidAt'], $c['accessDays'])],
        'hasAccess' => ['access' => R::hasAccess($c['state'], $c['until'], $c['now'])],
        'limit' => ['problem' => R::limitProblem($c['inSession'], $c['today'])],
    };
}

function tmpdir(string $name): string
{
    $dir = sys_get_temp_dir() . '/spike-asaas-' . $name . '-' . bin2hex(random_bytes(4));
    mkdir($dir, 0700, true);
    return $dir;
}

echo "== As regras, sem rede (os casos de cases/, os mesmos do TypeScript) ==\n";
foreach (glob("{$root}/cases/*.json") ?: [] as $file) {
    $c = json_decode((string) file_get_contents($file), true);
    check(run_case($c) === $c['expect'], basename($file) . ': ' . $c['description']);
}
check(array_diff(array_values(R::STATUS_EVENT), array_keys(R::EVENT_STATE)) === [], 'todo status da consulta vira um evento que a máquina conhece');
$roundTrip = true;
foreach ([1, 99, 100, 1990, 14990, 123456, R::MAX_CENTS] as $cents) {
    $roundTrip = $roundTrip && R::centsFromApi(R::apiValue($cents)) === $cents && R::centsFromApi((float) R::apiValue($cents)) === $cents;
}
check($roundTrip, 'o valor da API e os centavos vão e voltam sem perder um centavo (em texto e em número)');
$cpfs = array_map(static fn () => Demo::randomCpf(), range(1, 100));
check(count(array_filter($cpfs, [R::class, 'cpfValid'])) === 100 && count(array_unique($cpfs)) > 95, 'o CPF fictício da demo é sorteado com os dígitos verificadores certos');

echo "\n== A chave da instituição cifrada (sodium) ==\n";
$cipher = KeyCipher::fromBase64(KeyCipher::newKey());
$a = $cipher->encrypt('fake_inst_key_1');
check($cipher->decrypt($a) === 'fake_inst_key_1' && $a !== $cipher->encrypt('fake_inst_key_1') && !str_contains((string) base64_decode($a), 'fake_inst'), 'cifra e decifra; o texto guardado não tem a chave; o nonce muda a cada vez');
try {
    KeyCipher::fromBase64(KeyCipher::newKey())->decrypt($a);
    check(false, 'outra chave mestra não decifra');
} catch (RuntimeException $e) {
    check($e->getMessage() === 'CIPHER_INVALID', 'outra chave mestra não decifra');
}

echo "\n== O token do webhook (as regras do Asaas desde março de 2026) ==\n";
check(!SalesService::tokenIsStrong(str_repeat('ab', 10) . 'x123' . str_repeat('cd', 10)) && !SalesService::tokenIsStrong(str_repeat('ab', 10) . 'x987' . str_repeat('cd', 10)) && !SalesService::tokenIsStrong(str_repeat('ab', 10) . 'xAaaA' . str_repeat('cd', 10)) && !SalesService::tokenIsStrong('curto1') && SalesService::tokenIsStrong(str_repeat('ab', 10) . 'x135' . str_repeat('cd', 10)), 'as regras recusam a sequência numérica (123, 987), os 4 caracteres iguais seguidos e o token curto; 135 passa');
$tokensOk = true;
for ($i = 0; $i < 300; $i++) {
    $k = bin2hex(random_bytes(20));
    $t = SalesService::webhookToken($k);
    $tokensOk = $tokensOk && strlen($t) === 64 && ctype_alnum($t) && SalesService::tokenIsStrong($t) && $t === SalesService::webhookToken($k) && !str_contains($t, $k);
}
check($tokensOk, 'o token de 300 chaves sorteadas passa nas regras, só com letras e números, e sai igual a cada vez (o webhook.php refaz o mesmo)');
check(array_diff(R::WEBHOOK_EVENTS, array_keys(R::EVENT_STATE)) === [] && !in_array('PAYMENT_RECEIVED_IN_CASH', R::WEBHOOK_EVENTS, true) && count(R::WEBHOOK_EVENTS) === count(R::EVENT_STATE) - 1, 'o webhook assina todo evento que muda a compra, menos o PAYMENT_RECEIVED_IN_CASH (o Asaas recusa esse nome no cadastro)');
$apiSource = (string) file_get_contents(dirname(__DIR__) . '/public/api.php');
check(preg_match('/\$fail\(50[24]\b/', $apiSource) === 0, 'a API nunca responde 502 nem 504 (o Cloudflare troca essas respostas pela página dele, e a tela perderia o motivo)');

/**
 * O roteiro da venda com o FakeGateway, numa store. Os eventos saem do falso no formato do webhook do Asaas e entram
 * pelo SalesService::webhook, como o webhook.php faria.
 */
function scenario(SalesStore $store, string $label, bool $sandboxRoles = false): void
{
    $fake = new FakeGateway();
    $service = new SalesService($store, $fake, KeyCipher::fromBase64(KeyCipher::newKey()), FakeGateway::PMLIFE_KEY, Demo::REVSHARE_BP, $sandboxRoles);
    $token = SalesService::webhookToken(FakeGateway::PMLIFE_KEY);
    $deliver = static function () use ($fake, $service, $token): array {
        $out = [];
        foreach ($fake->drainWebhooks() as $evt) {
            $out[] = [$evt, $service->webhook($token, json_decode((string) json_encode($evt), true), Demo::now())];
        }
        return $out;
    };
    foreach (Demo::OFFERS as $id => $o) {
        $store->saveOffer(Demo::AURORA, $id, $o['title'], $o['offer']);
    }
    $now = Demo::now();
    check($service->buy(Demo::AURORA, 'git-basico', ['name' => 'Ana Lima', 'cpf' => '52998224725', 'minor' => false], str_repeat('a', 32), $now)['problem'] === 'INSTITUTION_NOT_READY', "{$label}: sem a conta da escola no gateway, a compra espera");
    $first = $service->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), 'https://fake.invalid/webhook.php');
    $again = $service->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), 'https://fake.invalid/webhook.php');
    $inst = $store->institution(Demo::AURORA);
    if ($sandboxRoles) {
        check($first['created'] && !$again['created'] && $first['walletId'] === 'wallet_pmlife' && str_starts_with($first['pmlifeWalletId'], 'wallet_inst_') && $fake->webhookCount(FakeGateway::PMLIFE_KEY) === 1 && !str_contains((string) json_encode($inst), FakeGateway::PMLIFE_KEY), "{$label}: no sandbox, a conta principal faz a escola (com o webhook, uma vez só) e a subconta faz a plataforma; a chave de quem emite fica cifrada");
        $other = new SalesService(new FileStore(tmpdir('reuse') . '/sales.json'), $fake, KeyCipher::fromBase64(KeyCipher::newKey()), FakeGateway::PMLIFE_KEY, Demo::REVSHARE_BP, true);
        $reused = $other->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), null);
        check($reused['created'] && $reused['pmlifeWalletId'] === $first['pmlifeWalletId'], "{$label}: num banco novo (como cada CI), a subconta que já existe no sandbox é reaproveitada, sem criar outra");
    } else {
        check($first['created'] && !$again['created'] && $first['pmlifeWalletId'] === 'wallet_pmlife' && !str_contains((string) json_encode($inst), 'fake_inst_key'), "{$label}: a subconta da escola nasce uma vez só, e a chave dela fica cifrada");
    }

    $session = str_repeat('b', 32);
    $adult = $service->buy(Demo::AURORA, 'git-basico', ['name' => 'Ana Lima', 'cpf' => '529.982.247-25', 'minor' => false], $session, $now);
    $p = $adult['purchase'];
    check($adult['problem'] === null && $p['state'] === 'pending' && $p['amount_cents'] === 19990 && $p['buyer_cpf_mask'] === '***.982.247-**' && str_starts_with((string) $p['payment_id'], 'pay_'), "{$label}: a compra do adulto nasce pendente, com o valor em centavos e só o CPF mascarado");
    $minor = $service->buy(Demo::AURORA, 'sql-pratico', ['name' => 'Bia Souza', 'minor' => true, 'guardian' => ['name' => 'Marta Souza', 'cpf' => '111.444.777-35']], $session, $now);
    check($minor['problem'] === null && $minor['purchase']['payer'] === 'guardian' && $minor['purchase']['buyer_name'] === 'Marta Souza' && $minor['purchase']['amount_cents'] === 7990, "{$label}: para o menor, quem paga é o responsável, e a promoção no piso vale");
    check($service->buy(Demo::AURORA, 'git-basico', ['name' => 'Bia Souza', 'minor' => true], $session, $now)['problem'] === 'GUARDIAN_REQUIRED', "{$label}: o menor sem responsável não compra");
    $service->buy(Demo::AURORA, 'git-basico', ['name' => 'Caio Rocha', 'cpf' => '11144477735', 'minor' => false], $session, $now);
    check($service->buy(Demo::AURORA, 'git-basico', ['name' => 'Caio Rocha', 'cpf' => '11144477735', 'minor' => false], $session, $now)['problem'] === 'SESSION_LIMIT', "{$label}: a quarta compra da sessão é recusada");
    $created = $deliver();
    check(count($created) === 3 && array_unique(array_map(static fn (array $r): string => $r[1]['result'], $created)) === ['unchanged'], "{$label}: o evento \"criada\" de cada cobrança chega e não muda nada");

    check($service->confirmSandbox($p['id'], str_repeat('c', 32)) === 'PURCHASE_NOT_FOUND', "{$label}: outra sessão não mexe na compra");
    check($service->refund($p['id'], $session) === 'NOT_PAID', "{$label}: a compra pendente não pode ser estornada");
    $service->confirmSandbox($p['id'], $session);
    $paidEvents = $deliver();
    $after = $store->purchase($p['id']);
    check(array_map(static fn (array $r): string => $r[1]['result'], $paidEvents) === ['paid', 'unchanged'] && $after['state'] === 'paid' && R::hasAccess('paid', $after['access_until'], $now) && $after['access_until'] === R::accessUntil(substr((string) $after['updated_at'], 0, 19), 365), "{$label}: o webhook do pagamento confirmado libera a matrícula por 365 dias; o \"recebido\" que vem depois não muda nada");
    [$evt] = $paidEvents[0];
    check($service->webhook($token, $evt, Demo::now())['result'] === 'duplicate', "{$label}: o mesmo evento de novo não aplica nada (o id já está gravado)");
    check($service->webhook('token-errado-' . str_repeat('x', 40), $evt, Demo::now())['status'] === 401 && $service->webhook(null, $evt, Demo::now())['status'] === 401, "{$label}: sem o token certo, 401");
    check($service->webhook($token, ['id' => 'evt_x', 'event' => 'PAYMENT_CONFIRMED', 'payment' => ['id' => 'pay_de_outra_loja']], Demo::now()) === ['status' => 200, 'result' => 'unknown_payment'], "{$label}: o evento de uma cobrança que não é desta loja responde 200 (o Asaas não pausa a fila)");
    check($service->webhook($token, ['id' => 'evt_atrasado', 'event' => 'PAYMENT_CREATED', 'payment' => ['id' => $p['payment_id']]], Demo::now())['result'] === 'unchanged' && $store->purchase($p['id'])['state'] === 'paid', "{$label}: o \"criada\" atrasado não volta a compra atrás");
    check($service->webhook($token, ['event' => 'PAYMENT_CONFIRMED'], Demo::now())['status'] === 400, "{$label}: o evento sem id é recusado (400)");
    $rec = $service->reconcile($p['id'], Demo::now());
    $after = $store->purchase($p['id']);
    $net = 19990 - FakeGateway::FEE_CENTS;
    check($rec['result'] === 'unchanged' && $after['net_cents'] === $net && $after['pmlife_cents'] === intdiv($net * Demo::REVSHARE_BP, 10_000), "{$label}: a reconciliação guarda o líquido e a parte do PMLife que o gateway calculou (10% do líquido)");

    check($service->refund($p['id'], $session) === null && $store->purchase($p['id'])['state'] === 'refunding', "{$label}: o pedido de estorno aceito já tira o acesso (refunding), antes do webhook");
    check(array_map(static fn (array $r): string => $r[1]['result'], $deliver()) === ['refunded'], "{$label}: o estorno chega pelo webhook");
    $after = $store->purchase($p['id']);
    check($after['state'] === 'refunded' && !R::hasAccess('refunded', $after['access_until'], $now) && !$after['revoke_certificate'], "{$label}: o estorno tira o acesso, sem revogar o certificado");
    check($service->webhook($token, ['id' => 'evt_atrasado_2', 'event' => 'PAYMENT_RECEIVED', 'payment' => ['id' => $p['payment_id']]], Demo::now())['result'] === 'unchanged', "{$label}: o pagamento atrasado não devolve o acesso ao estornado");

    $m = $minor['purchase'];
    $service->confirmSandbox($m['id'], $session);
    $deliver();
    $fake->chargeback((string) $m['payment_id']);
    $deliver();
    $after = $store->purchase($m['id']);
    check($after['state'] === 'chargeback' && $after['revoke_certificate'] === true, "{$label}: o chargeback tira o acesso e marca a revogação do certificado (US98)");
    $all = (string) json_encode($store->purchasesOf($session));
    check(!str_contains($all, '52998224725') && !str_contains($all, '11144477735') && !str_contains($all, 'fake_inst_key'), "{$label}: a store não tem nenhum CPF inteiro nem a chave da escola em claro");
}

echo "\n== O roteiro com o gateway falso, na store de arquivo (a da demo) ==\n";
$dir = tmpdir('file');
$fileStore = new FileStore("{$dir}/data/sales.json");
scenario($fileStore, 'arquivo');
scenario(new FileStore(tmpdir('roles') . '/sales.json'), 'arquivo, papéis do sandbox', true);
check((fileperms("{$dir}/data") & 0777) === 0700 && (fileperms("{$dir}/data/sales.json") & 0777) === 0600, 'arquivo: a pasta nasce com 700 e o arquivo com 600');

echo "\n== O mesmo roteiro no MySQL (o PdoStore) ==\n";
$targets = trim((string) (getenv('SALES_MYSQL_TARGETS') ?: (getenv('SPIKE_MYSQL_HOST') ? getenv('SPIKE_MYSQL_HOST') . ':' . (getenv('SPIKE_MYSQL_PORT') ?: '3306') : '')));
if ($targets === '' || getenv('SPIKE_MYSQL_ROOT_PASS') === false) {
    echo "⚠️  Sem SALES_MYSQL_TARGETS (ou SPIKE_MYSQL_HOST) e SPIKE_MYSQL_ROOT_PASS: o MySQL não foi testado.\n";
} else {
    foreach (preg_split('/\s+/', $targets) ?: [] as $t) {
        [$host, $port] = array_pad(explode(':', $t, 2), 2, '3306');
        $connect = static function (?string $db) use ($host, $port): PDO {
            $pdo = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $host, (int) $port) . ($db === null ? '' : ";dbname={$db}"), (string) (getenv('SPIKE_MYSQL_ROOT_USER') ?: 'root'), (string) getenv('SPIKE_MYSQL_ROOT_PASS'), [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]);
            $pdo->exec("SET time_zone = '+00:00'");
            return $pdo;
        };
        $admin = $connect(null);
        $version = (string) $admin->query('SELECT VERSION()')->fetchColumn();
        $admin->exec('DROP DATABASE IF EXISTS spike_sales');
        $admin->exec('CREATE DATABASE spike_sales CHARACTER SET utf8mb4');
        $pdo = $connect('spike_sales');
        foreach (glob("{$root}/migrations/mysql/*.sql") ?: [] as $file) {
            $sql = (string) preg_replace('/^--.*$/m', '', (string) file_get_contents($file));
            foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) {
                $pdo->exec($stmt);
            }
        }
        $label = 'MySQL ' . explode('-', $version)[0];
        scenario(new PdoStore($pdo), $label);
        $one = new PdoStore($connect('spike_sales'));
        $two = new PdoStore($connect('spike_sales'));
        $results = [];
        foreach ([$one, $two] as $s) {
            $results[] = $s->recordEvent('evt_concorrente', Demo::AURORA, 'pay_x', 'PAYMENT_CONFIRMED', Demo::now());
        }
        check($results === [true, false], "{$label}: o mesmo evento em duas conexões grava uma vez só (a chave primária)");
        $tables = $pdo->query("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'spike_sales' AND column_name = 'tenant_id'")->fetchColumn();
        check((int) $tables === 4, "{$label}: as 4 tabelas têm tenant_id");
    }
}

echo "\n== Os endpoints da demo e o webhook (php -S, com o gateway falso) ==\n";
$serve = static function (array $env) use ($root): array {
    $port = 18000 + random_int(0, 999);
    $proc = proc_open([PHP_BINARY, '-S', "127.0.0.1:{$port}", '-t', "{$root}/public"], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes, null, $env);
    for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
        usleep(100000);
    }
    return [$proc, $port];
};
$fakeDir = tmpdir('http');
$home = tmpdir('home');
[$server, $port] = $serve(['SPIKE_ASAAS_FAKE_DIR' => $fakeDir, 'HOME' => $home, 'PATH' => (string) getenv('PATH')]);
$cookie = '';
$raw = [];
$http = static function (string $path, ?array $json, string $method = 'POST', array $headers = []) use (&$port, &$cookie, &$raw): array {
    $h = ($json !== null ? "Content-Type: application/json\r\n" : '') . ($cookie !== '' ? "Cookie: {$cookie}\r\n" : '');
    foreach ($headers as $k => $v) {
        $h .= "{$k}: {$v}\r\n";
    }
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => $h, 'content' => $json !== null ? json_encode($json) : '', 'ignore_errors' => true, 'timeout' => 10]]);
    $body = (string) @file_get_contents("http://127.0.0.1:{$port}/{$path}", false, $ctx);
    $lines = function_exists('http_get_last_response_headers') ? (http_get_last_response_headers() ?? []) : ($http_response_header ?? []);
    $code = preg_match('#^HTTP/\S+ (\d{3})#', (string) ($lines[0] ?? ''), $m) === 1 ? (int) $m[1] : 0;
    $head = implode("\r\n", $lines);
    if (preg_match('/Set-Cookie: (SPIKEASAAS=[^;]+)/i', $head, $m)) {
        $cookie = $m[1];
    }
    $raw[] = $body;
    return [$code, json_decode($body, true), $head];
};
$fake = new FakeGateway("{$fakeDir}/gateway.json");
$token = SalesService::webhookToken(FakeGateway::PMLIFE_KEY);
$deliver = static function () use ($fake, $http, $token): array {
    $codes = [];
    foreach ($fake->drainWebhooks() as $evt) {
        [$c, $r] = $http('webhook.php', $evt, 'POST', ['asaas-access-token' => $token]);
        $codes[] = $c . ':' . ($r['result'] ?? '');
    }
    return $codes;
};
try {
    [$c, $r, $head] = $http('api.php', null, 'GET');
    check($c === 200 && $r['state']['mode'] === 'fake' && count($r['state']['offers']) === 2 && $r['state']['purchases'] === [] && stripos($head, 'Cache-Control: no-store') !== false, 'a loja abre com as 2 ofertas, sem compras e sem cache');
    $sql = array_values(array_filter($r['state']['offers'], static fn (array $o): bool => $o['id'] === 'sql-pratico'))[0];
    check($sql['current'] === 'R$ 79,90' && $sql['full'] === 'R$ 149,90' && $sql['atFloor'] === true && $sql['discount'] === 46 && $sql['access'] === null, 'a promoção mostra o cheio, o atual no piso, o desconto e o acesso vitalício');
    check(str_starts_with((string) $r['state']['profiles']['adult']['cpf'], '***.') && str_starts_with((string) $r['state']['profiles']['minor']['guardian']['cpf'], '***.') && $r['state']['profiles']['minor']['cpf'] === null, 'os compradores fictícios aparecem com o CPF mascarado, e o menor sem CPF');
    [$c, $r] = $http('api.php', ['action' => 'buy', 'offer' => 'git-basico', 'profile' => 'adult']);
    $purchase = $r['data']['purchase'] ?? '';
    check($c === 200 && $r['data']['institution'] === 'created' && $r['state']['institutionReady'] === true && $r['state']['purchases'][0]['state'] === 'pending' && str_starts_with((string) $r['state']['purchases'][0]['invoiceUrl'], 'https://'), 'a primeira compra cria a subconta (no sandbox, a da plataforma) e a cobrança da escola, com o link da fatura');
    [$c, $r] = $http('api.php', ['action' => 'buy', 'offer' => 'sql-pratico', 'profile' => 'minor']);
    $second = array_values(array_filter($r['state']['purchases'], static fn (array $p): bool => $p['id'] === ($r['data']['purchase'] ?? '')));
    check($c === 200 && $r['data']['institution'] === 'known' && ($second[0]['payer'] ?? null) === 'guardian', 'a segunda reaproveita a subconta; para o menor, paga o responsável');
    check($deliver() === ['200:unchanged', '200:unchanged'], 'os eventos "criada" chegam ao webhook.php com o token: 200');
    [$c] = $http('api.php', ['action' => 'simulate', 'purchase' => $purchase]);
    check($c === 200 && $deliver() === ['200:paid', '200:unchanged'], 'simular o pagamento: o webhook do Asaas libera a matrícula');
    [, $r] = $http('api.php', null, 'GET');
    $mine = array_values(array_filter($r['state']['purchases'], static fn (array $p): bool => $p['id'] === $purchase))[0];
    check($mine['state'] === 'paid' && $mine['access'] === true && $mine['until'] !== null, 'a tela vê a compra paga, com o acesso até a data');
    [$c, $r] = $http('api.php', ['action' => 'sync', 'purchase' => $purchase]);
    $mine = array_values(array_filter($r['state']['purchases'], static fn (array $p): bool => $p['id'] === $purchase))[0];
    check($c === 200 && $mine['pmlife'] === 'R$ 19,89' && $mine['net'] === 'R$ 198,91', 'conferir no gateway traz o líquido e a parte do PMLife (10% de R$ 198,91, depois da tarifa de R$ 0,99)');
    $replay = $fake->drainWebhooks();
    check($replay === [], 'nada pendente no falso depois da entrega');
    [$c, $r] = $http('webhook.php', ['id' => 'evt_sem_token', 'event' => 'PAYMENT_REFUNDED', 'payment' => ['id' => 'pay_1']]);
    check($c === 401 && $r['error']['code'] === 'TOKEN_INVALID', 'o webhook sem o token: 401');
    check($http('webhook.php', null, 'GET')[0] === 405, 'o webhook por GET: 405');
    [$c] = $http('api.php', ['action' => 'refund', 'purchase' => $purchase]);
    check($c === 200 && $deliver() === ['200:refunded'], 'o estorno chega pelo webhook e tira o acesso');
    $http('api.php', ['action' => 'buy', 'offer' => 'git-basico', 'profile' => 'adult']);
    [$c, $r] = $http('api.php', ['action' => 'buy', 'offer' => 'git-basico', 'profile' => 'adult']);
    check($c === 429 && $r['error']['code'] === 'SESSION_LIMIT', 'a quarta compra da sessão: 429');
    check($http('api.php', ['action' => 'refund', 'purchase' => 'nao-e-um-id'])[0] === 400 && $http('api.php', ['action' => 'sync', 'purchase' => str_repeat('f', 32)])[0] === 404, 'a compra fora do formato: 400; a de outra sessão: 404');
    check($http('api.php', ['action' => 'buy'], 'PUT')[0] === 405, 'outro método: 405');
    $all = implode("\n", $raw);
    check(!preg_match('/(?<![0-9a-f])\d{11}(?![0-9a-f])/', $all) && !str_contains($all, 'fake_inst_key') && !str_contains($all, FakeGateway::PMLIFE_KEY) && !str_contains($all, 'api_key_cipher'), 'nenhuma resposta leva um CPF inteiro, a chave da escola, a do PMLife ou a cifrada');
} finally {
    proc_terminate($server);
}
[$server, $port] = $serve(['HOME' => tmpdir('empty'), 'PATH' => (string) getenv('PATH')]);
try {
    check($http('api.php', null, 'GET')[0] === 503 && $http('webhook.php', ['id' => 'x'], 'POST', ['asaas-access-token' => 'x'])[0] === 503, 'sem a chave do sandbox no servidor: 503 ASAAS_UNAVAILABLE na API e no webhook');
} finally {
    proc_terminate($server);
}

echo "\n== O ciclo de verdade no sandbox do Asaas ==\n";
$sandboxKey = getenv('ASAAS_SANDBOX_API_KEY');
if (!is_string($sandboxKey) || $sandboxKey === '') {
    echo "⚠️  Sem ASAAS_SANDBOX_API_KEY (só o CI tem, pelo segredo do repositório; num PR de fork, não): o sandbox não foi testado.\n";
} else {
    $gateway = new AsaasGateway();
    $store = new FileStore(tmpdir('sandbox') . '/sales.json');
    $sandboxCipher = KeyCipher::fromBase64(KeyCipher::newKey());
    $service = new SalesService($store, $gateway, $sandboxCipher, $sandboxKey, Demo::REVSHARE_BP, true);
    $step = 'a carteira do PMLife';
    try {
        foreach (Demo::OFFERS as $id => $o) {
            $store->saveOffer(Demo::AURORA, $id, $o['title'], $o['offer']);
        }
        $pmlifeWallet = $gateway->walletId($sandboxKey);
        check($pmlifeWallet !== '', 'a conta principal do sandbox responde com a carteira dela');
        $step = 'a subconta da escola';
        $inst = $service->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), null);
        check($inst['created'] && $inst['walletId'] === $pmlifeWallet && $inst['pmlifeWalletId'] !== $pmlifeWallet, 'os papéis do sandbox: a conta principal emite como a escola, e a subconta (a que já existe, ou uma nova) recebe o split como a plataforma (sem webhook: o CI não tem URL pública)');
        $step = 'o cadastro do webhook';
        // O CI não tem URL pública: o webhook de teste vai desligado para um endereço de exemplo (example.com, reservado), e sai em seguida.
        // Prova que o Asaas aceita o cadastro da demo (o token, os eventos, o e-mail), que no ar roda na 1ª compra.
        $testUrl = 'https://example.com/pmlife-labs-ci/webhook.php';
        $gateway->removeWebhook($sandboxKey, $testUrl);
        $gateway->ensureWebhook($sandboxKey, $service->webhookConfig($testUrl, 'pmlife-labs-ci@example.com', false));
        check($gateway->removeWebhook($sandboxKey, $testUrl), 'o Asaas aceita o cadastro do webhook da demo (o token pelas regras novas e os eventos), e o de teste é apagado');
        $step = 'a compra';
        $session = bin2hex(random_bytes(16));
        $r = $service->buy(Demo::AURORA, 'git-basico', ['name' => 'Ana Lima', 'cpf' => Demo::randomCpf(), 'minor' => false], $session, Demo::now());
        $p = $r['purchase'];
        check($r['problem'] === null && $p['state'] === 'pending' && str_starts_with((string) $p['invoice_url'], 'https://'), 'a cobrança nasce no sandbox, emitida pela escola, com a fatura (Pix, boleto ou cartão na página do Asaas)');
        $step = 'a consulta antes do pagamento';
        $before = $service->remotePayment((string) $p['id']);
        check($before['status'] === 'PENDING' && $before['valueCents'] === 19990 && in_array($inst['pmlifeWalletId'], array_column($before['split'], 'walletId'), true), 'a cobrança está pendente, com R$ 199,90 e o split para a carteira da plataforma');
        $step = 'a confirmação do sandbox';
        check($service->confirmSandbox((string) $p['id'], $session) === null, 'o sandbox confirma o pagamento');
        $step = 'a reconciliação';
        $result = 'pending';
        for ($i = 0; $i < 10 && $result !== 'paid'; $i++) {
            $service->reconcile((string) $p['id'], Demo::now());
            $result = (string) $store->purchase((string) $p['id'])['state'];
            if ($result !== 'paid') {
                sleep(2);
            }
        }
        $after = $store->purchase((string) $p['id']);
        check($result === 'paid' && R::hasAccess('paid', $after['access_until'], Demo::now()), 'a reconciliação lê a cobrança paga e libera a matrícula');
        $net = $after['net_cents'];
        check(is_int($net) && $net > 0 && $net <= 19990, 'o sandbox devolve o valor líquido, abaixo do bruto (a tarifa)');
        echo '   ↳ o split do PMLife: ' . ($after['pmlife_cents'] === null ? 'ainda não calculado pelo Asaas' : R::formatBrl((int) $after['pmlife_cents']) . ' de ' . R::formatBrl((int) $net) . ' líquidos') . "\n";
        $step = 'o estorno';
        $method = $gateway->billingType($sandboxKey, (string) $p['payment_id']);
        echo "   ↳ a forma do pagamento simulado: {$method}" . ($method === 'PIX' ? '' : ' (o sandbox não aceitou o Pix; só cartão e Pix são estornáveis pela API)') . "\n";
        if ($method === 'PIX' || $method === 'CREDIT_CARD') {
            // Logo depois da confirmação, o sandbox às vezes responde "tente novamente em alguns instantes".
            for ($i = 0; ; $i++) {
                try {
                    $refund = $service->refund((string) $p['id'], $session);
                    break;
                } catch (GatewayError $e) {
                    if ($i >= 5 || $e->errorCode !== 'invalid_action') {
                        throw $e;
                    }
                    sleep(5);
                }
            }
            check($refund === null, 'o estorno da cobrança paga por Pix é aceito pelo sandbox' . ($i > 0 ? " (na {$i}ª nova tentativa)" : ''));
            $state = (string) $store->purchase((string) $p['id'])['state'];
            check($state === 'refunding' && !R::hasAccess($state, $store->purchase((string) $p['id'])['access_until'], Demo::now()), "o pedido de estorno aceito já tira o acesso ({$state})");
            $remote = 'RECEIVED';
            for ($i = 0; $i < 10 && !in_array($remote, ['REFUNDED', 'REFUND_IN_PROGRESS', 'REFUND_REQUESTED'], true); $i++) {
                $service->reconcile((string) $p['id'], Demo::now());
                $remote = $service->remotePayment((string) $p['id'])['status'];
                if (!in_array($remote, ['REFUNDED', 'REFUND_IN_PROGRESS', 'REFUND_REQUESTED'], true)) {
                    sleep(3);
                }
            }
            $state = (string) $store->purchase((string) $p['id'])['state'];
            echo "   ↳ a cobrança no sandbox depois do estorno: {$remote}\n";
            check(in_array($state, ['refunding', 'refunded'], true), "a reconciliação depois do estorno não devolve o acesso ({$state})");
        } else {
            echo "⚠️  O estorno real não foi testado: a cobrança foi confirmada sem Pix. O estorno fica provado com o gateway falso.\n";
        }
    } catch (GatewayError $e) {
        // A descrição vem do Asaas (sem a chave nem o pedido). O diagnóstico separa as chamadas, sem mostrar um id.
        check(false, "o sandbox recusou ({$step}): {$e->getMessage()}");
        $inst = $store->institution(Demo::AURORA);
        $probe = static function (string $label, callable $fn): mixed {
            try {
                $out = $fn();
                echo "   ↳ diagnóstico, {$label}: ok\n";
                return $out;
            } catch (GatewayError $e) {
                echo "   ↳ diagnóstico, {$label}: {$e->getMessage()}\n";
                return null;
            }
        };
        if ($inst === null) {
            // A escola não chegou a ser gravada: a conta principal diz se a chave dela ainda vale e o que ela pode.
            $status = $probe('a situação da conta principal', static fn () => $gateway->accountStatus($sandboxKey));
            if (is_array($status)) {
                echo '   ↳ diagnóstico, a situação da conta principal: ' . json_encode($status) . "\n";
            }
            $probe('a carteira da conta principal', static fn () => $gateway->walletId($sandboxKey));
            $probe('a lista de subcontas', static fn () => $gateway->existingAccount($sandboxKey));
        } else {
            $subKey = $sandboxCipher->decrypt($inst['api_key_cipher']);
            $status = $probe('a situação da conta que emite', static fn () => $gateway->accountStatus($subKey));
            if (is_array($status)) {
                echo '   ↳ diagnóstico, a situação da conta que emite: ' . json_encode($status) . "\n";
            }
            $probe('a situação da conta do PMLife', static fn () => $gateway->accountStatus($sandboxKey));
            $subCustomer = $probe('o cliente na conta que emite', static fn () => $gateway->createCustomer($subKey, 'Ana Lima', Demo::randomCpf()));
            if (is_string($subCustomer)) {
                $due = gmdate('Y-m-d', time() + 3 * 86400);
                $probe('a cobrança sem split', static fn () => $gateway->createPayment($subKey, $subCustomer, 1990, $due, 'diagnóstico', bin2hex(random_bytes(16)), '', '0'));
                $probe('a cobrança com split', static fn () => $gateway->createPayment($subKey, $subCustomer, 1990, $due, 'diagnóstico', bin2hex(random_bytes(16)), $inst['pmlife_wallet_id'], '10.00'));
            }
            $parentCustomer = $probe('o cliente na conta do PMLife', static fn () => $gateway->createCustomer($sandboxKey, 'Ana Lima', Demo::randomCpf()));
            if (is_string($parentCustomer)) {
                $due = gmdate('Y-m-d', time() + 3 * 86400);
                $probe('a cobrança da conta do PMLife com split para a subconta', static fn () => $gateway->createPayment($sandboxKey, $parentCustomer, 1990, $due, 'diagnóstico', bin2hex(random_bytes(16)), $inst['wallet_id'], '90.00'));
            }
        }
    }
}

echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
exit($failed ? 1 : 0);
