<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/**
 * Os IPs que o download pelo link nunca alcança: a rede interna, o próprio servidor, o endereço de metadados da nuvem
 * (169.254.169.254) e os blocos reservados, em IPv4 e IPv6, inclusive o IPv4 dentro do IPv6 (::ffff:10.0.0.5,
 * 64:ff9b::/96 e 6to4). Na dúvida, bloqueia: um texto que não é IP também é bloqueado. Casos em cases/ip-ranges.json.
 */
final class IpPolicy
{
    private const BLOCKED = [
        '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24',
        '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24',
        '224.0.0.0/4', '240.0.0.0/4',
        '::/128', '::1/128', '::ffff:0:0/96', '64:ff9b::/96', '100::/64', '2001::/23', '2001:db8::/32', '2002::/16',
        'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8',
    ];

    /** @param list<string> $testAllow IPs liberados SÓ na montagem dos testes (o servidor https local do verify.php). */
    public function __construct(private readonly array $testAllow = [])
    {
    }

    public function isBlocked(string $ip): bool
    {
        $bin = @inet_pton($ip);
        if ($bin === false) {
            return true;
        }
        if (in_array($ip, $this->testAllow, true)) {
            return false;
        }
        foreach (self::BLOCKED as $cidr) {
            [$net, $bits] = explode('/', $cidr);
            $netBin = inet_pton($net);
            if ($netBin !== false && strlen($netBin) === strlen($bin) && self::inRange($bin, $netBin, (int) $bits)) {
                return true;
            }
        }
        return false;
    }

    private static function inRange(string $ip, string $net, int $bits): bool
    {
        $bytes = intdiv($bits, 8);
        if (substr($ip, 0, $bytes) !== substr($net, 0, $bytes)) {
            return false;
        }
        $rest = $bits % 8;
        if ($rest === 0) {
            return true;
        }
        $mask = (0xFF << (8 - $rest)) & 0xFF;
        return (ord($ip[$bytes]) & $mask) === (ord($net[$bytes]) & $mask);
    }
}
