<?php
declare(strict_types=1);

// A regra do acervo público (US86) no PHP, com os mesmos casos do TypeScript (cases/documents.json), e o manifesto:
// cada arquivo existe, o nome é seguro e o tipo bate com a extensão e com o conteúdo (a assinatura do PNG e do PDF).

require_once dirname(__DIR__) . '/php/PublicAssets.php';

use Spike\PublicAssets\PublicAssets;

$root = dirname(__DIR__);
$failed = false;

function check(bool $ok, string $label): void
{
    global $failed;
    echo ($ok ? '✅ ' : '❌ ') . $label . "\n";
    if (!$ok) {
        $failed = true;
    }
}

$manifest = json_decode((string) file_get_contents("{$root}/src/Content/showcase-assets.json"), true, 32, JSON_THROW_ON_ERROR);
$assets = $manifest['assets'];
$cases = json_decode((string) file_get_contents("{$root}/cases/documents.json"), true, 64, JSON_THROW_ON_ERROR)['cases'];

echo "--- os casos (os mesmos do TypeScript)\n";
foreach ($cases as $case) {
    $context = ['kind' => $case['context']] + (array_key_exists('base', $case) ? ['base' => $case['base']] : []);
    $got = PublicAssets::problems($case['doc'], $assets, $context);
    $ok = $got === $case['expected'];
    check($ok, $case['name'] . ($ok ? '' : ': veio ' . json_encode($got)));
}

echo "--- o manifesto\n";
$magic = ['image' => "\x89PNG\r\n\x1a\n", 'pdf' => '%PDF-'];
$ext = ['image' => 'png', 'pdf' => 'pdf'];
foreach ($assets as $a) {
    $path = "{$root}/src/Content/showcase-assets/{$a['file']}";
    $head = is_file($path) ? (string) file_get_contents($path, false, null, 0, 8) : '';
    check(preg_match('/^[a-z0-9][a-z0-9-]{0,39}$/', $a['name']) === 1 && $a['file'] === "{$a['name']}.{$ext[$a['kind']]}" && str_starts_with($head, $magic[$a['kind']]), "{$a['name']}: o arquivo existe, com o nome e o conteúdo do tipo {$a['kind']}");
}
$files = array_values(array_diff(scandir("{$root}/src/Content/showcase-assets"), ['.', '..']));
sort($files);
$listed = array_column($assets, 'file');
sort($listed);
check($files === $listed, 'nenhum arquivo fora do manifesto na pasta do acervo (o que está lá, a tela publica)');

exit($failed ? 1 : 0);
