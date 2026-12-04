<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/** Os IPs de um nome (IPv4 e IPv6). Os testes passam um falso, sem rede. */
interface Resolver
{
    /** @return list<string> */
    public function resolve(string $host): array;
}
