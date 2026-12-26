<?php
declare(strict_types=1);

// Onde a tentativa fica guardada. O MySQL é a técnica do produto (o verify e o CI a provam no 5.7): a gravação é
// condicional pela `version`, então dois pedidos ao mesmo tempo (dois aparelhos, ou dois pedidos depois do prazo) não
// gravam os dois: o segundo relê e refaz a operação. A sessão do PHP é a demo pública do labs: cada visitante tem as
// tentativas dele, e nada fica no banco.

/** Uma tentativa guardada: o id, a versão (a gravação condicional), o quiz, a semente e o estado das regras. */
interface ExamStore
{
    /** @return array{id: int, version: int, examId: string, seed: int, state: array}|null a última tentativa não enviada */
    public function open(int $userId, string $examId): ?array;

    /** @return array{id: int, version: int, examId: string, seed: int, state: array}|null só a do próprio aluno */
    public function find(int $userId, int $attemptId): ?array;

    public function create(int $userId, string $examId, int $seed, array $state): int;

    /** Grava se a versão ainda é a lida; false se outro pedido gravou antes. A nota vai junto quando a prova fecha. */
    public function save(int $attemptId, int $version, array $state, ?array $grade): bool;

    /** @return list<array{student: string, examId: string, state: array, score: int|null, passed: bool|null}> as tentativas de um quiz, para o professor */
    public function attempts(string $examId): array;
}

final class MysqlExamStore implements ExamStore
{
    public function __construct(private readonly PDO $pdo, private readonly int $tenantId)
    {
    }

    private static function at(?int $t): ?string
    {
        return $t === null ? null : gmdate('Y-m-d H:i:s', $t);
    }

    private static function time(?string $t): ?int
    {
        return $t === null ? null : (int) strtotime($t . ' UTC');
    }

    public function open(int $userId, string $examId): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM poc_exam_attempts WHERE tenant_id = ? AND user_id = ? AND quiz_id = ? AND submitted_at IS NULL ORDER BY id DESC LIMIT 1');
        $st->execute([$this->tenantId, $userId, $examId]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $this->hydrate($row);
    }

    public function find(int $userId, int $attemptId): ?array
    {
        $st = $this->pdo->prepare('SELECT * FROM poc_exam_attempts WHERE id = ? AND tenant_id = ? AND user_id = ?');
        $st->execute([$attemptId, $this->tenantId, $userId]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        return $row === false ? null : $this->hydrate($row);
    }

    /** @return array{id: int, version: int, examId: string, seed: int, state: array} */
    private function hydrate(array $r): array
    {
        $st = $this->pdo->prepare('SELECT question_id, spent_seconds, answer, answered_at, flagged, closed_by FROM poc_exam_answers WHERE attempt_id = ? ORDER BY position');
        $st->execute([(int) $r['id']]);
        $slots = array_map(static fn (array $a): array => [
            'id' => $a['question_id'],
            'spent' => (int) $a['spent_seconds'],
            'answer' => $a['answer'] === null ? null : json_decode($a['answer'], true, 4, JSON_THROW_ON_ERROR),
            'answeredAt' => self::time($a['answered_at']),
            'flagged' => (bool) (int) $a['flagged'],
            'closedBy' => $a['closed_by'],
        ], $st->fetchAll(PDO::FETCH_ASSOC));
        return [
            'id' => (int) $r['id'], 'version' => (int) $r['version'], 'examId' => $r['quiz_id'], 'seed' => (int) $r['seed'],
            'state' => [
                'startedAt' => self::time($r['started_at']), 'pausedSeconds' => (int) $r['paused_seconds'], 'pauseStartedAt' => self::time($r['pause_started_at']),
                'pauses' => (int) $r['pauses'], 'current' => (int) $r['current_index'], 'currentSince' => self::time($r['current_since']), 'slots' => $slots,
                'submittedAt' => self::time($r['submitted_at']), 'autoSubmitted' => (bool) (int) $r['auto_submitted'],
                'device' => $r['device_hash'], 'takeovers' => (int) $r['takeovers'], 'tabExits' => (int) $r['tab_exits'], 'lateAnswers' => (int) $r['late_answers'],
                'ips' => $r['ip_hashes'] === '' ? [] : explode(',', $r['ip_hashes']),
            ],
        ];
    }

    /** @return list<mixed> as colunas do estado, na ordem do INSERT e do UPDATE */
    private static function columns(array $s): array
    {
        return [
            self::at($s['startedAt']), $s['pausedSeconds'], self::at($s['pauseStartedAt']), $s['pauses'], $s['current'], self::at($s['currentSince']),
            self::at($s['submittedAt']), $s['autoSubmitted'] ? 1 : 0, $s['device'], $s['takeovers'], $s['tabExits'], $s['lateAnswers'], implode(',', $s['ips']),
        ];
    }

    private const STATE = 'started_at = ?, paused_seconds = ?, pause_started_at = ?, pauses = ?, current_index = ?, current_since = ?, submitted_at = ?, auto_submitted = ?, device_hash = ?, takeovers = ?, tab_exits = ?, late_answers = ?, ip_hashes = ?';

    public function create(int $userId, string $examId, int $seed, array $state): int
    {
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare('INSERT INTO poc_exam_attempts SET tenant_id = ?, user_id = ?, quiz_id = ?, seed = ?, ' . self::STATE)
                ->execute([$this->tenantId, $userId, $examId, $seed, ...self::columns($state)]);
            $id = (int) $this->pdo->lastInsertId();
            $this->writeSlots($id, $state['slots']);
            $this->pdo->commit();
            return $id;
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    public function save(int $attemptId, int $version, array $state, ?array $grade): bool
    {
        $this->pdo->beginTransaction();
        try {
            // A gravação condicional: só a versão lida avança. O segundo pedido ao mesmo tempo não grava nada.
            $st = $this->pdo->prepare('UPDATE poc_exam_attempts SET ' . self::STATE . ', score = ?, passed = ?, version = version + 1 WHERE id = ? AND tenant_id = ? AND version = ?');
            $st->execute([...self::columns($state), $grade['score'] ?? null, $grade === null ? null : ($grade['passed'] ? 1 : 0), $attemptId, $this->tenantId, $version]);
            if ($st->rowCount() !== 1) {
                $this->pdo->rollBack();
                return false;
            }
            $this->writeSlots($attemptId, $state['slots']);
            $this->pdo->commit();
            return true;
        } catch (Throwable $e) {
            $this->pdo->rollBack();
            throw $e;
        }
    }

    private function writeSlots(int $attemptId, array $slots): void
    {
        $st = $this->pdo->prepare('INSERT INTO poc_exam_answers (attempt_id, question_id, position, spent_seconds, answer, answered_at, flagged, closed_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE spent_seconds = VALUES(spent_seconds), answer = VALUES(answer), answered_at = VALUES(answered_at), flagged = VALUES(flagged), closed_by = VALUES(closed_by)');
        foreach ($slots as $i => $s) {
            $st->execute([$attemptId, $s['id'], $i, $s['spent'], $s['answer'] === null ? null : json_encode($s['answer'], JSON_THROW_ON_ERROR), self::at($s['answeredAt']), $s['flagged'] ? 1 : 0, $s['closedBy']]);
        }
    }

    /** A consulta do professor (o EXPLAIN do verify confere o índice). */
    public const ATTEMPTS_SQL = 'SELECT a.*, p.display_name FROM poc_exam_attempts a JOIN poc_exam_people p ON p.id = a.user_id WHERE a.tenant_id = ? AND a.quiz_id = ? ORDER BY a.started_at DESC LIMIT 200';

    public function attempts(string $examId): array
    {
        $st = $this->pdo->prepare(self::ATTEMPTS_SQL);
        $st->execute([$this->tenantId, $examId]);
        return array_map(fn (array $r): array => [
            'student' => $r['display_name'], 'examId' => $r['quiz_id'], 'state' => $this->hydrate($r)['state'],
            'score' => $r['score'] === null ? null : (int) $r['score'], 'passed' => $r['passed'] === null ? null : (bool) (int) $r['passed'],
        ], $st->fetchAll(PDO::FETCH_ASSOC));
    }
}

/** A demo do labs: as tentativas do visitante na sessão do PHP (o PHP já serializa os pedidos da mesma sessão). */
final class SessionExamStore implements ExamStore
{
    /** @param array<string, mixed> $bag a sessão (por referência) */
    public function __construct(private array &$bag, private readonly string $student)
    {
        $this->bag['seq'] ??= 0;
        $this->bag['attempts'] ??= [];
    }

    public function open(int $userId, string $examId): ?array
    {
        $found = null;
        foreach ($this->bag['attempts'] as $a) {
            if ($a['examId'] === $examId && $a['state']['submittedAt'] === null) {
                $found = $a;
            }
        }
        return $found === null ? null : self::row($found);
    }

    public function find(int $userId, int $attemptId): ?array
    {
        return isset($this->bag['attempts'][$attemptId]) ? self::row($this->bag['attempts'][$attemptId]) : null;
    }

    private static function row(array $a): array
    {
        return ['id' => $a['id'], 'version' => $a['version'], 'examId' => $a['examId'], 'seed' => $a['seed'], 'state' => $a['state']];
    }

    public function create(int $userId, string $examId, int $seed, array $state): int
    {
        $id = ++$this->bag['seq'];
        $this->bag['attempts'][$id] = ['id' => $id, 'version' => 1, 'examId' => $examId, 'seed' => $seed, 'state' => $state, 'score' => null, 'passed' => null];
        // A demo guarda só as 20 tentativas mais recentes do visitante.
        $this->bag['attempts'] = array_slice($this->bag['attempts'], -20, null, true);
        return $id;
    }

    public function save(int $attemptId, int $version, array $state, ?array $grade): bool
    {
        $a = $this->bag['attempts'][$attemptId] ?? null;
        if ($a === null || $a['version'] !== $version) {
            return false;
        }
        $this->bag['attempts'][$attemptId] = ['version' => $version + 1, 'state' => $state, 'score' => $grade['score'] ?? null, 'passed' => $grade['passed'] ?? null] + $a;
        return true;
    }

    public function attempts(string $examId): array
    {
        $out = [];
        foreach (array_reverse($this->bag['attempts']) as $a) {
            if ($a['examId'] === $examId) {
                $out[] = ['student' => $this->student, 'examId' => $a['examId'], 'state' => $a['state'], 'score' => $a['score'], 'passed' => $a['passed']];
            }
        }
        return $out;
    }
}
