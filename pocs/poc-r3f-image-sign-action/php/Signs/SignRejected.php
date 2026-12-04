<?php
declare(strict_types=1);

namespace Poc\ImageSign;

use RuntimeException;

/** Uma recusa com código estável (a tela traduz) e o status HTTP que a API devolveria. */
final class SignRejected extends RuntimeException
{
    /** @param array<string, int|string> $details */
    public function __construct(public readonly string $errorCode, public readonly int $status, public readonly array $details = [])
    {
        parent::__construct($errorCode);
    }
}
