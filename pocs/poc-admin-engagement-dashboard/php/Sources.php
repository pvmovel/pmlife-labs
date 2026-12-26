<?php
declare(strict_types=1);

// De onde o painel lê: as turmas do curso e os alunos matriculados (a equipe e quem saiu da instituição ficam de fora),
// cada um com a última ação em qualquer fonte e as missões concluídas. Duas fontes, o mesmo resultado (o verify
// compara): a do MySQL, com as consultas do produto, e a da memória, sobre as mesmas linhas, para a demo sem banco.

interface EngagementSource
{
    /** @return list<array{id: int, slug: string}> */
    public function cohorts(string $courseId): array;

    /** @return list<array{id: int, name: string, cohortId: ?int, status: string, lastActivity: ?string, completed: list<string>}> */
    public function learners(string $courseId): array;
}

/** A última ação de várias fontes: o maior momento, sem os milissegundos. */
function engagement_latest(array $moments): ?string
{
    $moments = array_values(array_filter($moments, static fn ($m): bool => $m !== null && $m !== ''));
    return $moments === [] ? null : substr((string) max($moments), 0, 19);
}

/** O instante do flashcard (milissegundos desde 1970) como momento do servidor, em UTC. */
function engagement_ms_moment(int|string|null $ms): ?string
{
    return $ms === null ? null : gmdate('Y-m-d H:i:s', intdiv((int) $ms, 1000));
}

final class MemorySource implements EngagementSource
{
    /** @param array<string, list<array<string, mixed>>> $data as linhas de Synthetic::dataset */
    public function __construct(private readonly array $data)
    {
    }

    public function cohorts(string $courseId): array
    {
        $rows = array_values(array_filter($this->data['cohorts'], static fn (array $c): bool => $c['course_id'] === $courseId));
        usort($rows, static fn (array $a, array $b): int => [$a['starts_at'], $a['id']] <=> [$b['starts_at'], $b['id']]);
        return array_map(static fn (array $c): array => ['id' => (int) $c['id'], 'slug' => (string) $c['slug']], $rows);
    }

    public function learners(string $courseId): array
    {
        $people = array_column($this->data['people'], null, 'id');
        $out = [];
        foreach ($this->data['enrollments'] as $e) {
            $p = $people[$e['user_id']] ?? null;
            if ($e['course_id'] !== $courseId || $e['staff'] !== 0 || !in_array($e['status'], ['active', 'pending'], true) || $p === null || $p['active'] !== 1) {
                continue;
            }
            $id = (int) $e['user_id'];
            $of = fn (string $table, string $user, string $course): array => array_values(array_filter($this->data[$table], static fn (array $r): bool => $r[$user] === $id && $r[$course] === $courseId));
            $completions = $of('completions', 'user_id', 'track_id');
            $out[] = [
                'id' => $id,
                'name' => (string) $p['display_name'],
                'cohortId' => $e['cohort_id'] === null ? null : (int) $e['cohort_id'],
                'status' => (string) $e['status'],
                'lastActivity' => engagement_latest([
                    ...array_column($completions, 'completed_at'),
                    ...array_column($of('quiz', 'user_id', 'course_id'), 'started_at'),
                    ...array_map('engagement_ms_moment', array_column($of('flashcards', 'user_id', 'course_id'), 'reviewed_at')),
                    ...array_column($of('chat', 'sender_id', 'course_id'), 'created_at'),
                ]),
                'completed' => $e['status'] === 'active' ? array_column($completions, 'quest_id') : [],
            ];
        }
        usort($out, static fn (array $a, array $b): int => $a['id'] <=> $b['id']);
        return $out;
    }
}

final class MysqlSource implements EngagementSource
{
    /**
     * A última ação de cada matriculado: uma subconsulta por fonte, cada uma pelo índice que começa no aluno
     * (user_id ou sender_id), a partir das matrículas do curso. Sem CTE nem window function (MySQL 5.7).
     */
    public const LEARNERS_SQL = <<<'SQL'
        SELECT e.user_id, p.display_name, e.status, e.cohort_id,
          (SELECT MAX(q.completed_at) FROM poc_engagement_quest_completions q WHERE q.user_id = e.user_id AND q.track_id = e.course_id) AS mission_at,
          (SELECT MAX(a.started_at) FROM poc_engagement_quiz_attempts a WHERE a.user_id = e.user_id AND a.course_id = e.course_id) AS quiz_at,
          (SELECT MAX(f.reviewed_at) FROM poc_engagement_flashcard_states f WHERE f.user_id = e.user_id AND f.course_id = e.course_id) AS flashcard_ms,
          (SELECT MAX(c.created_at) FROM poc_engagement_chat_messages c WHERE c.sender_id = e.user_id AND c.course_id = e.course_id) AS chat_at
        FROM poc_engagement_enrollments e
        JOIN poc_engagement_people p ON p.id = e.user_id AND p.active = 1
        WHERE e.tenant_id = ? AND e.course_id = ? AND e.status IN ('active', 'pending') AND e.staff = 0
        ORDER BY e.user_id
        SQL;

    /** As missões concluídas pelos matriculados ativos do curso, pela chave primária (user_id, track_id). */
    public const COMPLETIONS_SQL = <<<'SQL'
        SELECT q.user_id, q.quest_id
        FROM poc_engagement_enrollments e
        JOIN poc_engagement_quest_completions q ON q.user_id = e.user_id AND q.track_id = e.course_id
        WHERE e.tenant_id = ? AND e.course_id = ? AND e.status = 'active' AND e.staff = 0
        SQL;

    public function __construct(private readonly PDO $pdo, private readonly int $tenantId = Synthetic::TENANT)
    {
    }

    public function cohorts(string $courseId): array
    {
        $stmt = $this->pdo->prepare('SELECT id, slug FROM poc_engagement_cohorts WHERE tenant_id = ? AND course_id = ? ORDER BY starts_at, id');
        $stmt->execute([$this->tenantId, $courseId]);
        return array_map(static fn (array $r): array => ['id' => (int) $r['id'], 'slug' => (string) $r['slug']], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }

    public function learners(string $courseId): array
    {
        $done = [];
        $stmt = $this->pdo->prepare(self::COMPLETIONS_SQL);
        $stmt->execute([$this->tenantId, $courseId]);
        foreach ($stmt->fetchAll(PDO::FETCH_NUM) as [$user, $quest]) {
            $done[(int) $user][] = (string) $quest;
        }
        $stmt = $this->pdo->prepare(self::LEARNERS_SQL);
        $stmt->execute([$this->tenantId, $courseId]);
        return array_map(static fn (array $r): array => [
            'id' => (int) $r['user_id'],
            'name' => (string) $r['display_name'],
            'cohortId' => $r['cohort_id'] === null ? null : (int) $r['cohort_id'],
            'status' => (string) $r['status'],
            'lastActivity' => engagement_latest([$r['mission_at'], $r['quiz_at'], engagement_ms_moment($r['flashcard_ms']), $r['chat_at']]),
            'completed' => $r['status'] === 'active' ? ($done[(int) $r['user_id']] ?? []) : [],
        ], $stmt->fetchAll(PDO::FETCH_ASSOC));
    }
}
