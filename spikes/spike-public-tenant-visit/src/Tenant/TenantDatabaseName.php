<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Tenant;

use InvalidArgumentException;

/** O nome do banco de uma instituição (a regra do ADR-017, com o prefixo do spike): spv_t001, spv_t002... */
final class TenantDatabaseName
{
    private const PATTERN = '/^spv_t[0-9]{3,}$/';

    public static function for(int $tenantId): string
    {
        if ($tenantId < 1) {
            throw new InvalidArgumentException('TENANT_ID_INVALID');
        }
        return sprintf('spv_t%03d', $tenantId);
    }

    public static function isValid(string $name): bool
    {
        return preg_match(self::PATTERN, $name) === 1;
    }
}
