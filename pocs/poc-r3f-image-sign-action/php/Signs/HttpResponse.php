<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/** A resposta de um pedido: o status, o Location (no redirecionamento) e o corpo (já cortado no limite). */
final class HttpResponse
{
    public function __construct(public readonly int $status, public readonly ?string $location, public readonly string $body)
    {
    }
}
