<?php
declare(strict_types=1);

namespace Spike\PublicVisit\Db;

use PDO;

/** Aplica um arquivo .sql num banco (os comandos separados por ";" no fim da linha; os comentários "--" saem). */
final class SqlFile
{
    public static function apply(PDO $pdo, string $database, string $file): void
    {
        $sql = preg_replace('/^\s*--.*$/m', '', (string) file_get_contents($file));
        $pdo->exec("USE `{$database}`");
        foreach (preg_split('/;\s*$/m', (string) $sql) ?: [] as $statement) {
            if (trim($statement) !== '') {
                $pdo->exec($statement);
            }
        }
    }
}
