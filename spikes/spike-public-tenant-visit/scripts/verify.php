<?php
declare(strict_types=1);

// Prova o spike da visita pública (US119) com instituições fictícias: a marcação com a auditoria, a lista só com as
// públicas, a leitura só do que está publicado, o 404 igual (sem tocar no banco de quem não é pública), nenhum dado
// pessoal nas respostas, o ETag com o 304 e o limite por IP. No fim, as medições.
//   SPIKE_MYSQL_HOST/PORT/USER/PASS: o usuário "do site" (o mesmo do CI do labs)
//   SPIKE_MYSQL_ROOT_USER/ROOT_PASS: faz o papel do cPanel (cria os bancos e liga o usuário a eles)
// ATENÇÃO: o script apaga e recria os bancos `spv_*` do servidor informado. Use um MySQL de teste.

require_once dirname(__DIR__) . '/src/factory.php';

use Spike\PublicVisit\Db\CountingPdo;
use Spike\PublicVisit\Db\SqlFile;
use Spike\PublicVisit\Http\VisitApi;
use Spike\PublicVisit\Platform\Actor;
use Spike\PublicVisit\Platform\Institutions;
use Spike\PublicVisit\Platform\ListingForbidden;
use Spike\PublicVisit\Tenant\TenantDatabaseName;
use Spike\PublicVisit\Visit\PlatformCatalog;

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

echo "== As regras sem banco ==\n";
check(TenantDatabaseName::for(1) === 'spv_t001' && TenantDatabaseName::for(1234) === 'spv_t1234' && !TenantDatabaseName::isValid('spv_t001`; DROP') && !TenantDatabaseName::isValid('spv_platform'), 'o nome do banco da instituição segue a regra, e um nome forjado não passa');
$slugOk = static fn (string $s): bool => preg_match(Institutions::SLUG_PATTERN, $s) === 1;
check($slugOk('aurora') && $slugOk('escola-2') && !$slugOk('Aurora') && !$slugOk("aurora'--") && !$slugOk('a') && !$slugOk(str_repeat('a', 21)) && !$slugOk('../x'), 'o slug pedido na URL só passa no formato do PMLife (nada de maiúscula, aspa, barra ou tamanho fora)');

$host = getenv('SPIKE_MYSQL_HOST');
$rootPass = getenv('SPIKE_MYSQL_ROOT_PASS');
if (!$host || $rootPass === false) {
    echo "\n⚠️  Sem SPIKE_MYSQL_* e SPIKE_MYSQL_ROOT_PASS: só as regras sem banco foram testadas.\n";
    echo "\n" . ($failed ? '❌' : '✅') . " {$total} verificações\n";
    exit($failed ? 1 : 0);
}
$port = (int) (getenv('SPIKE_MYSQL_PORT') ?: 3306);
$user = (string) getenv('SPIKE_MYSQL_USER');
$pass = (string) getenv('SPIKE_MYSQL_PASS');
$cpanel = new PDO("mysql:host={$host};port={$port};charset=utf8mb4", (string) (getenv('SPIKE_MYSQL_ROOT_USER') ?: 'root'), (string) $rootPass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$version = (string) $cpanel->getAttribute(PDO::ATTR_SERVER_VERSION);
echo "\n== MySQL {$version} ==\n";

// O papel do cPanel: o banco da plataforma e os das instituições Aurora (1, pública), Boreal (2, não pública),
// Celeste (3, pública, sem sede própria), Delta (4, pública mas desativada) e Eco (5, pública, sem banco ligado).
// As outras 45 do cadastro não são públicas e não têm banco.
$platform = 'spv_platform';
$drop = static function () use ($cpanel, $user): void {
    foreach ($cpanel->query("SHOW DATABASES LIKE 'spv\\_%'")->fetchAll(PDO::FETCH_COLUMN) as $db) {
        $cpanel->exec("DROP DATABASE `{$db}`");
    }
    // O MySQL guarda o GRANT de um banco depois do DROP DATABASE (achado da US47): a limpeza revoga também.
    try {
        $cpanel->exec("REVOKE ALL PRIVILEGES ON `spv\\_%`.* FROM '{$user}'@'%'");
    } catch (PDOException) {
        // sem GRANT para revogar
    }
};
$drop();
$cpanel->exec("CREATE DATABASE `{$platform}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
foreach ([1, 2, 3, 4] as $id) {
    $cpanel->exec('CREATE DATABASE `' . TenantDatabaseName::for($id) . '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
}
$cpanel->exec("GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX ON `spv\\_%`.* TO '{$user}'@'%'");

$pdo = new CountingPdo("mysql:host={$host};port={$port};charset=utf8mb4", $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]);
foreach (glob("{$root}/migrations/mysql-platform/*.sql") ?: [] as $file) {
    SqlFile::apply($pdo, $platform, $file);
}
foreach ([1, 2, 3, 4] as $id) {
    foreach (glob("{$root}/migrations/mysql-tenant/*.sql") ?: [] as $file) {
        SqlFile::apply($pdo, TenantDatabaseName::for($id), $file);
    }
}
check((int) $pdo->query("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = '{$platform}' AND TABLE_NAME = 'tenants' AND COLUMN_NAME = 'public_listed' AND COLUMN_DEFAULT = '0'")->fetchColumn() === 1, 'a migration 002 acrescenta public_listed desligada por padrão (um ALTER simples, que o 5.7 aceita)');

// --- Os dados fictícios ---
$insertTenant = $pdo->prepare("INSERT INTO `{$platform}`.`tenants` (id, slug, name, active, public_listed, db_state) VALUES (?, ?, ?, ?, ?, ?)");
$seed = [
    [1, 'aurora', 'Escola Aurora', 1, 1, 'active'],
    [2, 'boreal', 'Colégio Boreal', 1, 0, 'active'],
    [3, 'celeste', 'Instituto Celeste', 1, 1, 'active'],
    [4, 'delta', 'Academia Delta', 0, 1, 'active'],
    [5, 'eco', 'Escola Eco', 1, 1, 'none'],
];
for ($id = 6; $id <= 50; $id++) {
    $seed[] = [$id, sprintf('escola-%03d', $id), sprintf('Escola %03d', $id), 1, 0, 'none'];
}
foreach ($seed as $row) {
    $insertTenant->execute($row);
}
$now = new DateTimeImmutable('2026-12-23 10:00:00');
$publish = static function (int $tenant, string $kind, string $slug, int $version, array $content) use ($pdo, $now): void {
    $json = (string) json_encode($content, JSON_UNESCAPED_UNICODE);
    $pdo->prepare('INSERT INTO `' . TenantDatabaseName::for($tenant) . '`.`course_documents` (kind, slug, version, content, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        ->execute([$kind, $slug, $version, $json, hash('sha256', $json), $now->format('Y-m-d H:i:s')]);
};
$draft = static function (int $tenant, string $kind, string $slug, array $content) use ($pdo, $now): void {
    $pdo->prepare('INSERT INTO `' . TenantDatabaseName::for($tenant) . '`.`course_document_drafts` (kind, slug, content, updated_at) VALUES (?, ?, ?, ?)')
        ->execute([$kind, $slug, (string) json_encode($content), $now->format('Y-m-d H:i:s')]);
};
/**
 * Um curso do tamanho do curso da vitrine do PMLife (cerca de 64 KB de JSON e 17 KB em gzip), com 6 fases e 8 salas
 * por fase. O texto dos quadros sai de palavras sorteadas com semente fixa, para o gzip não comprimir como se fosse
 * uma frase repetida.
 */
$bigCourse = static function (string $title): array {
    mt_srand(119);
    $words = ['duplicata', 'cliente', 'missão', 'produto', 'métrica', 'roadmap', 'sacado', 'cedente', 'git', 'deploy', 'teste', 'requisito', 'valor', 'prazo', 'squad', 'entrega', 'risco', 'contrato', 'banco', 'consulta', 'tabela', 'índice', 'versão', 'feedback'];
    $text = static function (int $n) use ($words): string {
        $out = [];
        for ($k = 0; $k < $n; $k++) {
            $out[] = $words[mt_rand(0, count($words) - 1)] . mt_rand(0, 99);
        }
        return implode(' ', $out) . '.';
    };
    $phases = [];
    for ($p = 1; $p <= 6; $p++) {
        $interiors = [];
        for ($i = 1; $i <= 8; $i++) {
            $items = [];
            for ($w = 1; $w <= 3; $w++) {
                $items[] = ['id' => "q{$p}-{$i}-{$w}", 'kind' => 'board', 'wall' => 'north', 'offset' => $w * 3 - 6, 'width' => 2.5, 'textKey' => $text(38)];
            }
            $interiors[] = ['buildingId' => "predio-{$p}-{$i}", 'halfSize' => 9, 'stations' => [['questId' => "missao-{$p}-{$i}", 'x' => 0, 'z' => -4]], 'wallItems' => $items];
        }
        $phases[] = ['id' => "fase-{$p}", 'title' => ['pt-BR' => "Fase {$p}", 'en-US' => "Phase {$p}"], 'city' => ['buildings' => [], 'interiors' => $interiors]];
    }
    return ['title' => ['pt-BR' => $title, 'en-US' => $title], 'phases' => $phases];
};
$catalog = new PlatformCatalog(
    ['city' => ['buildings' => [['id' => 'portal-cursos', 'label' => 'Portal dos cursos']]], 'origin' => 'sede-padrao-da-plataforma'],
    ['demo-course' => [
        1 => ['title' => ['pt-BR' => 'Curso-modelo', 'en-US' => 'Model course'], 'phases' => [['id' => 'fase-1']]],
        2 => ['title' => ['pt-BR' => 'Curso-modelo v2', 'en-US' => 'Model course v2'], 'phases' => [['id' => 'fase-1'], ['id' => 'fase-2']]],
    ]],
);

// Aurora: a sede publicada duas vezes (vale a 2), um rascunho da sede, um curso próprio grande, um curso só em
// rascunho e o curso-modelo vinculado na v1 (a plataforma já tem a v2), com a camada que troca o título.
$publish(1, 'headquarters', 'sede', 1, ['city' => ['buildings' => []], 'marker' => 'AURORA-SEDE-V1']);
$publish(1, 'headquarters', 'sede', 2, ['city' => ['buildings' => [['id' => 'portal-cursos']]], 'marker' => 'AURORA-SEDE-V2']);
$draft(1, 'headquarters', 'sede', ['marker' => 'RASCUNHO-SECRETO-AURORA']);
$publish(1, 'course', 'ingles', 1, $bigCourse('Inglês para o trabalho'));
$draft(1, 'course', 'rascunho', ['title' => ['pt-BR' => 'CURSO-SO-RASCUNHO']]);
$publish(1, 'overlay', 'demo-course', 1, ['title' => ['pt-BR' => 'Curso-modelo da Aurora']]);
$pdo->prepare('INSERT INTO `spv_t001`.`course_links` (course_id, adopted_version, overlay_version) VALUES (?, ?, ?)')->execute(['demo-course', 1, 1]);
// Boreal (não pública): a sede e um curso, que nunca podem sair pela visita.
$publish(2, 'headquarters', 'sede', 1, ['marker' => 'BOREAL-PRIVADO-SEDE']);
$publish(2, 'course', 'segredo', 1, ['title' => ['pt-BR' => 'BOREAL-PRIVADO-CURSO']]);
// Delta (desativada, mas marcada): a sede também nunca pode sair.
$publish(4, 'headquarters', 'sede', 1, ['marker' => 'DELTA-DESATIVADA-SEDE']);
// As pessoas e o progresso de cada instituição: só existem para a busca provar que nada disso vaza.
$people = [];
foreach ([1 => 'aurora', 2 => 'boreal', 3 => 'celeste', 4 => 'delta'] as $tid => $slug) {
    foreach (['Ana Souza', 'Bruno Lima', 'Carla Dias'] as $n => $name) {
        $email = strtolower(str_replace(' ', '.', $name)) . "@{$slug}.test";
        $people[] = $email;
        $people[] = "{$name} ({$slug})";
        $pdo->prepare('INSERT INTO `' . TenantDatabaseName::for($tid) . '`.`people` (id, tenant_id, email, display_name) VALUES (?, ?, ?, ?)')->execute([$n + 1, $tid, $email, "{$name} ({$slug})"]);
        $pdo->prepare('INSERT INTO `' . TenantDatabaseName::for($tid) . '`.`quest_completions` (tenant_id, user_id, quest_id, completed_at) VALUES (?, ?, ?, ?)')->execute([$tid, $n + 1, 'PROGRESSO-PRIVADO', $now->format('Y-m-d H:i:s')]);
    }
}

$app = spike_public_visit($pdo, $platform, $catalog, 1_000_000, 'sal-de-teste');
$api = $app['api'];
$ip = '203.0.113.10';
$clock = $now->getTimestamp();
$get = static fn (array $query, array $headers = []): array => $api->handle('GET', $query, $headers, $ip, $clock);
$data = static fn (array $res): array => json_decode($res[1], true)['data'] ?? [];
$bodies = [];

echo "\n== A lista das instituições públicas ==\n";
$list = $get(['route' => 'institutions']);
$bodies[] = $list[1];
check($list[0] === 200 && $data($list)['institutions'] === [['slug' => 'aurora', 'name' => 'Escola Aurora'], ['slug' => 'celeste', 'name' => 'Instituto Celeste']], 'Gherkin: só a Aurora e a Celeste, por nome; a Boreal (não pública), a Delta (desativada) e a Eco (sem banco) ficam de fora');
check(!str_contains($list[1], '"id"') && !str_contains($list[1], 'count') && !str_contains($list[1], 'active'), 'a lista traz só o slug e o nome: nem o id, nem contagens, nem o estado');

echo "\n== A visita: só o que está publicado ==\n";
$hq = $get(['route' => 'headquarters', 'tenant' => 'aurora']);
$bodies[] = $hq[1];
check($hq[0] === 200 && $data($hq)['source'] === 'tenant' && $data($hq)['version'] === 2 && $data($hq)['content']['marker'] === 'AURORA-SEDE-V2' && $data($hq)['tenant'] === ['slug' => 'aurora', 'name' => 'Escola Aurora'], 'a sede da Aurora vem na última versão publicada, com o nome dela para o aviso da visita');
$celeste = $get(['route' => 'headquarters', 'tenant' => 'celeste']);
$bodies[] = $celeste[1];
check($celeste[0] === 200 && $data($celeste)['source'] === 'platform' && $data($celeste)['content']['origin'] === 'sede-padrao-da-plataforma', 'a Celeste, que nunca publicou a sede, mostra a sede padrão da plataforma');
$courses = $get(['route' => 'courses', 'tenant' => 'aurora']);
$bodies[] = $courses[1];
$byId = array_column($data($courses)['courses'] ?? [], null, 'courseId');
check(array_keys($byId) === ['demo-course', 'aurora.ingles'] && $byId['demo-course']['version'] === 1 && $byId['demo-course']['overlayVersion'] === 1 && $byId['demo-course']['title']['pt-BR'] === 'Curso-modelo da Aurora', 'os cursos: o vinculado na versão adotada (a v1, não a v2 da plataforma), com a camada da Aurora, e o próprio publicado; o curso só em rascunho fica de fora');
$linked = $get(['route' => 'course', 'tenant' => 'aurora', 'courseId' => 'demo-course']);
$own = $get(['route' => 'course', 'tenant' => 'aurora', 'courseId' => 'aurora.ingles']);
$bodies[] = $linked[1];
$bodies[] = $own[1];
check($linked[0] === 200 && count($data($linked)['content']['phases']) === 1 && $data($linked)['content']['title'] === ['pt-BR' => 'Curso-modelo da Aurora', 'en-US' => 'Model course'] && $own[0] === 200 && count($data($own)['content']['phases']) === 6, 'o curso vinculado vem como os alunos da Aurora o veem (a v1 com a camada), e o próprio vem inteiro');

echo "\n== O 404 igual, sem tocar no banco de quem não é pública ==\n";
$cases = ['não existe' => 'nao-existe', 'não pública' => 'boreal', 'desativada' => 'delta', 'sem banco' => 'eco', 'forjado' => "aurora';--", 'vazio' => ''];
$same = true;
$touched = [];
foreach ($cases as $label => $slug) {
    foreach (['headquarters', 'courses', 'course'] as $route) {
        $pdo->log = [];
        $res = $get(['route' => $route, 'tenant' => $slug, 'courseId' => 'demo-course']);
        $bodies[] = $res[1];
        $same = $same && $res[0] === 404 && $res[1] === VisitApi::NOT_FOUND && ($res[2]['Cache-Control'] ?? '') === 'no-store';
        foreach ($pdo->log as $sql) {
            if (preg_match('/spv_t\d+/', $sql) === 1) {
                $touched[] = "{$label}: {$sql}";
            }
        }
    }
}
check($same, 'Gherkin: a que não existe, a não pública, a desativada, a sem banco, o slug forjado e o vazio dão o mesmo 404 NOT_FOUND, byte a byte, sem cache');
check($touched === [], 'nesses pedidos, nenhum SQL cita o banco de uma instituição: só o cadastro da plataforma é lido');
$cross = $get(['route' => 'course', 'tenant' => 'aurora', 'courseId' => 'boreal.segredo']);
$draftOnly = $get(['route' => 'course', 'tenant' => 'aurora', 'courseId' => 'aurora.rascunho']);
$unknownRoute = $get(['route' => 'people', 'tenant' => 'aurora']);
check($cross[1] === VisitApi::NOT_FOUND && $draftOnly[1] === VisitApi::NOT_FOUND && $unknownRoute[1] === VisitApi::NOT_FOUND, 'pela Aurora, o curso da Boreal, o curso só em rascunho e uma rota que não existe também são o mesmo 404');
check($api->handle('POST', ['route' => 'institutions'], [], $ip, $clock)[0] === 405, 'só GET: um POST recebe 405');

echo "\n== Nenhum dado pessoal nem rascunho ==\n";
$all = implode("\n", $bodies);
$leaks = array_values(array_filter(array_merge($people, ['RASCUNHO-SECRETO-AURORA', 'CURSO-SO-RASCUNHO', 'BOREAL-PRIVADO', 'DELTA-DESATIVADA', 'PROGRESSO-PRIVADO', '@']), static fn (string $needle): bool => str_contains($all, $needle)));
check($leaks === [], 'em todas as respostas acima, nenhum e-mail, nome de pessoa, progresso, rascunho ou documento da Boreal e da Delta (' . count($people) . ' pessoas procuradas)');

echo "\n== O cache: ETag e 304 ==\n";
$etag = $own[2]['ETag'] ?? '';
$again = $get(['route' => 'course', 'tenant' => 'aurora', 'courseId' => 'aurora.ingles'], ['If-None-Match' => $etag]);
check($etag !== '' && ($own[2]['Cache-Control'] ?? '') === 'public, max-age=60' && $again[0] === 304 && $again[1] === '' && ($again[2]['ETag'] ?? '') === $etag, 'a resposta vai com ETag e public, max-age=60; com o If-None-Match igual, 304 sem corpo');
$publish(1, 'course', 'ingles', 2, $bigCourse('Inglês para o trabalho, 2ª edição'));
$changed = $get(['route' => 'course', 'tenant' => 'aurora', 'courseId' => 'aurora.ingles'], ['If-None-Match' => $etag]);
check($changed[0] === 200 && ($changed[2]['ETag'] ?? '') !== $etag && $data($changed)['version'] === 2, 'publicada uma versão nova, o mesmo ETag recebe 200 com o documento novo');

echo "\n== A marcação e a auditoria ==\n";
$listing = $app['listing'];
$refused = static function (callable $call): bool {
    try {
        $call();
        return false;
    } catch (ListingForbidden) {
        return true;
    }
};
$auditCount = static fn (int $tenant): int => (int) $pdo->query("SELECT COUNT(*) FROM `{$platform}`.`audit_log` WHERE tenant_id = {$tenant} AND action = 'institution.public_listed'")->fetchColumn();
check($refused(fn () => $listing->set('boreal', true, new Actor(11, 'student', 'boreal'), $now)) && $refused(fn () => $listing->set('boreal', true, new Actor(12, 'tenant_admin', 'aurora'), $now)) && $auditCount(2) === 0, 'o aluno da Boreal e o master da Aurora não mudam a marcação da Boreal (403), e nada vai para a auditoria');
check($listing->set('boreal', true, new Actor(21, 'tenant_admin', 'boreal'), $now) && !$listing->set('boreal', true, new Actor(21, 'tenant_admin', 'boreal'), $now) && $auditCount(2) === 1, 'o master da Boreal marca a opção (uma linha na auditoria); marcar de novo não grava nada');
$withBoreal = $data($get(['route' => 'institutions']))['institutions'];
$borealHq = $get(['route' => 'headquarters', 'tenant' => 'boreal']);
check(array_column($withBoreal, 'slug') === ['boreal', 'aurora', 'celeste'] && $borealHq[0] === 200, 'a Boreal entra na lista no pedido seguinte, na ordem do nome (Colégio Boreal), e passa a ser visitada');
check($listing->set('boreal', false, new Actor(1, 'platform_admin', 'pmlife'), $now) && $auditCount(2) === 2 && $get(['route' => 'headquarters', 'tenant' => 'boreal'])[1] === VisitApi::NOT_FOUND && array_column($data($get(['route' => 'institutions']))['institutions'], 'slug') === ['aurora', 'celeste'], 'Gherkin: desmarcada (aqui pelo master da plataforma), sai da lista e volta ao 404 no pedido seguinte; a auditoria guarda quem mudou');
$row = $pdo->query("SELECT actor_id, actor_role, detail FROM `{$platform}`.`audit_log` WHERE tenant_id = 2 ORDER BY id DESC LIMIT 1")->fetch(PDO::FETCH_ASSOC);
check($row === ['actor_id' => 1, 'actor_role' => 'platform_admin', 'detail' => '{"public":false}'], 'a linha da auditoria: quem mudou, o papel e o valor novo');

echo "\n== O limite por IP ==\n";
$tight = spike_public_visit($pdo, $platform, $catalog, 5, 'sal-de-teste')['api'];
$codes = [];
for ($i = 0; $i < 6; $i++) {
    $codes[] = $tight->handle('GET', ['route' => 'institutions'], [], '198.51.100.7', $clock + 600)[0];
}
$limited = $tight->handle('GET', ['route' => 'institutions'], [], '198.51.100.7', $clock + 600);
$other = $tight->handle('GET', ['route' => 'institutions'], [], '198.51.100.8', $clock + 600)[0];
$next = $tight->handle('GET', ['route' => 'institutions'], [], '198.51.100.7', $clock + 660)[0];
check($codes === [200, 200, 200, 200, 200, 429] && ($limited[2]['Retry-After'] ?? '') === '60' && $other === 200 && $next === 200, 'com o limite de 5 por minuto: o 6º pedido do mesmo IP recebe 429 com Retry-After; outro IP passa, e a janela seguinte libera');
$stored = implode(',', $pdo->query("SELECT bucket FROM `{$platform}`.`visit_rate_limit`")->fetchAll(PDO::FETCH_COLUMN));
check(!str_contains($stored, '198.51.100') && !str_contains($stored, '203.0.113') && (int) $pdo->query("SELECT COUNT(*) FROM `{$platform}`.`visit_rate_limit` WHERE window_start < " . (intdiv($clock + 660, 60) * 60) . " AND bucket = '" . hash('sha256', 'sal-de-teste|198.51.100.7') . "'")->fetchColumn() === 0, 'o IP nunca é gravado (só o hash com o sal), e a janela velha do mesmo IP é apagada na batida seguinte');

echo "\n== Medições (MySQL {$version}, uma conexão, média de 200 pedidos) ==\n";
$measure = static function (array $query, array $headers = [], int $n = 200) use ($api, $ip, $clock): array {
    $times = [];
    $res = [];
    for ($i = 0; $i < $n; $i++) {
        $t = hrtime(true);
        $res = $api->handle('GET', $query, $headers, $ip, $clock);
        $times[] = (hrtime(true) - $t) / 1e6;
    }
    sort($times);
    return ['avg' => array_sum($times) / $n, 'p95' => $times[(int) floor($n * 0.95) - 1], 'bytes' => strlen($res[1]), 'res' => $res];
};
$row = static fn (string $label, array $m): string => sprintf("| %s | %.2f ms | %.2f ms | %s |\n", $label, $m['avg'], $m['p95'], $m['bytes'] > 0 ? number_format($m['bytes'] / 1024, 1, ',', '') . ' KB (gzip ' . number_format(strlen((string) gzencode($m['res'][1], 6)) / 1024, 1, ',', '') . ' KB)' : '0 (304)');
$mList = $measure(['route' => 'institutions']);
$mHq = $measure(['route' => 'headquarters', 'tenant' => 'aurora']);
$mCourses = $measure(['route' => 'courses', 'tenant' => 'aurora']);
$mCourse = $measure(['route' => 'course', 'tenant' => 'aurora', 'courseId' => 'aurora.ingles']);
$m304 = $measure(['route' => 'course', 'tenant' => 'aurora', 'courseId' => 'aurora.ingles'], ['If-None-Match' => $mCourse['res'][2]['ETag']]);
$mMissing = $measure(['route' => 'headquarters', 'tenant' => 'nao-existe']);
$mPrivate = $measure(['route' => 'headquarters', 'tenant' => 'boreal']);
echo "| Pedido | Média | p95 | Resposta |\n| :--- | :--- | :--- | :--- |\n";
echo $row('lista (50 instituições, 2 públicas)', $mList) . $row('sede da Aurora', $mHq) . $row('cursos da Aurora', $mCourses) . $row('curso grande (6 fases, 48 salas)', $mCourse) . $row('o mesmo curso com If-None-Match', $m304) . $row('404: não existe', $mMissing) . $row('404: não pública', $mPrivate);
for ($id = 51; $id <= 200; $id++) {
    $insertTenant->execute([$id, sprintf('escola-%03d', $id), sprintf('Escola %03d', $id), 1, $id % 10 === 0 ? 1 : 0, $id % 10 === 0 ? 'active' : 'none']);
}
$mList200 = $measure(['route' => 'institutions']);
echo $row('lista (200 instituições, 17 públicas)', $mList200);
$limiterOnly = (static function () use ($pdo, $platform): array {
    $limiter = new Spike\PublicVisit\Http\RateLimiter($pdo, $platform, 1_000_000, 'sal-de-teste');
    $times = [];
    for ($i = 0; $i < 200; $i++) {
        $t = hrtime(true);
        $limiter->hit('192.0.2.1', 1_800_000_000);
        $times[] = (hrtime(true) - $t) / 1e6;
    }
    sort($times);
    return ['avg' => array_sum($times) / 200, 'p95' => $times[189]];
})();
printf("| só o limite por IP (o INSERT e a leitura) | %.2f ms | %.2f ms | — |\n", $limiterOnly['avg'], $limiterOnly['p95']);
$publicNow = count($data($mList200['res'])['institutions']);
check($publicNow === 17, 'com 200 instituições no cadastro, a lista traz as 17 públicas com banco');
$sqlOf = static function (string $slug) use ($pdo, $api, $ip, $clock): array {
    $pdo->log = [];
    $api->handle('GET', ['route' => 'headquarters', 'tenant' => $slug], [], $ip, $clock);
    return $pdo->log;
};
$missingSql = $sqlOf('nao-existe');
check($missingSql === $sqlOf('boreal') && $missingSql === $sqlOf('delta') && $missingSql === $sqlOf('eco'), sprintf('o 404 da que não existe, o da não pública, o da desativada e o da sem banco mandam os mesmos %d SQL ao banco (o limite e uma leitura do cadastro): o trabalho é igual, e o tempo não revela quem existe (%.2f ms e %.2f ms na média, dentro do ruído do commit do limite)', count($missingSql), $mMissing['avg'], $mPrivate['avg']));
check($m304['bytes'] === 0 && $mCourse['bytes'] > 55_000, sprintf('o 304 economiza os %s KB do curso inteiro a cada visita repetida', number_format($mCourse['bytes'] / 1024, 1, ',', '')));

$drop();
echo "\n" . ($failed ? '❌' : '✅') . " {$total} verificações\n";
exit($failed ? 1 : 0);
