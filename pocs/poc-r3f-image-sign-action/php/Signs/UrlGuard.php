<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/**
 * A primeira trava do download pelo link (e a regra do link da ação "site"): só https e a porta 443, sem usuário e
 * senha, sem IP escrito no endereço (nem as formas numéricas, como 2130706433) e com um nome de domínio de verdade. A
 * mesma regra do navegador (src/Domain/SiteLink.ts), provada pelos mesmos casos (cases/site-links.json).
 *
 * Ela não basta contra SSRF: um nome público pode apontar para a rede interna. Quem fecha isso é o IpPolicy, sobre os
 * IPs que o nome resolve, e o IP fixado na conexão (LinkFetcher e CurlTransport).
 */
final class UrlGuard
{
    /**
     * @return array{url: string, host: string} o endereço e o domínio (minúsculo, sem o ponto final)
     * @throws SignRejected LINK_INVALID, LINK_NOT_HTTPS, LINK_CREDENTIALS, LINK_PORT, LINK_IP_LITERAL ou LINK_HOST_INVALID
     */
    public function check(string $url): array
    {
        // Barra invertida, espaço e caractere de controle: o navegador e o PHP leem esses endereços de jeitos diferentes.
        if ($url === '' || preg_match('/[\s\\\\\x00-\x1F\x7F]/', $url) === 1) {
            throw self::reject('INVALID');
        }
        $p = parse_url($url);
        if ($p === false || !isset($p['scheme'])) {
            throw self::reject('INVALID');
        }
        if (strtolower($p['scheme']) !== 'https') {
            throw self::reject('NOT_HTTPS');
        }
        if (!isset($p['host']) || $p['host'] === '') {
            throw self::reject('INVALID');
        }
        if (isset($p['user']) || isset($p['pass'])) {
            throw self::reject('CREDENTIALS');
        }
        if (isset($p['port']) && $p['port'] !== 443) {
            throw self::reject('PORT');
        }
        $host = rtrim(strtolower($p['host']), '.');
        if (str_starts_with($host, '[')) {
            throw self::reject('IP_LITERAL');
        }
        $labels = explode('.', $host);
        if (preg_match('/[a-z]/', (string) end($labels)) !== 1) {
            throw self::reject('IP_LITERAL');
        }
        if (count($labels) < 2 || in_array('', $labels, true)) {
            throw self::reject('HOST_INVALID');
        }
        return ['url' => $url, 'host' => $host];
    }

    private static function reject(string $reason): SignRejected
    {
        return new SignRejected('LINK_' . $reason, 422);
    }
}
