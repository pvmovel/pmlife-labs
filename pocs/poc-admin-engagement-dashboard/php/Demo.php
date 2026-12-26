<?php
declare(strict_types=1);

// A demo do painel: o banco do labs (o arquivo de ambiente fora do webroot, a técnica de
// spikes/spike-php-env-security-hostgator) ou, sem ele, os mesmos dados sintéticos na memória. O papel vem da escolha
// na demo (no produto, da sessão do admin), e o servidor filtra a resposta: o autor nunca recebe a lista por aluno.

require_once __DIR__ . '/Engagement.php';
require_once __DIR__ . '/Synthetic.php';
require_once __DIR__ . '/Sources.php';

final class Demo
{
    /** Os papéis da demo, como a sessão do admin os daria. */
    public const VIEWERS = [
        'master' => ['tenantRole' => 'tenant_admin', 'courseRoles' => []],
        'author' => ['tenantRole' => 'student', 'courseRoles' => ['idiomas' => 'author']],
        'tutor' => ['tenantRole' => 'student', 'courseRoles' => ['dados' => 'tutor']],
        'student' => ['tenantRole' => 'student', 'courseRoles' => []],
    ];

    /** @return array<string, mixed> */
    public static function content(): array
    {
        return json_decode((string) file_get_contents(dirname(__DIR__) . '/src/Content/courses.json'), true, 32, JSON_THROW_ON_ERROR);
    }

    public static function now(): string
    {
        return gmdate('Y-m-d H:i:s');
    }

    /** As credenciais do MySQL: das variáveis ENGAGE_MYSQL_* (o verify e o CI) ou do arquivo de ambiente do labs; senão, null. */
    public static function env(): ?array
    {
        if (getenv('ENGAGE_MYSQL_HOST')) {
            return [
                'DB_HOST' => (string) getenv('ENGAGE_MYSQL_HOST'),
                'DB_PORT' => (int) (getenv('ENGAGE_MYSQL_PORT') ?: 3306),
                'DB_NAME' => (string) (getenv('ENGAGE_MYSQL_DB') ?: 'engage'),
                'DB_USER' => (string) (getenv('ENGAGE_MYSQL_USER') ?: 'engage'),
                'DB_PASS' => (string) (getenv('ENGAGE_MYSQL_PASS') ?: ''),
            ];
        }
        $dirs = [];
        $home = getenv('HOME');
        if (is_string($home) && $home !== '') {
            $dirs[] = rtrim($home, '/');
        }
        $dir = dirname((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
        for ($i = 0; $i < 4 && $dir !== '' && $dir !== '/' && $dir !== '.'; $i++) {
            $dirs[] = $dir;
            $dir = dirname($dir);
        }
        foreach (array_unique($dirs) as $d) {
            if (is_file("{$d}/labs.production.env.php")) {
                $env = require "{$d}/labs.production.env.php";
                return is_array($env) ? $env : null;
            }
        }
        return null;
    }

    public static function pdo(array $e): PDO
    {
        $pdo = new PDO(
            sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $e['DB_HOST'], (int) ($e['DB_PORT'] ?? 3306), $e['DB_NAME']),
            (string) $e['DB_USER'],
            (string) $e['DB_PASS'],
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false],
        );
        $pdo->exec("SET time_zone = '+00:00'");
        return $pdo;
    }

    /** A migration da demo (idempotente), só pelo verify e pelo CI: no labs, quem aplica é o admin do banco. */
    public static function migrate(PDO $pdo): void
    {
        $sql = (string) preg_replace('/^--.*$/m', '', (string) file_get_contents(dirname(__DIR__) . '/migrations/mysql/001_create_poc_engagement.sql'));
        foreach (array_filter(array_map('trim', explode(';', $sql))) as $statement) {
            $pdo->exec($statement);
        }
    }

    /** Apaga os dados da demo e grava os do `dataset`, numa transação, em lotes de 500 linhas. */
    public static function seed(PDO $pdo, array $data, string $now): void
    {
        $tables = [
            'people' => ['poc_engagement_people', ['id', 'display_name', 'role', 'staff', 'active'], ['updated_at' => $now]],
            'cohorts' => ['poc_engagement_cohorts', ['id', 'course_id', 'slug', 'starts_at'], ['tenant_id' => Synthetic::TENANT]],
            'enrollments' => ['poc_engagement_enrollments', ['user_id', 'course_id', 'status', 'cohort_id', 'staff', 'requested_at'], ['tenant_id' => Synthetic::TENANT]],
            'completions' => ['poc_engagement_quest_completions', ['user_id', 'track_id', 'quest_id', 'completed_at'], []],
            'quiz' => ['poc_engagement_quiz_attempts', ['user_id', 'course_id', 'quiz_id', 'quest_id', 'started_at'], []],
            'flashcards' => ['poc_engagement_flashcard_states', ['user_id', 'course_id', 'card_id', 'box', 'reviewed_at'], []],
            'chat' => ['poc_engagement_chat_messages', ['course_id', 'cohort_id', 'sender_id', 'created_at'], ['channel' => 'cohort', 'body' => 'Mensagem fictícia da demo.']],
        ];
        $pdo->beginTransaction();
        try {
            foreach ([...array_column($tables, 0), 'poc_engagement_meta'] as $t) {
                $pdo->exec("DELETE FROM {$t}");
            }
            foreach ($tables as $key => [$table, $columns, $fixed]) {
                $cols = [...$columns, ...array_keys($fixed)];
                if ($table === 'poc_engagement_quest_completions') {
                    $cols[] = 'created_at';
                }
                foreach (array_chunk($data[$key], 500) as $chunk) {
                    $values = [];
                    foreach ($chunk as $row) {
                        foreach ($columns as $c) {
                            $values[] = $row[$c];
                        }
                        foreach ($fixed as $v) {
                            $values[] = $v;
                        }
                        if ($table === 'poc_engagement_quest_completions') {
                            $values[] = $row['completed_at'];
                        }
                    }
                    $one = '(' . implode(', ', array_fill(0, count($cols), '?')) . ')';
                    $pdo->prepare("INSERT INTO {$table} (" . implode(', ', $cols) . ') VALUES ' . implode(', ', array_fill(0, count($chunk), $one)))->execute($values);
                }
            }
            $pdo->prepare('INSERT INTO poc_engagement_meta (id, seeded_at, learners) VALUES (1, ?, ?)')->execute([$now, count($data['people'])]);
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
    }

    /**
     * A fonte da demo: o MySQL (com os dados de hoje, gerados de novo a cada dia) ou a memória. No ar, a página nunca
     * roda DDL (o usuário do labs só lê e grava linhas): as tabelas vêm da migration, aplicada antes do deploy; sem elas,
     * a consulta falha e a API responde 503.
     */
    public static function source(string $now): EngagementSource
    {
        $env = self::env();
        if ($env === null) {
            return new MemorySource(Synthetic::dataset(self::content(), $now));
        }
        $pdo = self::pdo($env);
        $seeded = $pdo->query('SELECT seeded_at FROM poc_engagement_meta WHERE id = 1')->fetchColumn();
        if ($seeded === false || (Engagement::momentSeconds((string) $seeded) ?? 0) < (Engagement::momentSeconds($now) ?? 0) - 86400) {
            // Uma geração por vez: quem chega junto espera a outra terminar e lê os dados novos.
            if ((int) $pdo->query("SELECT GET_LOCK('poc_engagement_seed', 10)")->fetchColumn() === 1) {
                try {
                    $again = $pdo->query('SELECT seeded_at FROM poc_engagement_meta WHERE id = 1')->fetchColumn();
                    if ($again === $seeded) {
                        self::seed($pdo, Synthetic::dataset(self::content(), $now), $now);
                    }
                } finally {
                    $pdo->query("SELECT RELEASE_LOCK('poc_engagement_seed')");
                }
            }
        }
        return new MysqlSource($pdo);
    }

    /**
     * A resposta do painel para o papel: [status HTTP, corpo]. O curso que o papel não vê dá 403, o que não existe dá
     * 404, e a turma que não é do curso dá 400. Sem `course`, o primeiro curso que o papel vê.
     */
    public static function panel(EngagementSource $source, array $content, mixed $role, mixed $course, mixed $cohort, string $now): array
    {
        $viewer = is_string($role) ? (self::VIEWERS[$role] ?? null) : null;
        if ($viewer === null || !(is_string($course) || $course === null) || !(is_string($cohort) || $cohort === null)) {
            return [400, ['error' => ['code' => 'INVALID_REQUEST']]];
        }
        $visible = array_values(array_filter($content['courses'], static fn (array $c): bool => Engagement::visibility($viewer, $c['id']) !== 'none'));
        if ($visible === []) {
            return [403, ['error' => ['code' => 'FORBIDDEN']]];
        }
        $courseId = $course === null || $course === '' ? $visible[0]['id'] : $course;
        $found = array_values(array_filter($content['courses'], static fn (array $c): bool => $c['id'] === $courseId))[0] ?? null;
        if ($found === null) {
            return [404, ['error' => ['code' => 'COURSE_NOT_FOUND']]];
        }
        $visibility = Engagement::visibility($viewer, $courseId);
        if ($visibility === 'none') {
            return [403, ['error' => ['code' => 'FORBIDDEN']]];
        }
        $cohorts = $source->cohorts($courseId);
        $cohortId = null;
        if ($cohort !== null && $cohort !== '') {
            $cohortId = preg_match('/^[1-9]\d{0,8}$/', $cohort) === 1 ? (int) $cohort : -1;
            if (!in_array($cohortId, array_column($cohorts, 'id'), true)) {
                return [400, ['error' => ['code' => 'COHORT_NOT_IN_COURSE']]];
            }
        }
        $report = Engagement::forViewer(Engagement::report($found, $cohorts, $source->learners($courseId), $now, $cohortId), $visibility);
        return [200, ['data' => [
            'institution' => $content['institution'],
            'role' => $role,
            'visibility' => $visibility,
            'courses' => array_map(static fn (array $c): array => ['id' => $c['id'], 'title' => $c['title']], $visible),
            'course' => $found,
            'cohorts' => $cohorts,
            'cohortId' => $cohortId,
            'now' => $now,
            'report' => $report,
        ]]];
    }
}
