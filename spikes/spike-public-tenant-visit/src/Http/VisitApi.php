<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Http;

use PDO;
use Spike\PublicVisit\Platform\Institutions;
use Spike\PublicVisit\Visit\PlatformCatalog;
use Spike\PublicVisit\Visit\PublishedDocuments;
use Spike\PublicVisit\Visit\VisitResolver;

/**
 * A API pública da visita (US119): sem sessão e sem CSRF, só GET, só leitura. É a única exceção à regra "a
 * instituição vem só da sessão", e por isso só chega ao banco de outra instituição pelo {@see VisitResolver}.
 *
 *   ?route=institutions                                   as instituições públicas ({slug, name}, por nome)
 *   ?route=headquarters&tenant=<slug>                     a sede publicada (ou a padrão da plataforma)
 *   ?route=courses&tenant=<slug>                          os cursos publicados e os vinculados
 *   ?route=course&tenant=<slug>&courseId=<id>             um curso, como os alunos da instituição o veem
 *
 * Toda falha de "não pode ver" é o mesmo 404 NOT_FOUND, com o mesmo corpo: a resposta nunca diz se a instituição ou o
 * curso existem. As respostas de sucesso vão com ETag e `Cache-Control: public, max-age=60`.
 */
final class VisitApi
{
    public const NOT_FOUND = '{"status":"error","error":{"code":"NOT_FOUND"}}';
    private const ROUTES = ['institutions', 'headquarters', 'courses', 'course'];
    private const MAX_AGE = 60;

    public function __construct(
        private readonly PDO $pdo,
        private readonly Institutions $institutions,
        private readonly VisitResolver $resolver,
        private readonly PlatformCatalog $platform,
        private readonly RateLimiter $limiter,
    ) {
    }

    /**
     * @param array<string, mixed> $query
     * @param array<string, string> $headers
     * @return array{0: int, 1: string, 2: array<string, string>}
     */
    public function handle(string $method, array $query, array $headers, string $ip, int $now): array
    {
        $headers = array_change_key_case($headers, CASE_LOWER);
        if ($method !== 'GET') {
            return [405, '{"status":"error","error":{"code":"METHOD_NOT_ALLOWED"}}', ['Allow' => 'GET']];
        }
        $retry = $this->limiter->hit($ip, $now);
        if ($retry !== null) {
            return [429, '{"status":"error","error":{"code":"RATE_LIMITED"}}', ['Retry-After' => (string) $retry]];
        }
        $route = is_string($query['route'] ?? null) ? $query['route'] : '';
        if (!in_array($route, self::ROUTES, true)) {
            return self::notFound();
        }
        if ($route === 'institutions') {
            return self::success(['institutions' => $this->institutions->visitable()], $headers);
        }
        $slug = is_string($query['tenant'] ?? null) ? $query['tenant'] : '';
        $visit = $this->resolver->resolve($slug);
        if ($visit === null) {
            return self::notFound();
        }
        $docs = new PublishedDocuments($this->pdo, $visit['institution'], $visit['database'], $this->platform);
        $tenant = ['slug' => $visit['institution']->slug, 'name' => $visit['institution']->name];
        if ($route === 'headquarters') {
            return self::success(['tenant' => $tenant] + $docs->headquarters(), $headers);
        }
        if ($route === 'courses') {
            return self::success(['tenant' => $tenant, 'courses' => $docs->courses()], $headers);
        }
        $course = is_string($query['courseId'] ?? null) ? $docs->course($query['courseId']) : null;
        return $course === null ? self::notFound() : self::success(['tenant' => $tenant] + $course, $headers);
    }

    /** @return array{0: int, 1: string, 2: array<string, string>} */
    private static function notFound(): array
    {
        // O 404 não guarda cache longo: a instituição que vira pública aparece no pedido seguinte.
        return [404, self::NOT_FOUND, ['Cache-Control' => 'no-store']];
    }

    /**
     * @param array<string, mixed> $data
     * @param array<string, string> $headers
     * @return array{0: int, 1: string, 2: array<string, string>}
     */
    private static function success(array $data, array $headers): array
    {
        $body = (string) json_encode(['status' => 'success', 'data' => $data], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $etag = '"' . substr(hash('sha256', $body), 0, 32) . '"';
        $cache = ['ETag' => $etag, 'Cache-Control' => 'public, max-age=' . self::MAX_AGE, 'Vary' => 'Accept-Encoding'];
        if (($headers['if-none-match'] ?? '') === $etag) {
            return [304, '', $cache];
        }
        return [200, $body, $cache];
    }
}
