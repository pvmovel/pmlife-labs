<?php
declare(strict_types=1);

namespace Spike\Revocation;

/**
 * A demo, no lugar do login e do admin do produto: cada visitante ganha uma instituição fictícia só dele (o id vem da
 * sessão, nunca do pedido), com três certificados de exemplo, e escolhe o papel (master, autor ou tutor) para ver quem
 * pode revogar. O master da plataforma não entra na demo: os casos de cases/ cobrem a instituição em foco.
 */
final class Demo
{
    public const INSTITUTION = 'Escola Aurora (fictícia)';
    public const COURSES = ['curso-a' => 'Curso de exemplo A', 'curso-b' => 'Curso de exemplo B'];
    public const ROLES = ['tenant_admin', 'author', 'tutor'];
    private const SAMPLE = [['Ana Lima', 'curso-a'], ['Bruno Souza', 'curso-a'], ['Carla Dias', 'curso-b']];

    /** Começa a demo: a instituição nova, o papel de master e os certificados de exemplo. */
    public static function start(CertificateStore $store): array
    {
        $tenant = random_int(1000, 65000);
        $_SESSION['revocation'] = ['tenant' => $tenant, 'role' => 'tenant_admin'];
        foreach (self::SAMPLE as [$name, $course]) {
            self::issue($store, $name, $course);
        }
        return (array) self::actor();
    }

    /** @return array{tenant: int, tenantRole: string, platform: bool}|null quem está na sessão */
    public static function actor(): ?array
    {
        $s = $_SESSION['revocation'] ?? null;
        return is_array($s) ? ['tenant' => (int) $s['tenant'], 'tenantRole' => (string) $s['role'], 'platform' => false] : null;
    }

    public static function setRole(string $role): bool
    {
        if (!isset($_SESSION['revocation']) || !in_array($role, self::ROLES, true)) {
            return false;
        }
        $_SESSION['revocation']['role'] = $role;
        return true;
    }

    /** Um nome fictício válido (até 40 letras, sem HTML nem controle), ou null. */
    public static function name(mixed $raw): ?string
    {
        if (!is_string($raw)) {
            return null;
        }
        $name = trim($raw);
        return $name === '' || mb_strlen($name) > 40 || preg_match('/[\x00-\x1F\x7F<>]/u', $name) === 1 ? null : $name;
    }

    public static function issue(CertificateStore $store, string $name, string $course): array
    {
        $tenant = (int) $_SESSION['revocation']['tenant'];
        $slug = strtolower((string) preg_replace('/[^A-Za-z]+/', '.', $name));
        return $store->issue($tenant, $name, $course, self::COURSES[$course], self::INSTITUTION, "{$slug}@exemplo.test");
    }
}
