<?php
declare(strict_types=1);

// A demo: o conteúdo da escola fictícia (o mesmo arquivo que a tela importa), os dois alunos do "Ver como", o banco do
// verify e do CI e a migration.

require_once __DIR__ . '/ProgramService.php';

final class Demo
{
    /** A Bia começa sem matrícula; o Caio, matriculado no programa e sem nada concluído. */
    public const PERSONAS = ['bia' => 1, 'caio' => 2];

    /** @return array{institution: array, program: array, missions: array<string, list<string>>} */
    public static function content(): array
    {
        return json_decode((string) file_get_contents(dirname(__DIR__) . '/src/Content/school.json'), true, 64, JSON_THROW_ON_ERROR);
    }

    /** O estado inicial da sessão de um visitante. */
    public static function seed(ProgramStore $store, string $programId): void
    {
        $store->enroll(self::PERSONAS['caio'], $programId, 'active');
    }

    /** As credenciais do MySQL do verify e do CI; sem elas, null. */
    public static function env(): ?array
    {
        if (!getenv('PROGRAM_MYSQL_HOST')) {
            return null;
        }
        return [
            'DB_HOST' => (string) getenv('PROGRAM_MYSQL_HOST'), 'DB_PORT' => (int) (getenv('PROGRAM_MYSQL_PORT') ?: 3306),
            'DB_NAME' => (string) (getenv('PROGRAM_MYSQL_DB') ?: 'engage'), 'DB_USER' => (string) (getenv('PROGRAM_MYSQL_USER') ?: 'engage'),
            'DB_PASS' => (string) (getenv('PROGRAM_MYSQL_PASS') ?: ''),
        ];
    }

    public static function pdo(array $e): PDO
    {
        $pdo = new PDO(
            sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $e['DB_HOST'], (int) $e['DB_PORT'], $e['DB_NAME']),
            (string) $e['DB_USER'],
            (string) $e['DB_PASS'],
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false],
        );
        $pdo->exec("SET time_zone = '+00:00'");
        return $pdo;
    }

    /** A migration da PoC (idempotente), só pelo verify e pelo CI. */
    public static function migrate(PDO $pdo): void
    {
        $sql = (string) preg_replace('/^--.*$/m', '', (string) file_get_contents(dirname(__DIR__) . '/migrations/mysql/001_create_poc_program.sql'));
        foreach (array_filter(array_map('trim', explode(';', $sql))) as $statement) {
            $pdo->exec($statement);
        }
    }
}
