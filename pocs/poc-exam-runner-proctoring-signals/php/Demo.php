<?php
declare(strict_types=1);

// A demo pública: as tentativas do visitante ficam na sessão do PHP (nada no banco do labs), e a tela do professor
// mostra a do visitante junto com três alunos fictícios, montados pelas mesmas regras. O aparelho é o X-Device de cada
// aba (no produto, a sessão de login), guardado só em hash; o IP também só em hash, com o sal da demo (ADR-007).
// O verify e o CI usam o MySQL (as variáveis EXAM_MYSQL_*), com a migration da PoC.

require_once __DIR__ . '/ExamService.php';

final class Demo
{
    public const DEVICE = '/^[A-Za-z0-9-]{16,64}$/';
    private const SALT = 'pmlife-labs-poc-exam';

    /** @return array<string, array<string, mixed>> os simulados por id */
    public static function bank(): array
    {
        $raw = json_decode((string) file_get_contents(__DIR__ . '/exams.json'), true, 32, JSON_THROW_ON_ERROR);
        return array_column($raw['exams'], null, 'id');
    }

    public static function deviceHash(string $raw): string
    {
        return substr(hash('sha256', 'device:' . $raw), 0, 32);
    }

    public static function ipHash(?string $ip): ?string
    {
        return $ip === null || $ip === '' ? null : substr(hash('sha256', self::SALT . ':' . $ip), 0, 32);
    }

    /** As credenciais do MySQL do verify e do CI; sem elas, null. */
    public static function env(): ?array
    {
        if (!getenv('EXAM_MYSQL_HOST')) {
            return null;
        }
        return [
            'DB_HOST' => (string) getenv('EXAM_MYSQL_HOST'), 'DB_PORT' => (int) (getenv('EXAM_MYSQL_PORT') ?: 3306),
            'DB_NAME' => (string) (getenv('EXAM_MYSQL_DB') ?: 'engage'), 'DB_USER' => (string) (getenv('EXAM_MYSQL_USER') ?: 'engage'),
            'DB_PASS' => (string) (getenv('EXAM_MYSQL_PASS') ?: ''),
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
        $sql = (string) preg_replace('/^--.*$/m', '', (string) file_get_contents(dirname(__DIR__) . '/migrations/mysql/001_create_poc_exam.sql'));
        foreach (array_filter(array_map('trim', explode(';', $sql))) as $statement) {
            $pdo->exec($statement);
        }
    }

    /**
     * Os três alunos fictícios da tela do professor, montados pelas regras (os instantes contam a partir de $now):
     * a Ana sem nenhum sinal, o Bruno com a prova enviada pelo tempo, saídas da aba e uma resposta atrasada, e a Carla
     * com uma troca de aparelho e dois IPs.
     *
     * @return list<array{student: string, examId: string, state: array, score: int|null, passed: bool|null}>
     */
    public static function synthetic(array $exam, int $now, string $lang): array
    {
        $c = Exam::config($exam['exam'] ?? []);
        $keys = $exam['questions'];
        $ids = array_column($keys, 'id');
        $en = $lang === 'en-US';
        $run = static function (int $start, array $steps) use ($c, $ids): array {
            $s = Exam::start($ids, 'a', 'ip-1', $start);
            foreach ($steps as $step) {
                [$at, $op] = $step;
                if (($op['op'] ?? '') === 'takeover') {
                    [$s] = Exam::takeover($s, $op['device']);
                    $s = Exam::addSignals($s, 0, $op['ip'] ?? null);
                    continue;
                }
                $s = Exam::addSignals($s, $op['exits'] ?? 0, null);
                [$s] = Exam::apply($s, $c, $op, $s['device'], $at);
            }
            return $s;
        };
        $answerAll = static function (int $start, array $values, int $gap) use ($ids): array {
            $steps = [];
            foreach ($ids as $i => $id) {
                $t = $start + $gap * ($i + 1);
                $steps[] = [$t, ['op' => 'answer', 'index' => $i, 'value' => $values[$i]]];
                if ($i + 1 < count($ids)) {
                    $steps[] = [$t + 1, ['op' => 'goTo', 'index' => $i + 1]];
                }
            }
            return $steps;
        };
        $right = array_map(static fn (array $q): mixed => $q['key'], $keys);
        $wrongAt = static fn (array $values, int $i): array => array_replace($values, [$i => $keys[$i]['kind'] === 'single' ? 'z' : ['z']]);
        $ana = $run($now - 7200, [...$answerAll($now - 7200, $right, 30), [$now - 7200 + 30 * count($ids) + 5, ['op' => 'submit']]]);
        $brunoStart = $now - 5400;
        $bruno = $run($brunoStart, [...array_slice($answerAll($brunoStart, $wrongAt($right, 0), 15), 0, 3), [$brunoStart + 40, ['op' => 'view', 'exits' => 4]], [$brunoStart + 100000, ['op' => 'answer', 'index' => 1, 'value' => $right[1]]]]);
        $carlaStart = $now - 3600;
        $carla = $run($carlaStart, [[$carlaStart + 20, ['op' => 'takeover', 'device' => 'b', 'ip' => 'ip-2']], ...array_slice($answerAll($carlaStart + 20, $wrongAt($right, 1), 25), 0), [$carlaStart + 400, ['op' => 'submit']]]);
        $row = static function (string $name, array $s) use ($exam): array {
            $g = $s['submittedAt'] === null ? null : Exam::grade($exam['questions'], $s['slots'], $exam['passPercent']);
            return ['student' => $name, 'examId' => $exam['id'], 'state' => $s, 'score' => $g['score'] ?? null, 'passed' => $g['passed'] ?? null];
        };
        return [$row($en ? 'Ana (fictional)' : 'Ana (fictícia)', $ana), $row($en ? 'Bruno (fictional)' : 'Bruno (fictício)', $bruno), $row($en ? 'Carla (fictional)' : 'Carla (fictícia)', $carla)];
    }
}

/** A lista do professor na demo: o visitante e os alunos fictícios, pelo mesmo serviço. */
final class DemoTeacherStore implements ExamStore
{
    public function __construct(private readonly ExamStore $visitor, private readonly array $synthetic)
    {
    }

    public function open(int $userId, string $examId): ?array
    {
        return $this->visitor->open($userId, $examId);
    }

    public function find(int $userId, int $attemptId): ?array
    {
        return $this->visitor->find($userId, $attemptId);
    }

    public function create(int $userId, string $examId, int $seed, array $state): int
    {
        return $this->visitor->create($userId, $examId, $seed, $state);
    }

    public function save(int $attemptId, int $version, array $state, ?array $grade): bool
    {
        return $this->visitor->save($attemptId, $version, $state, $grade);
    }

    public function attempts(string $examId): array
    {
        return [...$this->visitor->attempts($examId), ...$this->synthetic];
    }
}
