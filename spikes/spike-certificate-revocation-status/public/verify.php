<?php
declare(strict_types=1);

// GET ?code=… ➔ a página pública de verificação, com a situação (US98): "✓ Certificado verificado" ou "✗ Certificado
// revogado em dd/mm/aaaa", nunca o motivo. O certificado revogado continua respondendo 200 (ele existe; o 410 confundiria
// os leitores de badges); o código que não existe dá 404. Fora dos buscadores (noindex) e sem cache: a revogação aparece
// na hora.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Revocation\CertificateCode;
use Spike\Revocation\CertificateStore;
use Spike\Revocation\RevocationRules;

$e = static fn (string $v): string => htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$br = static fn (string $ymd): string => (DateTimeImmutable::createFromFormat('Y-m-d', $ymd) ?: new DateTimeImmutable())->format('d/m/Y');
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');
header('X-Robots-Tag: noindex');
header('X-Content-Type-Options: nosniff');
try {
    $code = CertificateCode::normalize($_GET['code'] ?? null);
    $cert = $code === null ? null : (new CertificateStore(revocation_pdo()))->byCode($code);
} catch (Throwable $ex) {
    error_log('[spike-revocation] ' . get_class($ex) . ': ' . $ex->getMessage());
    http_response_code(500);
    $cert = null;
}
if ($cert === null && http_response_code() !== 500) {
    http_response_code(404);
}
$status = $cert === null ? null : RevocationRules::publicView(RevocationRules::fromRow($cert));
$revoked = ($status['status'] ?? '') === 'revoked';
$title = $cert === null ? 'Certificado não encontrado' : ($revoked ? 'Certificado revogado' : 'Certificado verificado');
?><!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title><?= $e($title) ?> · PMLife Labs</title>
  <style>
    body { margin: 0; font: 16px/1.5 Georgia, 'Times New Roman', serif; background: #f4f1ea; color: #1b1c1f; }
    main { max-width: 720px; margin: 32px auto; padding: 40px 32px; background: #fff; border: 6px double #b08d57; text-align: center; }
    main.revoked { border-color: #a61e4d; }
    h1 { font-size: 1.1rem; letter-spacing: .12em; text-transform: uppercase; color: #6b5532; margin: 0 0 24px; }
    .name { font-size: 2rem; margin: 8px 0; } .course { font-size: 1.3rem; margin: 8px 0 24px; }
    .meta { color: #5d6068; font: .9rem/1.6 system-ui, sans-serif; }
    .ok { color: #2b8a3e; font: 600 .95rem system-ui, sans-serif; } .no { color: #a61e4d; font: 600 1.05rem system-ui, sans-serif; }
    .revoked .name, .revoked .course { text-decoration: line-through; color: #5d6068; }
    .code { font-family: ui-monospace, monospace; letter-spacing: .08em; }
    @media print { body { background: #fff; } main { margin: 0 auto; } .noprint { display: none; } }
  </style>
</head>
<body>
<main<?= $revoked ? ' class="revoked"' : '' ?>>
<?php if ($cert === null): ?>
  <h1>Certificado não encontrado</h1>
  <p class="meta">Confira o código. Ele tem 20 letras e números, em grupos de 5.</p>
<?php else: ?>
  <h1>Certificado de conclusão</h1>
<?php if ($revoked): ?>
  <p class="no" role="status">✗ Certificado revogado em <?= $e($br((string) $status['revokedOn'])) ?></p>
  <p class="meta">A instituição que emitiu este certificado o revogou. Ele não vale como comprovante de conclusão.</p>
<?php else: ?>
  <p class="ok" role="status">✓ Certificado verificado</p>
<?php endif; ?>
  <p class="meta">Emitido para</p>
  <p class="name"><?= $e((string) $cert['student_name']) ?></p>
  <p class="meta">pela conclusão do curso</p>
  <p class="course"><?= $e((string) $cert['course_title']) ?></p>
  <p class="meta">oferecido por <strong><?= $e((string) $cert['institution_name']) ?></strong>, em <?= $e($br((string) $cert['completed_on'])) ?>.</p>
  <p class="meta">Código de verificação: <span class="code"><?= $e(CertificateCode::pretty((string) $cert['code'])) ?></span></p>
  <p class="meta noprint"><a href="ob.php?type=assertion&amp;code=<?= $e((string) $cert['code']) ?>">Este certificado no padrão Open Badges 2.0 (JSON)</a><?php if (!$revoked): ?> · <a href="#" onclick="window.print();return false;">Imprimir ou salvar em PDF</a><?php endif; ?></p>
<?php endif; ?>
</main>
</body>
</html>
