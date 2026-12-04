<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/**
 * O download da imagem pelo link, contra SSRF. A cada passo (o link e cada redirecionamento):
 * 1. o UrlGuard confere o endereço (https, 443, sem IP escrito, sem usuário e senha);
 * 2. o nome é resolvido, e TODOS os IPs passam pelo IpPolicy: um só interno recusa, ANTES de qualquer pedido;
 * 3. o pedido vai ao IP conferido (fixado no transporte), sem seguir redirecionamento sozinho;
 * 4. um redirecionamento volta ao passo 1 (no máximo 3), e qualquer status que não seja 200 recusa.
 */
final class LinkFetcher
{
    public const MAX_BYTES = 5 * 1024 * 1024;
    public const MAX_REDIRECTS = 3;

    public function __construct(
        private readonly UrlGuard $guard,
        private readonly IpPolicy $policy,
        private readonly Resolver $resolver,
        private readonly HttpTransport $transport,
        private readonly int $maxBytes = self::MAX_BYTES,
    ) {
    }

    /**
     * @return array{bytes: string, url: string} o corpo e o endereço final
     * @throws SignRejected
     */
    public function fetch(string $url): array
    {
        for ($hop = 0; ; $hop++) {
            $checked = $this->guard->check($url);
            $ips = $this->resolver->resolve($checked['host']);
            if ($ips === []) {
                throw new SignRejected('LINK_UNRESOLVED', 422);
            }
            foreach ($ips as $ip) {
                if ($this->policy->isBlocked($ip)) {
                    throw new SignRejected('LINK_BLOCKED', 422);
                }
            }
            $response = $this->transport->get($checked['url'], $checked['host'], $ips[0], $this->maxBytes);
            if ($response->status >= 300 && $response->status < 400 && $response->location !== null) {
                if ($hop >= self::MAX_REDIRECTS) {
                    throw new SignRejected('LINK_TOO_MANY_REDIRECTS', 422);
                }
                $url = self::absolute($response->location, $checked['host']);
                continue;
            }
            if ($response->status !== 200) {
                throw new SignRejected('LINK_HTTP_ERROR', 422, ['status' => $response->status]);
            }
            return ['bytes' => $response->body, 'url' => $checked['url']];
        }
    }

    /** O destino do redirecionamento como endereço completo (o caminho relativo fica no mesmo domínio, em https). */
    private static function absolute(string $location, string $host): string
    {
        if (preg_match('#^[a-z][a-z0-9+.-]*:#i', $location) === 1) {
            return $location;
        }
        if (str_starts_with($location, '//')) {
            return 'https:' . $location;
        }
        return 'https://' . $host . (str_starts_with($location, '/') ? '' : '/') . $location;
    }
}
