<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/**
 * O pedido com o curl do PHP:
 * - CURLOPT_RESOLVE fixa o nome no IP que o IpPolicy aprovou: o curl não consulta o DNS de novo, então um nome que
 *   troca de IP entre a conferência e a conexão (DNS rebinding) não leva à rede interna;
 * - só o protocolo https, sem seguir redirecionamento, sem proxy do ambiente, sem cookies, com o certificado conferido;
 * - 5 s para conectar, 15 s no total, e o corpo cortado durante o download quando passa do limite (não depois).
 *
 * $caFile e $connectPort existem SÓ para os testes (o servidor https local do verify.php, com certificado próprio,
 * numa porta alta). Em produção, os dois ficam nulos.
 */
final class CurlTransport implements HttpTransport
{
    public const USER_AGENT = 'PMLife-ImageFetcher/1.0';

    public function __construct(private readonly ?string $caFile = null, private readonly ?int $connectPort = null)
    {
    }

    public function get(string $url, string $host, string $ip, int $maxBytes): HttpResponse
    {
        if (!function_exists('curl_init')) {
            throw new SignRejected('LINK_UNAVAILABLE', 503);
        }
        $pinned = str_contains($ip, ':') ? "[{$ip}]" : $ip;
        $body = '';
        $tooLarge = false;
        $location = null;
        $ch = curl_init($url);
        $options = [
            CURLOPT_RESOLVE => ["{$host}:443:{$pinned}"],
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_NOPROXY => '*',
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_USERAGENT => self::USER_AGENT,
            CURLOPT_HTTPHEADER => ['Accept: image/jpeg, image/png, image/webp, image/gif'],
            CURLOPT_HEADERFUNCTION => static function ($ch, string $line) use (&$location): int {
                if (stripos($line, 'location:') === 0) {
                    $location = trim(substr($line, 9));
                }
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => static function ($ch, string $chunk) use (&$body, &$tooLarge, $maxBytes): int {
                if (strlen($body) + strlen($chunk) > $maxBytes) {
                    $tooLarge = true;
                    return -1; // o curl interrompe o download aqui
                }
                $body .= $chunk;
                return strlen($chunk);
            },
        ];
        if ($this->caFile !== null) {
            $options[CURLOPT_CAINFO] = $this->caFile;
        }
        if ($this->connectPort !== null) {
            $options[CURLOPT_CONNECT_TO] = ["{$host}:443:{$pinned}:{$this->connectPort}"];
        }
        curl_setopt_array($ch, $options);
        $ok = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $usedIp = (string) curl_getinfo($ch, CURLINFO_PRIMARY_IP);
        curl_close($ch);
        if ($tooLarge) {
            throw new SignRejected('LINK_TOO_LARGE', 413, ['maxBytes' => $maxBytes]);
        }
        if ($ok === false) {
            throw new SignRejected('LINK_FAILED', 502);
        }
        // Defesa extra: a conexão precisa ter ido ao IP conferido.
        if ($usedIp !== '' && @inet_pton($usedIp) !== @inet_pton($ip)) {
            throw new SignRejected('LINK_BLOCKED', 422);
        }
        return new HttpResponse($status, $location, $body);
    }
}
