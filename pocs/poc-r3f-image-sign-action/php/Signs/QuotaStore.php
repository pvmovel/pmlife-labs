<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/** A cota da instituição. A reserva é atômica: dois envios ao mesmo tempo nunca passam do teto. */
interface QuotaStore
{
    public function reserve(int $tenantId, int $bytes): bool;

    public function release(int $tenantId, int $bytes): void;

    /** @return array{used: int, quota: int} */
    public function usage(int $tenantId): array;
}
