<?php
declare(strict_types=1);

namespace Poc\ImageSign;

/** O registro de cada imagem da biblioteca (o id público, a chave no disco, o tipo, o tamanho e de onde veio). */
interface ImageRecords
{
    /** @param array{id: string, key: string, mime: string, size: int, width: int, height: int, sha256: string, name: string, origin: string} $row */
    public function add(int $tenantId, array $row): void;
}
