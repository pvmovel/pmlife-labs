<?php
declare(strict_types=1);

// Prova o spike da US101: os pacotes, as formações e as assinaturas com o Asaas.
// - Sem rede: as regras (os mesmos casos de cases/ que o TypeScript roda), o token do webhook e o roteiro inteiro com
//   o FakeGateway (a renovação, o atraso com a tolerância, a suspensão, o pagamento atrasado, o cancelamento, os planos
//   de 2 e 3 anos, o vitalício, o estorno e o chargeback), na store de arquivo (a da demo).
// - Com o MySQL (SUBS_MYSQL_TARGETS e SPIKE_MYSQL_ROOT_PASS): o mesmo roteiro no PdoStore, em cada servidor da lista
//   (no CI, o 8.4 e o 5.7), e o webhook repetido em duas conexões ao mesmo tempo.
// - Os endpoints da demo e o webhook pelo servidor embutido do PHP, com o FakeGateway.
// - Com ASAAS_SANDBOX_API_KEY no ambiente (só o CI, pelo segredo do repositório): a assinatura de verdade no sandbox.
//   A saída deste script vai para a página pública do item: ela nunca mostra a chave nem um identificador.
// ATENÇÃO: o script apaga e recria o banco spike_subscriptions. Use um MySQL de teste.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Subs\AsaasGateway;
use Spike\Subs\Demo;
use Spike\Subs\FakeGateway;
use Spike\Subs\FileStore;
use Spike\Subs\GatewayError;
use Spike\Subs\KeyCipher;
use Spike\Subs\PdoStore;
use Spike\Subs\SubsRules as R;
use Spike\Subs\SubsService;
use Spike\Subs\SubsStore;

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

/** O resultado da regra para o caso, no mesmo formato do "expect" (o mesmo switch do src/subscriptions.test.ts). */
function run_case(array $c): array
{
    return match ($c['action']) {
        'offer' => ['problem' => R::offerProblem($c['offer'])],
        'plan' => ['problem' => R::planProblem($c['plan'])],
        'period' => ['info' => R::PERIODS[$c['period']]],
        'savings' => ['percent' => R::savingsPercent($c['plans'], $c['period'])],
        'covers' => ['covers' => R::covers($c['offer'], $c['item'])],
        'addMonths' => ['date' => R::addMonths($c['date'], $c['months'])],
        'transition' => ['result' => R::transition($c['current'], $c['event'])],
        'coverage' => ['coverage' => R::coverage($c['period'], $c['charges'])],
        'access' => ['access' => R::accessState($c['contract'], $c['today'])],
        'afterAccess' => ['keep' => R::afterAccess($c['state'])],
        'cancel' => ['problem' => R::cancelProblem($c['contract'])],
        'apiValue' => ['value' => R::apiValue($c['cents'])],
        'centsFromApi' => ['cents' => R::centsFromApi($c['value'])],
        'formatBrl' => ['text' => R::formatBrl($c['cents'])],
        'splitPercent' => ['percent' => R::splitPercent($c['bp'])],
        'split' => ['split' => R::split($c['cents'], $c['bp'])],
        'revshare' => ['problem' => R::revshareProblem($c['bp'])],
        'buyer' => R::buyer($c['input']),
        'limit' => ['problem' => R::limitProblem($c['inSession'], $c['today'])],
    };
}

function tmpdir(string $name): string
{
    $dir = sys_get_temp_dir() . '/spike-asaas-subs-' . $name . '-' . bin2hex(random_bytes(4));
    mkdir($dir, 0700, true);
    return $dir;
}

echo "== As regras, sem rede (os casos de cases/, os mesmos do TypeScript) ==\n";
foreach (glob("{$root}/cases/*.json") ?: [] as $file) {
    $c = json_decode((string) file_get_contents($file), true);
    check(run_case($c) === $c['expect'], basename($file) . ': ' . $c['description']);
}
check(array_diff(array_values(R::STATUS_EVENT), array_keys(R::EVENT_STATE)) === [], 'todo status da consulta vira um evento que a máquina conhece');
check(array_diff(R::WEBHOOK_EVENTS, array_keys(R::EVENT_STATE), R::SUBSCRIPTION_END_EVENTS) === [] && !in_array('PAYMENT_RECEIVED_IN_CASH', R::WEBHOOK_EVENTS, true) && array_diff(R::SUBSCRIPTION_END_EVENTS, R::WEBHOOK_EVENTS) === [], 'o webhook assina os eventos da cobrança (menos o PAYMENT_RECEIVED_IN_CASH, que o Asaas recusa) e os do fim da assinatura');
$graceOk = true;
foreach (['2027-01-31', '2027-02-28', '2028-02-29', '2027-12-31'] as $due) {
    $until = R::addMonths($due, 1);
    $at = static fn (string $d): string => R::accessState(['period' => 'monthly', 'status' => 'active', 'revoked' => false, 'charges' => [['due' => $due, 'state' => 'paid']]], $d)['state'];
    $graceOk = $graceOk && $at(R::addDays($until, -1)) === 'active' && $at(R::addDays($until, 6)) === 'grace' && $at(R::addDays($until, 7)) === 'suspended';
}
check($graceOk, 'a tolerância vale exatamente 7 dias depois do fim do período pago, em qualquer mês (como no TypeScript)');
$demoPeriods = [];
$demoKinds = [];
$demoValid = true;
foreach (Demo::OFFERS as $o) {
    $demoValid = $demoValid && R::offerProblem($o['offer']) === null && array_diff($o['offer']['items'], array_keys(Demo::DISCIPLINES)) === [];
    $demoKinds[$o['offer']['kind']] = true;
    foreach ($o['offer']['plans'] as $p) {
        $demoPeriods[$p['period']] = true;
    }
}
check($demoValid && count($demoKinds) === 3 && count($demoPeriods) === count(R::PERIODS), 'a loja da demo tem as 3 modalidades e as 7 periodicidades, todas válidas, e só disciplinas que existem');
$apiSource = (string) file_get_contents("{$root}/public/api.php");
check(preg_match('/\$fail\(50[24]\b/', $apiSource) === 0, 'a API nunca responde 502 nem 504 (o Cloudflare troca essas respostas pela página dele)');

echo "\n== O token e a URL do webhook ==\n";
$tokensOk = true;
for ($i = 0; $i < 200; $i++) {
    $k = bin2hex(random_bytes(20));
    $t = SubsService::webhookToken($k);
    $tokensOk = $tokensOk && strlen($t) === 64 && ctype_alnum($t) && SubsService::tokenIsStrong($t) && $t === SubsService::webhookToken($k) && !str_contains($t, $k);
}
check($tokensOk, 'o token de 200 chaves sorteadas passa nas regras do Asaas e sai igual a cada vez');
check(SubsService::TOKEN_CONTEXT !== 'pmlife-labs-asaas-webhook:v1', 'o token tem outro contexto que o da venda avulsa: os dois webhooks da mesma conta não se confundem');
$base = 'https://labs.example.com/labs/spikes';
check(Demo::webhookUrl(['ASAAS_WEBHOOK_URL' => "{$base}/spike-asaas-sandbox-split-webhook/public/webhook.php"]) === "{$base}/spike-asaas-subscriptions/public/webhook.php", 'sem uma linha nova no arquivo de ambiente, a URL vem da URL da venda avulsa com a pasta trocada');
check(Demo::webhookUrl(['ASAAS_SUBS_WEBHOOK_URL' => "{$base}/spike-asaas-subscriptions/public/webhook.php", 'ASAAS_WEBHOOK_URL' => 'x']) === "{$base}/spike-asaas-subscriptions/public/webhook.php" && Demo::webhookUrl(['ASAAS_SUBS_WEBHOOK_URL' => 'http://labs.example.com/spike-asaas-subscriptions/public/webhook.php']) === null && Demo::webhookUrl(['ASAAS_WEBHOOK_URL' => 'https://labs.example.com/outra/webhook.php']) === null && Demo::webhookUrl([]) === null, 'a URL própria vale; a sem HTTPS, a de outra pasta e a que falta são recusadas');

echo "\n== A chave da instituição cifrada (sodium) ==\n";
$cipher = KeyCipher::fromBase64(KeyCipher::newKey());
$a = $cipher->encrypt('fake_inst_key_1');
check($cipher->decrypt($a) === 'fake_inst_key_1' && $a !== $cipher->encrypt('fake_inst_key_1') && !str_contains((string) base64_decode($a), 'fake_inst'), 'cifra e decifra; o texto guardado não tem a chave; o nonce muda a cada vez');

/**
 * O roteiro com o FakeGateway, numa store. Os eventos saem do falso no formato do webhook do Asaas e entram pelo
 * SubsService::webhook, como o webhook.php faria. O "hoje" do acesso é passado à mão, como o relógio da demo.
 */
function scenario(SubsStore $store, string $label, bool $sandboxRoles): void
{
    $fake = new FakeGateway();
    $service = new SubsService($store, $fake, KeyCipher::fromBase64(KeyCipher::newKey()), FakeGateway::PMLIFE_KEY, Demo::REVSHARE_BP, $sandboxRoles);
    $token = SubsService::webhookToken(FakeGateway::PMLIFE_KEY);
    $deliver = static function () use ($fake, $service, $token): array {
        $out = [];
        foreach ($fake->drainWebhooks() as $evt) {
            $out[] = $service->webhook($token, json_decode((string) json_encode($evt), true), Demo::now())['result'];
        }
        return $out;
    };
    foreach (Demo::OFFERS as $o) {
        $store->saveOffer(Demo::AURORA, $o['title'], $o['offer']);
    }
    $now = Demo::now();
    $today = substr($now, 0, 10);
    $adult = ['name' => 'Ana Lima', 'cpf' => '529.982.247-25', 'minor' => false];
    $minor = ['name' => 'Bia Souza', 'minor' => true, 'guardian' => ['name' => 'Marta Souza', 'cpf' => '111.444.777-35']];
    $at = static fn (array $c, string $day): string => $service->snapshot($store->contract((string) $c['id']), $day)['access']['state'];

    check($service->subscribe(Demo::AURORA, 'formacao-dev-a-pm', 'monthly', $adult, str_repeat('a', 32), $now)['problem'] === 'INSTITUTION_NOT_READY', "{$label}: sem a conta da escola no gateway, a assinatura espera");
    $first = $service->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), 'https://fake.invalid/webhook.php');
    $again = $service->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), 'https://fake.invalid/webhook.php');
    check($first['created'] && !$again['created'] && ($sandboxRoles ? $fake->webhookCount(FakeGateway::PMLIFE_KEY) === 1 : true) && !str_contains((string) json_encode($store->institution(Demo::AURORA)), 'fake_'), "{$label}: a conta da escola nasce uma vez só (o webhook com os eventos da assinatura aceito), com a chave cifrada");

    // ---- a formação, mensal: a renovação, o atraso, a tolerância, a suspensão e o pagamento atrasado
    $s1 = str_repeat('b', 32);
    check($service->subscribe(Demo::AURORA, 'dados-e-infra', 'lifetime', $adult, $s1, $now)['problem'] === 'PLAN_NOT_FOUND', "{$label}: o plano que a oferta não tem é recusado");
    check($service->subscribe(Demo::AURORA, 'formacao-dev-a-pm', 'monthly', ['name' => 'Bia Souza', 'minor' => true], $s1, $now)['problem'] === 'GUARDIAN_REQUIRED', "{$label}: o menor sem responsável não assina");
    $r = $service->subscribe(Demo::AURORA, 'formacao-dev-a-pm', 'monthly', $adult, $s1, $now);
    $m = $r['contract'];
    $charges = $store->charges((string) $m['id']);
    check($r['problem'] === null && str_starts_with((string) $m['subscription_id'], 'sub_') && $m['amount_cents'] === 5990 && $m['buyer_cpf_mask'] === '***.982.247-**' && count($charges) === 1 && $charges[0]['due_date'] === $today && str_starts_with((string) $charges[0]['invoice_url'], 'https://'), "{$label}: a assinatura mensal nasce no gateway com a 1ª cobrança vencendo hoje, o link da fatura e só o CPF mascarado");
    check($at($m, $today) === 'pending' && $deliver() === ['unchanged'], "{$label}: antes do pagamento, sem acesso; o \"criada\" chega pelo webhook e não muda nada");
    $service->confirmSandbox((string) $m['id'], $s1, $now);
    check($deliver() === ['paid', 'unchanged'], "{$label}: o pagamento confirmado chega pelo webhook; o \"recebido\" depois não muda nada");
    $until = R::addMonths($today, 1);
    check($at($m, $today) === 'active' && $at($m, R::addDays($until, -1)) === 'active', "{$label}: a formação fica ativa até o fim do 1º mês (" . 'o período preso ao vencimento)');
    check($at($m, $until) === 'grace' && $at($m, R::addDays($until, 6)) === 'grace' && $at($m, R::addDays($until, 7)) === 'suspended', "{$label}: sem a renovação paga, 7 dias de tolerância e depois a suspensão");
    $fake->nextCharge((string) $m['subscription_id']);
    check($deliver() === ['unchanged'] && count($store->charges((string) $m['id'])) === 2, "{$label}: a 2ª cobrança que o gateway gera entra pelo webhook");
    $second = $store->charges((string) $m['id'])[1];
    $fake->overdue((string) $second['payment_id']);
    check($deliver() === ['overdue'] && $at($m, R::addDays($until, 8)) === 'suspended', "{$label}: a cobrança vencida chega, e no 8º dia o acesso está suspenso");
    $service->confirmSandbox((string) $m['id'], $s1, $now);
    $deliver();
    check($at($m, R::addDays($until, 8)) === 'active' && $service->snapshot($store->contract((string) $m['id']), $today)['coverage']['paidUntil'] === R::addMonths($today, 2), "{$label}: paga a vencida, o acesso volta sozinho, e o período segue preso ao vencimento (sem ganhar os dias do atraso)");
    $evt = ['id' => 'evt_repetido', 'event' => 'PAYMENT_CONFIRMED', 'payment' => ['id' => $second['payment_id'], 'subscription' => $m['subscription_id'], 'dueDate' => $second['due_date']]];
    check($service->webhook($token, $evt, $now)['result'] === 'unchanged' && $service->webhook($token, $evt, $now)['result'] === 'duplicate', "{$label}: o mesmo evento de novo não aplica nada (o id já está gravado)");
    check($service->webhook('token-errado-' . str_repeat('x', 40), $evt, $now)['status'] === 401 && $service->webhook(null, $evt, $now)['status'] === 401, "{$label}: sem o token certo, 401");
    check($service->webhook($token, ['id' => 'evt_outra', 'event' => 'PAYMENT_CONFIRMED', 'payment' => ['id' => 'pay_de_outra_loja', 'subscription' => 'sub_de_outra']], $now) === ['status' => 200, 'result' => 'unknown_payment'] && $service->webhook($token, ['id' => 'evt_sub_outra', 'event' => 'SUBSCRIPTION_DELETED', 'subscription' => ['id' => 'sub_de_outra']], $now) === ['status' => 200, 'result' => 'unknown_subscription'], "{$label}: a cobrança e a assinatura de outra loja respondem 200 (o Asaas não pausa a fila)");
    check($service->webhook($token, ['event' => 'PAYMENT_CONFIRMED'], $now)['status'] === 400 && $service->webhook($token, ['id' => 'evt_vazio', 'event' => 'PAYMENT_CONFIRMED'], $now)['status'] === 400, "{$label}: o evento sem id ou sem a cobrança é recusado (400)");
    check($service->reconcile((string) $m['id'], $now)['result'] === 'unchanged' && array_map(static fn (array $c): ?int => $c['pmlife_cents'], $store->charges((string) $m['id'])) === [intdiv((5990 - FakeGateway::FEE_CENTS) * Demo::REVSHARE_BP, 10_000), intdiv((5990 - FakeGateway::FEE_CENTS) * Demo::REVSHARE_BP, 10_000)], "{$label}: a reconciliação guarda a parte do PMLife de cada cobrança paga (10% do líquido)");
    $paidUntil = R::addMonths($today, 2);
    $fake->nextCharge((string) $m['subscription_id']);
    $deliver();
    check($service->cancel((string) $m['id'], $s1, $now) === null && $store->contract((string) $m['id'])['status'] === 'cancelled', "{$label}: o aluno cancela a assinatura");
    $events = $deliver();
    $mCharges = $store->charges((string) $m['id']);
    check($events === ['unchanged', 'unchanged'] && $mCharges[count($mCharges) - 1]['state'] === 'cancelled', "{$label}: o gateway apaga a cobrança em aberto e avisa o fim da assinatura; os dois eventos chegam sem mudar o que o cancelamento já fez");
    check($at($m, R::addDays($paidUntil, -1)) === 'cancelling' && $at($m, $paidUntil) === 'ended', "{$label}: a cancelada mantém o acesso até o fim do período pago e acaba nele, sem tolerância");
    check($service->cancel((string) $m['id'], $s1, $now) === 'ALREADY_CANCELLED' && $service->cancel((string) $m['id'], str_repeat('c', 32), $now) === 'CONTRACT_NOT_FOUND', "{$label}: a cancelada não é cancelada de novo, e outra sessão não mexe nela");

    // ---- a formação, plano de 2 anos, pelo menor: a cobrança anual que para sozinha
    $b = $service->subscribe(Demo::AURORA, 'formacao-dev-a-pm', 'biennial', $minor, $s1, $now)['contract'];
    check($b['payer'] === 'guardian' && $b['buyer_name'] === 'Marta Souza' && $b['amount_cents'] === 39900, "{$label}: pelo menor, quem assina é o responsável; o plano de 2 anos cobra R$ 399,00 por ano (a promoção no piso)");
    $service->confirmSandbox((string) $b['id'], $s1, $now);
    $fake->nextCharge((string) $b['subscription_id']);
    $deliver();
    $service->confirmSandbox((string) $b['id'], $s1, $now);
    $deliver();
    $third = $fake->nextCharge((string) $b['subscription_id']);
    $end = R::addMonths($today, 24);
    check($third === null && $fake->subscriptionStatus((string) $b['subscription_id']) === 'EXPIRED' && $at($b, R::addDays($end, -1)) === 'active' && $at($b, $end) === 'ended', "{$label}: depois das 2 anuais, o gateway não gera a 3ª, e o acesso acaba no fim do 2º ano, sem tolerância");

    // ---- o pacote, trimestral: o estorno
    $p = $service->subscribe(Demo::AURORA, 'dados-e-infra', 'quarterly', $adult, $s1, $now)['contract'];
    check($service->subscribe(Demo::AURORA, 'git-do-zero', 'lifetime', $adult, $s1, $now)['problem'] === 'SESSION_LIMIT', "{$label}: a quarta assinatura da sessão é recusada");
    check($service->refund((string) $p['id'], $s1, $now) === 'NOT_PAID', "{$label}: sem cobrança paga, não há estorno");
    $service->confirmSandbox((string) $p['id'], $s1, $now);
    $deliver();
    check($at($p, R::addDays(R::addMonths($today, 3), -1)) === 'active', "{$label}: o pacote trimestral cobre 3 meses");
    check($service->refund((string) $p['id'], $s1, $now) === null && $at($p, $today) === 'refunded' && $deliver() === ['refunded'], "{$label}: o pedido de estorno aceito já tira o acesso; o webhook do estorno chega depois e o conclui");

    // ---- a disciplina avulsa, vitalícia: o chargeback
    $s2 = str_repeat('d', 32);
    $l = $service->subscribe(Demo::AURORA, 'git-do-zero', 'lifetime', $adult, $s2, $now)['contract'];
    check($l['subscription_id'] === null && count($store->charges((string) $l['id'])) === 1 && $l['amount_cents'] === 14990, "{$label}: o vitalício é uma cobrança única, sem assinatura no gateway");
    $service->confirmSandbox((string) $l['id'], $s2, $now);
    $deliver();
    check($at($l, '2099-12-31') === 'active' && $service->cancel((string) $l['id'], $s2, $now) === 'NOT_CANCELLABLE', "{$label}: o vitalício pago dá acesso para sempre e não tem renovação para cancelar");
    $fake->chargeback((string) $store->charges((string) $l['id'])[0]['payment_id']);
    $deliver();
    $snap = $service->snapshot($store->contract((string) $l['id']), $today);
    check($snap['access']['state'] === 'revoked' && $snap['keep'] === ['keepProgress' => true, 'keepCertificates' => false], "{$label}: o chargeback tira o acesso de vez e revoga o certificado, mas o progresso fica");

    // ---- o cancelamento feito no gateway, e o webhook que chega antes do id da assinatura
    $y = $service->subscribe(Demo::AURORA, 'formacao-dev-a-pm', 'yearly', $adult, $s2, $now)['contract'];
    $fake->cancelFromPanel((string) $y['subscription_id']);
    $deliver();
    check($store->contract((string) $y['id'])['status'] === 'cancelled', "{$label}: a assinatura cancelada no painel do Asaas também para de renovar (SUBSCRIPTION_DELETED)");
    $early = $service->webhook($token, ['id' => 'evt_cedo', 'event' => 'PAYMENT_CREATED', 'payment' => ['id' => 'pay_cedo', 'subscription' => 'sub_ainda_nao_gravada', 'dueDate' => $today, 'externalReference' => $y['id']]], $now);
    check($early['result'] === 'unchanged' && $store->charge('pay_cedo')['contract_id'] === $y['id'], "{$label}: a cobrança que chega antes do id da assinatura é achada pela referência (o id do contrato)");

    $all = (string) json_encode([$store->contractsOf($s1), $store->contractsOf($s2)]);
    check(!str_contains($all, '52998224725') && !str_contains($all, '11144477735') && !str_contains($all, 'fake_inst_key') && !str_contains($all, FakeGateway::PMLIFE_KEY), "{$label}: a store não tem nenhum CPF inteiro nem a chave em claro");
}

echo "\n== O roteiro com o gateway falso, na store de arquivo (a da demo) ==\n";
$dir = tmpdir('file');
scenario(new FileStore("{$dir}/data/subscriptions.json"), 'arquivo, papéis do produto', false);
scenario(new FileStore(tmpdir('roles') . '/subscriptions.json'), 'arquivo, papéis do sandbox', true);
check((fileperms("{$dir}/data") & 0777) === 0700 && (fileperms("{$dir}/data/subscriptions.json") & 0777) === 0600, 'arquivo: a pasta nasce com 700 e o arquivo com 600');

echo "\n== O mesmo roteiro no MySQL (o PdoStore) ==\n";
$targets = trim((string) getenv('SUBS_MYSQL_TARGETS'));
if ($targets === '' || getenv('SPIKE_MYSQL_ROOT_PASS') === false) {
    echo "⚠️  Sem SUBS_MYSQL_TARGETS e SPIKE_MYSQL_ROOT_PASS: o MySQL não foi testado.\n";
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
        $admin->exec('DROP DATABASE IF EXISTS spike_subscriptions');
        $admin->exec('CREATE DATABASE spike_subscriptions CHARACTER SET utf8mb4');
        $pdo = $connect('spike_subscriptions');
        foreach (glob("{$root}/migrations/mysql/*.sql") ?: [] as $file) {
            $sql = (string) preg_replace('/^--.*$/m', '', (string) file_get_contents($file));
            foreach (array_filter(array_map('trim', explode(';', $sql))) as $stmt) {
                $pdo->exec($stmt);
            }
        }
        $label = 'MySQL ' . explode('-', $version)[0];
        scenario(new PdoStore($pdo), $label, true);
        $results = [];
        foreach ([new PdoStore($connect('spike_subscriptions')), new PdoStore($connect('spike_subscriptions'))] as $s) {
            $results[] = $s->recordEvent('evt_concorrente', Demo::AURORA, 'pay_x', 'PAYMENT_CONFIRMED', Demo::now());
        }
        check($results === [true, false], "{$label}: o mesmo evento em duas conexões grava uma vez só (a chave primária)");
        $tables = $pdo->query("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'spike_subscriptions' AND column_name = 'tenant_id'")->fetchColumn();
        check((int) $tables === 5, "{$label}: as 5 tabelas têm tenant_id");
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
[$server, $port] = $serve(['SPIKE_ASAAS_FAKE_DIR' => $fakeDir, 'HOME' => tmpdir('home'), 'PATH' => (string) getenv('PATH')]);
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
    if (preg_match('/Set-Cookie: (SPIKEASAASSUBS=[^;]+)/i', $head, $m)) {
        $cookie = $m[1];
    }
    $raw[] = $body;
    return [$code, json_decode($body, true), $head];
};
$fake = new FakeGateway("{$fakeDir}/gateway.json");
$token = SubsService::webhookToken(FakeGateway::PMLIFE_KEY);
$deliver = static function () use ($fake, $http, $token): array {
    $codes = [];
    foreach ($fake->drainWebhooks() as $evt) {
        [$c, $r] = $http('webhook.php', $evt, 'POST', ['asaas-access-token' => $token]);
        $codes[] = $c . ':' . ($r['result'] ?? '');
    }
    return $codes;
};
$find = static fn (array $state, string $id): ?array => array_values(array_filter($state['contracts'], static fn (array $c): bool => $c['id'] === $id))[0] ?? null;
$disc = static fn (array $state, string $id): array => array_values(array_filter($state['disciplines'], static fn (array $d): bool => $d['id'] === $id))[0];
try {
    [$c, $r, $head] = $http('api.php', null, 'GET');
    $periods = [];
    foreach ($r['state']['offers'] ?? [] as $o) {
        foreach ($o['plans'] as $p) {
            $periods[$p['period']] = $p;
        }
    }
    check($c === 200 && $r['state']['mode'] === 'fake' && count($r['state']['offers']) === 3 && count($periods) === 7 && $r['state']['contracts'] === [] && stripos($head, 'Cache-Control: no-store') !== false, 'a loja abre com as 3 ofertas e as 7 periodicidades, sem assinaturas e sem cache');
    check($periods['yearly']['savings'] === 30 && $periods['biennial']['atFloor'] === true && $periods['biennial']['charges'] === 2 && $periods['lifetime']['months'] === null, 'a tela mostra a economia frente ao mensal, a promoção no piso e as 2 cobranças do plano de 2 anos');
    check(array_filter($r['state']['disciplines'], static fn (array $d): bool => $d['access']) === [] && $r['state']['clock']['today'] === gmdate('Y-m-d'), 'sem assinatura, nenhuma disciplina liberada; o relógio começa no dia de verdade');
    [$c, $r] = $http('api.php', ['action' => 'subscribe', 'offer' => 'formacao-dev-a-pm', 'period' => 'monthly', 'profile' => 'adult']);
    $contract = $r['data']['contract'] ?? '';
    check($c === 200 && $r['data']['institution'] === 'created' && ($find($r['state'], $contract)['state'] ?? null) === 'pending', 'a primeira assinatura cria a conta da escola e a assinatura mensal da formação, esperando o pagamento');
    check($deliver() === ['200:unchanged'], 'o evento "criada" chega ao webhook.php com o token: 200');
    [$c] = $http('api.php', ['action' => 'simulate', 'contract' => $contract]);
    check($c === 200 && $deliver() === ['200:paid', '200:unchanged'], 'simular o pagamento: o webhook do Asaas libera a formação');
    [, $r] = $http('api.php', null, 'GET');
    check(($find($r['state'], $contract)['state'] ?? null) === 'active' && $disc($r['state'], 'scrum-na-pratica')['access'] === true, 'a tela vê a assinatura ativa, e as disciplinas da formação liberadas');
    [$c, $r] = $http('api.php', ['action' => 'clock', 'advance' => 31]);
    check($c === 200 && ($find($r['state'], $contract)['state'] ?? null) === 'grace' && $disc($r['state'], 'git-basico')['access'] === true, 'um mês depois, sem a renovação paga: a tolerância, ainda com acesso');
    [$c, $r] = $http('api.php', ['action' => 'clock', 'advance' => 8]);
    $git = $disc($r['state'], 'git-basico');
    check(($find($r['state'], $contract)['state'] ?? null) === 'suspended' && $git['access'] === false && $git['progress'] === 80 && $disc($r['state'], 'sql-pratico')['certificate'] === 'kept', 'passada a tolerância, o acesso é suspenso, e o progresso e o certificado ficam');
    [$c, $r] = $http('api.php', ['action' => 'clock', 'reset' => true]);
    check($c === 200 && $r['state']['clock']['days'] === 0 && $http('api.php', ['action' => 'clock', 'advance' => 5])[0] === 400, 'o relógio volta para hoje; um passo fora da lista: 400');
    [$c, $r] = $http('api.php', ['action' => 'cancel', 'contract' => $contract]);
    check($c === 200 && ($find($r['state'], $contract)['state'] ?? null) === 'cancelling' && ($find($r['state'], $contract)['canCancel'] ?? true) === false, 'cancelar: a assinatura não renova, e o acesso vai até o fim do período pago');
    check(in_array('200:cancelled', $deliver(), true) === false, 'o aviso do fim da assinatura chega ao webhook sem mudar o que o cancelamento já fez');
    [$c, $r] = $http('api.php', ['action' => 'sync', 'contract' => $contract]);
    check($c === 200 && ($find($r['state'], $contract)['charges'][0]['pmlife'] ?? null) === 'R$ 5,89', 'conferir no gateway traz a parte do PMLife da cobrança paga (10% de R$ 58,91, depois da tarifa)');
    [$c, $r] = $http('api.php', ['action' => 'subscribe', 'offer' => 'git-do-zero', 'period' => 'lifetime', 'profile' => 'minor']);
    $life = $r['data']['contract'] ?? '';
    check($c === 200 && ($find($r['state'], $life)['payer'] ?? null) === 'guardian' && $http('api.php', ['action' => 'cancel', 'contract' => $life])[0] === 409, 'o vitalício para o menor (paga o responsável); cancelar o vitalício: 409');
    $http('api.php', ['action' => 'subscribe', 'offer' => 'dados-e-infra', 'period' => 'quarterly', 'profile' => 'adult']);
    [$c, $r] = $http('api.php', ['action' => 'subscribe', 'offer' => 'dados-e-infra', 'period' => 'monthly', 'profile' => 'adult']);
    check($c === 429 && $r['error']['code'] === 'SESSION_LIMIT', 'a quarta assinatura da sessão: 429');
    check($http('api.php', ['action' => 'subscribe', 'offer' => 'dados-e-infra', 'period' => 'weekly', 'profile' => 'adult'])[0] === 400 && $http('api.php', ['action' => 'refund', 'contract' => 'nao-e-um-id'])[0] === 400 && $http('api.php', ['action' => 'sync', 'contract' => str_repeat('f', 32)])[0] === 404, 'a periodicidade e o contrato fora do formato: 400; o de outra sessão: 404');
    [$c, $r] = $http('webhook.php', ['id' => 'evt_sem_token', 'event' => 'PAYMENT_REFUNDED', 'payment' => ['id' => 'pay_1']]);
    check($c === 401 && $r['error']['code'] === 'TOKEN_INVALID', 'o webhook sem o token: 401');
    check($http('webhook.php', null, 'GET')[0] === 405 && $http('api.php', ['action' => 'view'], 'PUT')[0] === 405, 'o webhook por GET e a API por PUT: 405');
    $all = implode("\n", $raw);
    check(!preg_match('/(?<![0-9a-f])\d{11}(?![0-9a-f])/', $all) && !str_contains($all, 'fake_inst_key') && !str_contains($all, FakeGateway::PMLIFE_KEY) && !str_contains($all, 'api_key_cipher') && !str_contains($all, 'sub_'), 'nenhuma resposta leva um CPF inteiro, uma chave, a cifrada ou o id da assinatura no gateway');
} finally {
    proc_terminate($server);
}
$noEnv = tmpdir('empty');
[$server, $port] = $serve(['HOME' => $noEnv, 'PATH' => (string) getenv('PATH')]);
try {
    check($http('api.php', null, 'GET')[0] === 503 && $http('webhook.php', ['id' => 'x'], 'POST', ['asaas-access-token' => 'x'])[0] === 503, 'sem a chave do sandbox no servidor: 503 ASAAS_UNAVAILABLE na API e no webhook');
} finally {
    proc_terminate($server);
}
$envHome = tmpdir('envhome');
file_put_contents("{$envHome}/labs.production.env.php", "<?php\nreturn " . var_export(['ASAAS_SANDBOX_API_KEY' => 'chave_de_teste_sem_rede', 'ASAAS_KEY_CIPHER' => KeyCipher::newKey(), 'ASAAS_WEBHOOK_URL' => 'https://labs.example.com/labs/spikes/spike-asaas-sandbox-split-webhook/public/webhook.php'], true) . ";\n");
[$server, $port] = $serve(['HOME' => $envHome, 'PATH' => (string) getenv('PATH')]);
$cookie = '';
try {
    [$c, $r] = $http('api.php', null, 'GET');
    check($c === 200 && ($r['state']['mode'] ?? null) === 'sandbox' && is_file("{$envHome}/labs-asaas/subscriptions.json"), 'com o arquivo de ambiente da venda avulsa, sem linha nova: o modo sandbox, a URL do webhook derivada e os dados fora do webroot');
} finally {
    proc_terminate($server);
}

echo "\n== A assinatura de verdade no sandbox do Asaas ==\n";
$sandboxKey = getenv('ASAAS_SANDBOX_API_KEY');
if (!is_string($sandboxKey) || $sandboxKey === '') {
    echo "⚠️  Sem ASAAS_SANDBOX_API_KEY (só o CI tem, pelo segredo do repositório; num PR de fork, não): o sandbox não foi testado.\n";
} else {
    $gateway = new AsaasGateway();
    $store = new FileStore(tmpdir('sandbox') . '/subscriptions.json');
    $service = new SubsService($store, $gateway, KeyCipher::fromBase64(KeyCipher::newKey()), $sandboxKey, Demo::REVSHARE_BP, true);
    $toCancel = [];
    $step = 'a carteira da conta principal';
    try {
        foreach (Demo::OFFERS as $o) {
            $store->saveOffer(Demo::AURORA, $o['title'], $o['offer']);
        }
        $mainWallet = $gateway->walletId($sandboxKey);
        $step = 'a conta da escola';
        $inst = $service->ensureInstitution(Demo::AURORA, Demo::institutionAccount(), null);
        check($inst['created'] && $inst['walletId'] === $mainWallet && $inst['pmlifeWalletId'] !== $mainWallet, 'os papéis do sandbox da US89: a conta principal emite como a escola, e a subconta recebe o split como a plataforma');
        $step = 'o cadastro do webhook';
        $testUrl = 'https://example.com/pmlife-labs-ci/subscriptions/webhook.php';
        $gateway->removeWebhook($sandboxKey, $testUrl);
        $gateway->ensureWebhook($sandboxKey, $service->webhookConfig($testUrl, 'pmlife-labs-ci@example.com', false));
        check($gateway->removeWebhook($sandboxKey, $testUrl), 'o Asaas aceita o cadastro do webhook da demo, com os eventos da cobrança e os do fim da assinatura, e o de teste é apagado');
        $step = 'a assinatura mensal';
        $session = bin2hex(random_bytes(16));
        $r = $service->subscribe(Demo::AURORA, 'formacao-dev-a-pm', 'monthly', ['name' => 'Ana Lima', 'cpf' => Demo::randomCpf(), 'minor' => false], $session, Demo::now());
        $m = $r['contract'];
        $toCancel[] = (string) $m['subscription_id'];
        $charges = $store->charges((string) $m['id']);
        check($r['problem'] === null && $m['subscription_id'] !== null && count($charges) >= 1 && str_starts_with((string) $charges[0]['invoice_url'], 'https://'), 'a assinatura mensal nasce no sandbox, emitida pela escola, com a 1ª cobrança e a fatura (Pix, boleto ou cartão na página do Asaas)');
        echo '   ↳ as cobranças que o Asaas gerou na criação: ' . count($charges) . "\n";
        $step = 'a 1ª cobrança';
        $first = $gateway->payment($sandboxKey, (string) $charges[0]['payment_id']);
        check($first['valueCents'] === 5990 && in_array($inst['pmlifeWalletId'], array_column($first['split'], 'walletId'), true), 'a 1ª cobrança tem R$ 59,90 e o split para a carteira da plataforma (a assinatura leva o split a cada cobrança)');
        $step = 'a confirmação do sandbox';
        check($service->confirmSandbox((string) $m['id'], $session, Demo::now()) === null, 'o sandbox confirma o pagamento da 1ª cobrança');
        $step = 'a reconciliação';
        $state = 'pending';
        for ($i = 0; $i < 10 && $state !== 'active'; $i++) {
            $service->reconcile((string) $m['id'], Demo::now());
            $state = $service->snapshot($store->contract((string) $m['id']), gmdate('Y-m-d'))['access']['state'];
            if ($state !== 'active') {
                sleep(2);
            }
        }
        $snap = $service->snapshot($store->contract((string) $m['id']), gmdate('Y-m-d'));
        check($state === 'active' && $snap['coverage']['cyclesPaid'] === 1, 'a reconciliação lê a cobrança paga, e a formação fica ativa');
        echo '   ↳ o período pago vai ' . ($snap['coverage']['paidUntil'] === R::addMonths((string) $charges[0]['due_date'], 1) ? 'até um mês depois do vencimento da 1ª' : 'até outra data: conferir') . '; as cobranças depois do pagamento: ' . count($store->charges((string) $m['id'])) . "\n";
        $step = 'o cancelamento';
        $cancelled = $service->cancel((string) $m['id'], $session, Demo::now());
        try {
            $remoteSub = $gateway->subscription($sandboxKey, (string) $m['subscription_id']);
            $gone = $remoteSub['deleted'] || $remoteSub['status'] === 'INACTIVE';
        } catch (GatewayError $e) {
            $gone = $e->httpStatus === 404;
        }
        check($cancelled === null && $gone, 'o cancelamento apaga a assinatura no Asaas (não renova mais)');
        array_pop($toCancel);
        $after = $service->snapshot($store->contract((string) $m['id']), gmdate('Y-m-d'));
        check($after['access']['state'] === 'cancelling' && $after['access']['access'], 'a cancelada mantém o acesso até o fim do período pago');
        $step = 'a reconciliação depois do cancelamento';
        $service->reconcile((string) $m['id'], Demo::now());
        check($service->snapshot($store->contract((string) $m['id']), gmdate('Y-m-d'))['access']['state'] === 'cancelling', 'a reconciliação da assinatura apagada não devolve a renovação nem tira o acesso pago');
        $step = 'o plano de 2 anos';
        $session2 = bin2hex(random_bytes(16));
        $b = $service->subscribe(Demo::AURORA, 'formacao-dev-a-pm', 'biennial', ['name' => 'Bia Souza', 'minor' => true, 'guardian' => ['name' => 'Marta Souza', 'cpf' => Demo::randomCpf()]], $session2, Demo::now())['contract'];
        $toCancel[] = (string) $b['subscription_id'];
        check($b['subscription_id'] !== null && $b['amount_cents'] === 39900 && $b['payer'] === 'guardian', 'o plano de 2 anos vira a assinatura anual com o limite de 2 cobranças (maxPayments), paga pelo responsável do menor');
        $step = 'o vitalício';
        $l = $service->subscribe(Demo::AURORA, 'git-do-zero', 'lifetime', ['name' => 'Caio Rocha', 'cpf' => Demo::randomCpf(), 'minor' => false], $session2, Demo::now())['contract'];
        check($l['subscription_id'] === null && count($store->charges((string) $l['id'])) === 1, 'o vitalício vira a cobrança única, sem assinatura');
    } catch (GatewayError $e) {
        check(false, "o sandbox recusou ({$step}): {$e->getMessage()}");
    } finally {
        // Nada fica renovando no sandbox depois do CI.
        foreach ($toCancel as $sub) {
            try {
                $gateway->cancelSubscription($sandboxKey, $sub);
            } catch (GatewayError) {
                echo "   ↳ uma assinatura de teste não foi apagada no sandbox\n";
            }
        }
    }
}

echo "\n" . ($failed ? "❌ falhou ({$total} verificações)" : "✅ {$total} verificações verdes") . "\n";
exit($failed ? 1 : 0);
