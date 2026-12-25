<?php
declare(strict_types=1);

// GET ?type=assertion&code=… · ?type=badge&tenant=&course= · ?type=issuer&tenant=
// O certificado no Open Badges 2.0 (verificação "hosted"): público, sem sessão. A Assertion revogada leva
// "revoked": true e um texto fixo em "revocationReason", nunca o motivo interno.

require_once dirname(__DIR__) . '/php/bootstrap.php';

use Spike\Revocation\CertificateCode;
use Spike\Revocation\CertificateStore;
use Spike\Revocation\Demo;
use Spike\Revocation\OpenBadges;

header('X-Robots-Tag: noindex');
try {
    $base = revocation_base();
    $type = $_GET['type'] ?? '';
    $tenant = filter_var($_GET['tenant'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1000, 'max_range' => 65000]]);
    if ($type === 'assertion') {
        $code = CertificateCode::normalize($_GET['code'] ?? null);
        $cert = $code === null ? null : (new CertificateStore(revocation_pdo()))->byCode($code);
        $cert === null ? revocation_json(404, ['status' => 'error', 'error' => ['code' => 'CERTIFICATE_NOT_FOUND']]) : revocation_json(200, OpenBadges::assertion($cert, $base), 'application/ld+json');
    } elseif ($type === 'badge' && $tenant !== false && isset(Demo::COURSES[$_GET['course'] ?? ''])) {
        revocation_json(200, OpenBadges::badgeClass($tenant, (string) $_GET['course'], Demo::COURSES[$_GET['course']], $base), 'application/ld+json');
    } elseif ($type === 'issuer' && $tenant !== false) {
        revocation_json(200, OpenBadges::issuer($tenant, Demo::INSTITUTION, $base), 'application/ld+json');
    } else {
        revocation_json(404, ['status' => 'error', 'error' => ['code' => 'NOT_FOUND']]);
    }
} catch (Throwable $e) {
    error_log('[spike-revocation] ' . get_class($e) . ': ' . $e->getMessage());
    revocation_json(500, ['status' => 'error', 'error' => ['code' => 'SERVER_ERROR']]);
}
