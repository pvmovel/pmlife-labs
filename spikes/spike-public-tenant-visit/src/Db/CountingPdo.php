<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Db;

use PDO;
use PDOStatement;

/**
 * A conexão única do pedido, que anota cada SQL enviado. O spike usa a anotação para provar que o pedido de uma
 * instituição não pública nunca chega ao banco dela (nenhum SQL cita o nome do banco).
 */
final class CountingPdo extends PDO
{
    /** @var list<string> */
    public array $log = [];

    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        $this->log[] = $query;
        return parent::prepare($query, $options);
    }

    public function query(string $query, ?int $fetchMode = null, mixed ...$fetchModeArgs): PDOStatement|false
    {
        $this->log[] = $query;
        return $fetchMode === null ? parent::query($query) : parent::query($query, $fetchMode, ...$fetchModeArgs);
    }

    public function exec(string $statement): int|false
    {
        $this->log[] = $statement;
        return parent::exec($statement);
    }
}
