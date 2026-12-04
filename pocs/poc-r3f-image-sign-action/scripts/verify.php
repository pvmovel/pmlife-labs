<?php
declare(strict_types=1);

// Prova a parte do servidor da placa (US81), em quatro blocos:
//   1. as regras puras, com os casos compartilhados com o TypeScript (cases/*.json): o link, os IPs e o tipo;
//   2. o download contra SSRF com um DNS e um transporte FALSOS, contando os pedidos: o que é recusado nunca chega a sair;
//   3. a regravação com o GD (metadados, 1024 px, a "bomba" de pixels) e, com o curl, o download DE VERDADE de um
//      servidor https local (scripts/tls-fixture.mjs, certificado próprio) pelo IP fixado;
//   4. com o banco (SPIKE_MYSQL_*), a importação inteira: a cota cresce com o tamanho regravado, o arquivo falso e a cota
//      cheia não deixam nada no disco.
// Sem o GD, o curl, o node ou o openssl, os blocos que precisam deles são PULADOS no computador de quem roda, e FALHAM
// no CI (CI=true): lá eles são obrigatórios. ATENÇÃO: o bloco 4 apaga as tabelas poc_is_* do banco informado.
// Dados 100% fictícios (example.org, Instituto Aurora).

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Poc\ImageSign\DiskStore;
use Poc\ImageSign\HttpResponse;
use Poc\ImageSign\HttpTransport;
use Poc\ImageSign\CurlTransport;
use Poc\ImageSign\ImageImporter;
use Poc\ImageSign\ImageReencoder;
use Poc\ImageSign\ImageSniffer;
use Poc\ImageSign\IpPolicy;
use Poc\ImageSign\LinkFetcher;
use Poc\ImageSign\PdoImageRecords;
use Poc\ImageSign\PdoQuotaStore;
use Poc\ImageSign\Resolver;
use Poc\ImageSign\SignRejected;
use Poc\ImageSign\UrlGuard;

$root = dirname(__DIR__);
$failed = false;
$ci = getenv('CI') === 'true';

function check(bool $ok, string $label): void
{
    global $failed;
    echo ($ok ? '✅ ' : '❌ ') . $label . "\n";
    if (!$ok) {
        $failed = true;
    }
}

/** Um bloco que precisa de algo que esta máquina não tem: pulado aqui, reprovado no CI. */
function missing(string $what): void
{
    global $ci;
    if ($ci) {
        check(false, "o CI precisa de {$what}");
    } else {
        echo "⏭️  pulado: falta {$what} nesta máquina (no CI é obrigatório)\n";
    }
}

/** Tenta e devolve o código da recusa (ou 'OK'). */
function attempt(callable $fn): string
{
    try {
        $fn();
        return 'OK';
    } catch (SignRejected $e) {
        return $e->errorCode;
    }
}

/** @return array<int, array<string, mixed>> */
function cases(string $name): array
{
    global $root;
    return json_decode((string) file_get_contents("{$root}/cases/{$name}.json"), true)['cases'];
}

/** Pasta temporária própria, apagada no fim. */
function temp_dir(string $name): string
{
    $dir = sys_get_temp_dir() . '/poc-is-' . $name . '-' . bin2hex(random_bytes(4));
    mkdir($dir, 0700, true);
    register_shutdown_function(static function () use ($dir): void {
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
        foreach ($it as $f) {
            $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname());
        }
        rmdir($dir);
    });
    return $dir;
}

/** O DNS falso: cada nome com os IPs da lista (os nomes de fora não resolvem). */
final class FakeResolver implements Resolver
{
    /** @param array<string, list<string>> $map */
    public function __construct(private array $map)
    {
    }

    public function resolve(string $host): array
    {
        return $this->map[$host] ?? [];
    }
}

/** O transporte falso: responde pelo caminho e guarda cada pedido (o endereço e o IP fixado). */
final class FakeTransport implements HttpTransport
{
    /** @var list<array{url: string, ip: string}> */
    public array $calls = [];

    /** @param array<string, HttpResponse> $routes */
    public function __construct(private array $routes)
    {
    }

    public function get(string $url, string $host, string $ip, int $maxBytes): HttpResponse
    {
        $this->calls[] = ['url' => $url, 'ip' => $ip];
        return $this->routes[$url] ?? new HttpResponse(404, null, '');
    }
}

/** Conta os pedidos que o transporte de verdade fez. */
final class CountingTransport implements HttpTransport
{
    public int $calls = 0;

    public function __construct(private HttpTransport $inner)
    {
    }

    public function get(string $url, string $host, string $ip, int $maxBytes): HttpResponse
    {
        $this->calls++;
        return $this->inner->get($url, $host, $ip, $maxBytes);
    }
}

$logo = (string) file_get_contents("{$root}/src/Content/samples/aurora-marca.png");

// ------------------------------------------------------------------ 1. as regras puras (os mesmos casos do TypeScript)
echo "\n== 1. As regras: o link, os IPs e o tipo (cases/*.json, os mesmos do TypeScript)\n";
$guard = new UrlGuard();
$bad = [];
foreach (cases('site-links') as $c) {
    $got = attempt(static fn () => $guard->check($c['url']));
    $want = $c['ok'] ? 'OK' : 'LINK_' . $c['reason'];
    if ($got !== $want) {
        $bad[] = json_encode($c['url']) . " deu {$got}, esperado {$want}";
    }
    if ($c['ok'] && $got === 'OK' && $guard->check($c['url'])['host'] !== $c['domain']) {
        $bad[] = json_encode($c['url']) . ' com o domínio errado';
    }
}
check($bad === [], 'UrlGuard: os ' . count(cases('site-links')) . ' casos do link iguais ao navegador (só https, 443, sem IP escrito, sem usuário e senha, com domínio)' . ($bad ? ': ' . implode('; ', $bad) : ''));

$policy = new IpPolicy();
$bad = [];
foreach (cases('ip-ranges') as $c) {
    if ($policy->isBlocked($c['ip']) !== $c['blocked']) {
        $bad[] = "{$c['ip']} deveria " . ($c['blocked'] ? 'ser bloqueado' : 'passar');
    }
}
check($bad === [], 'IpPolicy: os ' . count(cases('ip-ranges')) . ' casos de IP (rede interna, loopback, metadados da nuvem, IPv6 local e o IPv4 dentro do IPv6 bloqueados; os públicos passam)' . ($bad ? ': ' . implode('; ', $bad) : ''));

$sniffer = new ImageSniffer();
$bad = [];
foreach (cases('image-heads') as $c) {
    if ($sniffer->detect((string) hex2bin($c['hex'])) !== $c['type']) {
        $bad[] = $c['name'];
    }
}
check($bad === [], 'ImageSniffer: os ' . count(cases('image-heads')) . ' casos de assinatura iguais ao navegador (SVG, script com nome de .jpg, PDF e executável recusados)' . ($bad ? ': ' . implode('; ', $bad) : ''));

// ------------------------------------------------------------------ 2. o download contra SSRF, sem rede
echo "\n== 2. O download pelo link contra SSRF (DNS e transporte falsos: conta os pedidos)\n";
$dns = new FakeResolver([
    'cdn.aurora.example.org' => ['93.184.215.14'],
    'intranet.aurora.example.org' => ['10.0.0.5'],
    'metadados.aurora.example.org' => ['169.254.169.254'],
    'misto.aurora.example.org' => ['93.184.215.14', '127.0.0.1'],
    'ipv6-local.aurora.example.org' => ['::1'],
    'mapeado.aurora.example.org' => ['::ffff:10.0.0.5'],
]);
$fetcherWith = static fn (FakeTransport $t): LinkFetcher => new LinkFetcher($guard, $policy, $dns, $t);

$t = new FakeTransport(['https://cdn.aurora.example.org/logo.png' => new HttpResponse(200, null, $logo)]);
$got = $fetcherWith($t)->fetch('https://cdn.aurora.example.org/logo.png');
check($got['bytes'] === $logo && $t->calls === [['url' => 'https://cdn.aurora.example.org/logo.png', 'ip' => '93.184.215.14']], 'Gherkin "Imagem por link": o PNG público é baixado, e o pedido vai ao IP conferido (fixado no transporte)');

foreach ([
    'https://intranet.aurora.example.org/logo.png' => 'o nome que aponta para a rede interna (10.0.0.5)',
    'https://metadados.aurora.example.org/latest/meta-data/' => 'o endereço de metadados da nuvem (169.254.169.254)',
    'https://misto.aurora.example.org/logo.png' => 'o nome com um IP público E um loopback (basta um interno)',
    'https://ipv6-local.aurora.example.org/logo.png' => 'o IPv6 local (::1)',
    'https://mapeado.aurora.example.org/logo.png' => 'o IPv4 interno dentro do IPv6 (::ffff:10.0.0.5)',
] as $url => $label) {
    $t = new FakeTransport([]);
    $code = attempt(static fn () => $fetcherWith($t)->fetch($url));
    check($code === 'LINK_BLOCKED' && $t->calls === [], "Gherkin \"Link para a rede interna\": {$label} é recusado sem nenhum pedido");
}

$t = new FakeTransport(['https://cdn.aurora.example.org/logo.png' => new HttpResponse(302, 'https://intranet.aurora.example.org/admin', '')]);
check(attempt(static fn () => $fetcherWith($t)->fetch('https://cdn.aurora.example.org/logo.png')) === 'LINK_BLOCKED' && count($t->calls) === 1, 'Gherkin "Link que redireciona para a rede interna": recusado, e o pedido interno nunca acontece (só o 1º pedido saiu)');

$t = new FakeTransport(['https://cdn.aurora.example.org/logo.png' => new HttpResponse(301, 'http://cdn.aurora.example.org/logo.png', '')]);
check(attempt(static fn () => $fetcherWith($t)->fetch('https://cdn.aurora.example.org/logo.png')) === 'LINK_NOT_HTTPS' && count($t->calls) === 1, 'o redirecionamento para http é recusado');

$t = new FakeTransport(['https://cdn.aurora.example.org/logo.png' => new HttpResponse(302, 'https://192.168.0.1/', '')]);
check(attempt(static fn () => $fetcherWith($t)->fetch('https://cdn.aurora.example.org/logo.png')) === 'LINK_IP_LITERAL' && count($t->calls) === 1, 'o redirecionamento para um IP escrito é recusado');

$loop = new FakeTransport([
    'https://cdn.aurora.example.org/a' => new HttpResponse(302, '/b', ''),
    'https://cdn.aurora.example.org/b' => new HttpResponse(302, '/c', ''),
    'https://cdn.aurora.example.org/c' => new HttpResponse(302, '/d', ''),
    'https://cdn.aurora.example.org/d' => new HttpResponse(302, '/e', ''),
]);
check(attempt(static fn () => $fetcherWith($loop)->fetch('https://cdn.aurora.example.org/a')) === 'LINK_TOO_MANY_REDIRECTS' && count($loop->calls) === 4, 'mais de 3 redirecionamentos é recusado (o caminho relativo fica no mesmo domínio)');

$t = new FakeTransport([]);
check(attempt(static fn () => $fetcherWith($t)->fetch('https://nao-existe.aurora.example.org/logo.png')) === 'LINK_UNRESOLVED' && $t->calls === [], 'o nome que não resolve é recusado sem pedido');
check(attempt(static fn () => $fetcherWith(new FakeTransport([]))->fetch('https://cdn.aurora.example.org/sumiu.png')) === 'LINK_HTTP_ERROR', 'o 404 do site de origem é recusado');
check(attempt(static fn () => $fetcherWith(new FakeTransport([]))->fetch('https://10.0.0.5/logo.png')) === 'LINK_IP_LITERAL', 'o IP escrito no link é recusado antes de resolver');

// ------------------------------------------------------------------ 3. o GD e o download de verdade
echo "\n== 3. A imagem regravada (GD) e o download de verdade (curl + https local)\n";
$gd = ImageReencoder::available();
if (!$gd) {
    missing('a extensão gd do PHP');
} else {
    $re = new ImageReencoder();
    $wide = imagecreatetruecolor(3000, 1000);
    imagesavealpha($wide, true);
    imagefill($wide, 0, 0, imagecolorallocatealpha($wide, 250, 176, 5, 40));
    ob_start();
    imagepng($wide);
    $widePng = (string) ob_get_clean();
    $out = $re->reencode($widePng);
    check($out['width'] === 1024 && $out['height'] === 341 && $sniffer->detect(substr($out['bytes'], 0, 16)) === $out['mime'], "a imagem de 3000 × 1000 vira {$out['width']} × {$out['height']} ({$out['mime']}): o lado maior em 1024 px, cabe no orçamento do celular");
    echo '   (WebP no GD desta máquina: ' . (function_exists('imagewebp') ? 'sim' : 'não; sai PNG ou JPEG') . ")\n";

    // Uma foto com EXIF (a localização do GPS) e um "recado" escondido depois do fim da imagem.
    $photo = imagecreatetruecolor(640, 480);
    imagefill($photo, 0, 0, imagecolorallocate($photo, 12, 133, 153));
    ob_start();
    imagejpeg($photo, null, 90);
    $jpeg = (string) ob_get_clean();
    $exif = "Exif\0\0" . 'II*' . "\0" . str_repeat("\0", 8) . 'GPS-LATITUDE-SECRETA -8.0089,-34.8553';
    $app1 = "\xFF\xE1" . pack('n', strlen($exif) + 2) . $exif;
    $withExif = substr($jpeg, 0, 2) . $app1 . substr($jpeg, 2) . '<?php echo "escondido"; ?>';
    $out = $re->reencode($withExif);
    check(str_contains($withExif, 'GPS-LATITUDE') && !str_contains($out['bytes'], 'GPS-LATITUDE') && !str_contains($out['bytes'], 'Exif') && !str_contains($out['bytes'], '<?php'), 'a foto regravada perde o EXIF (a localização do GPS) e o que estava escondido depois da imagem');

    // A "bomba": um PNG minúsculo que declara 20.000 × 20.000 px.
    $ihdr = pack('NNCCCCC', 20000, 20000, 8, 6, 0, 0, 0);
    $bomb = "\x89PNG\r\n\x1A\n" . pack('N', 13) . 'IHDR' . $ihdr . pack('N', crc32('IHDR' . $ihdr));
    check(attempt(static fn () => $re->reencode($bomb)) === 'IMAGE_TOO_MANY_PIXELS', 'a imagem que declara 20.000 × 20.000 px é recusada antes de ser aberta (sem estourar a memória)');
    check(attempt(static fn () => $re->reencode("\x89PNG\r\n\x1A\n" . 'lixo')) === 'IMAGE_INVALID', 'o arquivo com a assinatura de PNG mas sem imagem dentro é recusado');
}

$curl = function_exists('curl_init');
$node = trim((string) shell_exec('command -v node 2>/dev/null'));
$openssl = trim((string) shell_exec('command -v openssl 2>/dev/null'));
$tls = null;
if (!$curl) {
    missing('a extensão curl do PHP');
} elseif ($node === '' || $openssl === '') {
    missing('o node e o openssl (o servidor https local)');
} else {
    $dir = temp_dir('tls');
    $cmd = sprintf('%s req -x509 -newkey rsa:2048 -nodes -days 1 -keyout %s -out %s -subj %s -addext %s 2>&1', escapeshellarg($openssl), escapeshellarg("{$dir}/key.pem"), escapeshellarg("{$dir}/cert.pem"), escapeshellarg('/CN=imagens.aurora.example.org'), escapeshellarg('subjectAltName=DNS:imagens.aurora.example.org,DNS:intranet.aurora.example.org'));
    exec($cmd, $o, $rc);
    file_put_contents("{$dir}/logo.png", $logo);
    $proc = proc_open([$node, "{$root}/scripts/tls-fixture.mjs", $dir], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    $port = 0;
    if ($rc === 0 && is_resource($proc)) {
        stream_set_blocking($pipes[1], true);
        $line = (string) fgets($pipes[1]);
        if (preg_match('/^PRONTO (\d+)/', $line, $m) === 1) {
            $port = (int) $m[1];
        }
        stream_set_blocking($pipes[1], false);
    }
    check($port > 0, 'o servidor https local (certificado próprio para imagens.aurora.example.org) está no ar');
    if ($port > 0) {
        $tls = ['dir' => $dir, 'port' => $port, 'proc' => $proc, 'pipes' => $pipes];
        register_shutdown_function(static function () use ($proc, $pipes): void {
            foreach ($pipes as $p) {
                fclose($p);
            }
            proc_terminate($proc);
        });
        $requests = static function () use ($pipes): array {
            $lines = [];
            while (($l = fgets($pipes[1])) !== false) {
                if (str_starts_with($l, 'PEDIDO ')) {
                    $lines[] = trim(substr($l, 7));
                }
            }
            return $lines;
        };
        $realDns = new FakeResolver(['imagens.aurora.example.org' => ['127.0.0.1'], 'intranet.aurora.example.org' => ['10.0.0.5']]);
        // SÓ no teste: o 127.0.0.1 do servidor local é liberado, e a conexão vai para a porta alta, com o certificado próprio.
        $testPolicy = new IpPolicy(['127.0.0.1']);
        $real = new CountingTransport(new CurlTransport("{$dir}/cert.pem", $port));
        $fetcher = new LinkFetcher($guard, $testPolicy, $realDns, $real);
        $base = 'https://imagens.aurora.example.org';

        $got = attempt(static function () use ($fetcher, $base, $logo): void {
            if ($fetcher->fetch("{$base}/logo.png")['bytes'] !== $logo) {
                throw new SignRejected('BYTES_DIFERENTES', 500);
            }
        });
        usleep(100_000);
        check($got === 'OK' && $requests() === ['/logo.png'], 'o PNG é baixado de verdade, em https com o certificado conferido, pelo IP fixado');

        $real->calls = 0;
        $got = attempt(static fn () => $fetcher->fetch("{$base}/redireciona-interno"));
        usleep(100_000);
        check($got === 'LINK_BLOCKED' && $real->calls === 1 && $requests() === ['/redireciona-interno'], 'o redirecionamento de verdade para a intranet é recusado: o 2º pedido nunca sai');

        $got = attempt(static fn () => $fetcher->fetch("{$base}/redireciona-http"));
        check($got === 'LINK_NOT_HTTPS', 'o redirecionamento de verdade para http é recusado');

        $got = attempt(static fn () => $fetcher->fetch("{$base}/redireciona-relativo"));
        check($got === 'OK', 'o redirecionamento relativo no mesmo domínio é seguido (e conferido de novo)');

        $got = attempt(static fn () => $fetcher->fetch("{$base}/grande"));
        check($got === 'LINK_TOO_LARGE', 'o corpo de 8 MB sem Content-Length é cortado no limite de 5 MB, durante o download');

        $requests();
        $strict = new LinkFetcher($guard, new IpPolicy(), $realDns, new CountingTransport(new CurlTransport("{$dir}/cert.pem", $port)));
        $got = attempt(static fn () => $strict->fetch("{$base}/logo.png"));
        usleep(100_000);
        check($got === 'LINK_BLOCKED' && $requests() === [], 'com a regra de produção, o mesmo servidor (no 127.0.0.1) é recusado sem nenhum pedido');

        $noCa = new LinkFetcher($guard, $testPolicy, $realDns, new CurlTransport(null, $port));
        check(attempt(static fn () => $noCa->fetch("{$base}/logo.png")) === 'LINK_FAILED', 'sem confiar no certificado próprio, a conexão é recusada (o certificado é conferido)');
    }
}

// ------------------------------------------------------------------ 4. a importação com o banco
echo "\n== 4. A importação inteira, com a cota no banco (MySQL)\n";
$host = getenv('SPIKE_MYSQL_HOST');
if ($host === false || $host === '') {
    missing('o banco de teste (SPIKE_MYSQL_HOST e os outros SPIKE_MYSQL_*)');
} elseif (!$gd) {
    missing('a extensão gd do PHP (a importação regrava a imagem)');
} else {
    $pdo = new PDO(
        sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $host, (int) (getenv('SPIKE_MYSQL_PORT') ?: 3306), (string) getenv('SPIKE_MYSQL_DB')),
        (string) getenv('SPIKE_MYSQL_USER'),
        (string) getenv('SPIKE_MYSQL_PASS'),
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false],
    );
    echo '   (MySQL ' . $pdo->query('SELECT VERSION()')->fetchColumn() . ")\n";
    $pdo->exec('DROP TABLE IF EXISTS poc_is_images');
    $pdo->exec('DROP TABLE IF EXISTS poc_is_quota');
    foreach (preg_split('/;\s*$/m', (string) file_get_contents("{$root}/migrations/mysql/001_create_poc_is.sql")) ?: [] as $sql) {
        $sql = trim(implode("\n", array_filter(explode("\n", $sql), static fn (string $l): bool => !str_starts_with(ltrim($l), '--'))));
        if ($sql !== '') {
            $pdo->exec($sql);
        }
    }
    $quota = new PdoQuotaStore($pdo);
    $records = new PdoImageRecords($pdo);
    $quota->setQuota(1, 1024 * 1024);
    $quota->setQuota(2, 1024 * 1024);
    $disk = new DiskStore(temp_dir('disco'), "{$root}/public");
    $linkDns = new FakeResolver(['cdn.aurora.example.org' => ['93.184.215.14']]);
    $fake = new FakeTransport([
        'https://cdn.aurora.example.org/marca.png' => new HttpResponse(200, null, $logo),
        'https://cdn.aurora.example.org/falso.jpg' => new HttpResponse(200, null, '<?php system($_GET["c"]); ?>'),
    ]);
    $importer = new ImageImporter($sniffer, new ImageReencoder(), $quota, $disk, $records, new LinkFetcher($guard, $policy, $linkDns, $fake));

    $img = $importer->fromLink(1, 'https://cdn.aurora.example.org/marca.png');
    $row = $records->find(1, $img['id']);
    $onDisk = $disk->keys(1);
    $size = $onDisk ? filesize((string) $disk->path(1, $onDisk[0])) : -1;
    check($quota->usage(1)['used'] === $img['size'] && $size === $img['size'] && $row !== null && $row['origin'] === 'link' && (int) $row['width'] === 1024, "Gherkin \"Imagem por link\": a imagem baixada vai para a pasta da instituição, e a cota usada cresce com o tamanho dela ({$img['size']} bytes, regravada)");
    check($quota->usage(2)['used'] === 0 && $disk->keys(2) === [], 'a cota e a pasta da outra instituição não mudam');

    $before = $quota->usage(1)['used'];
    $code = attempt(static fn () => $importer->fromUpload(1, '<?php system($_GET["c"]); ?>', 'foto.jpg'));
    $svg = attempt(static fn () => $importer->fromUpload(1, '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', 'logo.png'));
    $link = attempt(static fn () => $importer->fromLink(1, 'https://cdn.aurora.example.org/falso.jpg'));
    check($code === 'TYPE_NOT_ALLOWED' && $svg === 'TYPE_NOT_ALLOWED' && $link === 'TYPE_NOT_ALLOWED' && $quota->usage(1)['used'] === $before && count($disk->keys(1)) === 1, 'Gherkin "Arquivo de tipo falso": o script com nome de .jpg e o SVG (enviados ou pelo link) são recusados pelo conteúdo, sem gastar cota nem gravar nada');

    $quota->setQuota(1, $before + 100);
    $full = attempt(static fn () => $importer->fromUpload(1, $logo, 'outra.png'));
    check($full === 'QUOTA_EXCEEDED' && $quota->usage(1)['used'] === $before && count($disk->keys(1)) === 1, 'a cota cheia recusa a imagem, sem gravar nada');

    $inside = attempt(static function () use ($root): void {
        try {
            new DiskStore("{$root}/public/imagens", "{$root}/public");
        } catch (RuntimeException $e) {
            throw new SignRejected($e->getMessage(), 500);
        }
    });
    @rmdir("{$root}/public/imagens");
    check($inside === 'STORAGE_ROOT_INSIDE_WEBROOT', 'a pasta das imagens dentro do webroot é recusada');
}

echo "\n" . ($failed ? '❌ verify.php: há falhas' : '✅ verify.php: tudo certo') . "\n";
exit($failed ? 1 : 0);
