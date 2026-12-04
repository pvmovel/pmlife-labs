<?php
declare(strict_types=1);

// A única coisa da PoC no ar em PHP: o que este servidor tem para regravar e baixar a imagem da placa. É assim que se
// descobre se a hospedagem tem o GD (com WebP) e o curl, antes de levar a placa ao produto. Só leitura: nenhum envio,
// nenhum download e nenhuma versão de software exposta.
require_once dirname(__DIR__) . '/php/bootstrap.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

echo json_encode([
    'status' => 'success',
    'data' => [
        'gd' => \Poc\ImageSign\ImageReencoder::available(),
        'webp' => function_exists('imagewebp'),
        'curl' => function_exists('curl_init'),
    ],
], JSON_UNESCAPED_SLASHES);
