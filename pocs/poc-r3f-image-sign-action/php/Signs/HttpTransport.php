<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/**
 * Um pedido GET https a um IP JÁ CONFERIDO (o nome não é resolvido de novo: sem DNS rebinding), sem seguir
 * redirecionamento (quem segue é o LinkFetcher, conferindo cada destino) e com o corpo cortado em $maxBytes.
 */
interface HttpTransport
{
    /** @throws SignRejected LINK_TOO_LARGE ou LINK_FAILED */
    public function get(string $url, string $host, string $ip, int $maxBytes): HttpResponse;
}
