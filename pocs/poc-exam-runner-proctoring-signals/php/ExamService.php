<?php
declare(strict_types=1);

// O caso de uso do simulado no servidor: abrir (ou continuar, ou assumir num aparelho novo), cada operação pelas
// regras de Exam.php com a gravação condicional (relê e refaz uma vez se outro pedido gravou antes), a vista que o
// navegador recebe e a lista do professor.
//
// O navegador nunca recebe o gabarito no modo prova: as questões vão embaralhadas pela semente (o SHA-256 de
// semente:etiqueta:id, a técnica do quiz da US58), sem a `key` nem a justificativa. Depois do envio, a nota, certo ou
// errado e a justificativa (ADR-028, sem a resposta certa). No modo estudo, cada questão respondida traz a resposta
// certa e a justificativa logo depois (a exceção configurável do ADR-043).

require_once __DIR__ . '/Exam.php';
require_once __DIR__ . '/Stores.php';

final class ExamService
{
    public const LOCALES = ['pt-BR', 'en-US'];

    private const STATUS = [
        'EXAM_MOVED' => 409, 'ATTEMPT_CLOSED' => 409, 'EXAM_TIME_UP' => 409, 'QUESTION_TIME_UP' => 409, 'EXAM_PAUSED' => 409,
        'NOT_CURRENT' => 409, 'ANSWER_LOCKED' => 409, 'BACK_NOT_ALLOWED' => 409, 'SKIP_NOT_ALLOWED' => 409, 'QUESTION_CLOSED' => 409,
        'PAUSE_NOT_ALLOWED' => 409, 'PAUSE_LIMIT' => 409, 'ALREADY_PAUSED' => 409, 'NOT_PAUSED' => 409, 'CONFLICT' => 409,
        'INVALID_QUESTION' => 400, 'INVALID_ANSWER' => 400, 'INVALID_REQUEST' => 400,
    ];

    /**
     * @param array<string, array<string, mixed>> $bank os simulados por id (php/exams.json)
     * @param Closure(): int $clock agora, em segundos Unix (o relógio do servidor)
     */
    public function __construct(
        private readonly ExamStore $store,
        private readonly array $bank,
        private readonly Closure $clock,
        private readonly int $userId,
    ) {
    }

    /** @return list<array<string, mixed>> os simulados, sem as questões */
    public function exams(string $lang): array
    {
        return array_values(array_map(static fn (array $e): array => [
            'id' => $e['id'], 'title' => self::pick($e['title'], $lang), 'questions' => count($e['questions']), 'passPercent' => $e['passPercent'],
            'config' => self::publicConfig(Exam::config($e['exam'] ?? [])),
        ], $this->bank));
    }

    /**
     * Abre o simulado: a tentativa aberta continua (no aparelho novo, ele assume); a que acabou dá lugar a uma nova.
     *
     * @return array{0: int, 1: array<string, mixed>}
     */
    public function start(string $examId, string $device, ?string $ip, mixed $exits, string $lang): array
    {
        $exam = $this->bank[$examId] ?? null;
        if ($exam === null) {
            return [404, ['error' => ['code' => 'EXAM_NOT_FOUND']]];
        }
        $open = $this->store->open($this->userId, $examId);
        if ($open !== null) {
            [$status, $body] = $this->act($open['id'], ['op' => 'takeover'], $device, $ip, $exits, $lang);
            // A que acabou enquanto o aluno estava fora (o tempo total) fica com o professor; abre-se uma nova.
            if (($body['attempt']['progress']['status'] ?? null) !== 'submitted') {
                return [$status, $body + ['resumed' => true]];
            }
        }
        $seed = random_int(1, 2_000_000_000);
        $ids = self::order($seed, 'q', array_column($exam['questions'], 'id'));
        $id = $this->store->create($this->userId, $examId, $seed, Exam::start($ids, $device, $ip, ($this->clock)()));
        return $this->act($id, ['op' => 'view'], $device, $ip, 0, $lang);
    }

    /**
     * Uma operação na tentativa do aluno: takeover, view, goTo, answer (por questionId), mark, pause, resume e submit.
     * A recusa também devolve a tentativa como ficou (a tela se acerta com o servidor), menos para o aparelho que perdeu
     * a prova, que só recebe EXAM_MOVED.
     *
     * @param array<string, mixed> $op
     * @return array{0: int, 1: array<string, mixed>}
     */
    public function act(int $attemptId, array $op, string $device, ?string $ip, mixed $exits, string $lang): array
    {
        for ($try = 0; $try < 3; $try++) {
            $row = $this->store->find($this->userId, $attemptId);
            if ($row === null || !isset($this->bank[$row['examId']])) {
                return [404, ['error' => ['code' => 'ATTEMPT_NOT_FOUND']]];
            }
            $exam = $this->bank[$row['examId']];
            $c = Exam::config($exam['exam'] ?? []);
            $now = ($this->clock)();
            $s = $row['state'];
            if ($op['op'] === 'takeover') {
                // O tempo passa antes: a prova que acabou não muda de aparelho (nem conta a troca).
                [$s, $error] = Exam::takeover(Exam::normalize($s, $c, $now), $device);
                $s = $error === null ? Exam::addSignals($s, $exits, $ip) : $s;
            } else {
                $prepared = $this->prepare($exam, $s, $op);
                if (is_string($prepared)) {
                    return [self::STATUS[$prepared], ['error' => ['code' => $prepared]]];
                }
                if ($device === $s['device']) {
                    $s = Exam::addSignals($s, $exits, $ip);
                }
                [$s, $error] = Exam::apply($s, $c, $prepared, $device, $now);
            }
            if ($error === 'EXAM_MOVED') {
                return [409, ['error' => ['code' => 'EXAM_MOVED']]];
            }
            if ($s !== $row['state']) {
                $grade = $s['submittedAt'] === null ? null : Exam::grade($exam['questions'], $s['slots'], $exam['passPercent']);
                if (!$this->store->save($attemptId, $row['version'], $s, $grade)) {
                    continue; // outro pedido gravou antes: relê e refaz
                }
            }
            $view = $this->view($attemptId, $exam, $c, $row['seed'], $s, $now, $lang);
            return $error === null ? [200, ['attempt' => $view]] : [self::STATUS[$error], ['error' => ['code' => $error], 'attempt' => $view]];
        }
        return [409, ['error' => ['code' => 'CONFLICT']]];
    }

    /** O pedido vira a operação das regras: a questão pelo id, a resposta conferida contra as alternativas. */
    private function prepare(array $exam, array $s, array $op): array|string
    {
        $index = static function (mixed $qid) use ($s): ?int {
            foreach ($s['slots'] as $i => $slot) {
                if ($slot['id'] === $qid) {
                    return $i;
                }
            }
            return null;
        };
        switch ($op['op']) {
            case 'view':
            case 'pause':
            case 'resume':
            case 'submit':
                return ['op' => $op['op']];
            case 'goTo':
                return is_int($op['index'] ?? null) ? ['op' => 'goTo', 'index' => $op['index']] : 'INVALID_QUESTION';
            case 'mark':
                $i = $index($op['questionId'] ?? null);
                return $i === null || !is_bool($op['flagged'] ?? null) ? 'INVALID_QUESTION' : ['op' => 'mark', 'index' => $i, 'flagged' => $op['flagged']];
            case 'answer':
                $i = $index($op['questionId'] ?? null);
                if ($i === null) {
                    return 'INVALID_QUESTION';
                }
                $q = array_column($exam['questions'], null, 'id')[$s['slots'][$i]['id']];
                $options = array_column($q['options'], 'id');
                $value = $op['value'] ?? null;
                $ok = $q['kind'] === 'single'
                    ? is_string($value) && in_array($value, $options, true)
                    : is_array($value) && array_is_list($value) && $value !== [] && count($value) <= count($options) && array_diff($value, $options) === [] && count(array_unique($value)) === count($value) && array_filter($value, 'is_string') === $value;
                return $ok ? ['op' => 'answer', 'index' => $i, 'value' => $value] : 'INVALID_ANSWER';
        }
        return 'INVALID_REQUEST';
    }

    /** A tentativa como o navegador recebe. @return array<string, mixed> */
    private function view(int $id, array $exam, array $c, int $seed, array $s, int $now, string $lang): array
    {
        $byId = array_column($exam['questions'], null, 'id');
        $questions = array_map(static function (array $slot) use ($byId, $seed, $lang): array {
            $q = $byId[$slot['id']];
            $opts = array_column($q['options'], null, 'id');
            return ['id' => $q['id'], 'kind' => $q['kind'], 'prompt' => self::pick($q['prompt'], $lang), 'options' => array_map(
                static fn (string $oid): array => ['id' => $oid, 'text' => self::pick($opts[$oid]['text'], $lang)],
                self::order($seed, "o{$q['id']}", array_keys($opts)),
            )];
        }, $s['slots']);
        $answers = [];
        foreach ($s['slots'] as $slot) {
            if ($slot['answer'] !== null) {
                $answers[$slot['id']] = $slot['answer'];
            }
        }
        $feedback = [];
        if ($c['mode'] === 'study') {
            foreach ($s['slots'] as $slot) {
                if ($slot['answer'] !== null) {
                    $q = $byId[$slot['id']];
                    $feedback[$slot['id']] = ['correct' => Exam::isCorrect($q, $slot['answer']), 'key' => $q['key'], 'rationale' => self::pick($q['rationale'], $lang)];
                }
            }
        }
        $result = null;
        if ($s['submittedAt'] !== null) {
            $g = Exam::grade($exam['questions'], $s['slots'], $exam['passPercent']);
            $result = [
                'correct' => $g['correct'], 'total' => $g['total'], 'score' => $g['score'], 'passed' => $g['passed'], 'autoSubmitted' => $s['autoSubmitted'],
                'results' => array_map(static fn (array $r): array => ['id' => $r['id'], 'correct' => $r['correct'], 'rationale' => self::pick($byId[$r['id']]['rationale'], $lang)]
                    + ($c['mode'] === 'study' ? ['key' => $byId[$r['id']]['key']] : []), $g['results']),
                'rooms' => $g['rooms'],
            ];
        }
        return [
            'id' => $id, 'examId' => $exam['id'], 'title' => self::pick($exam['title'], $lang), 'config' => self::publicConfig($c),
            'questions' => $questions, 'answers' => (object) $answers, 'feedback' => (object) $feedback,
            'progress' => Exam::progressView($s, $c, $now), 'result' => $result, 'serverNow' => $now,
        ];
    }

    /**
     * As tentativas do simulado, para o professor: a nota, o tempo de prova e os sinais. Os sinais não têm veredito.
     *
     * @return list<array<string, mixed>>
     */
    public function teacher(string $examId): array
    {
        $exam = $this->bank[$examId] ?? null;
        if ($exam === null) {
            return [];
        }
        $c = Exam::config($exam['exam'] ?? []);
        $now = ($this->clock)();
        return array_map(static function (array $a) use ($c, $now): array {
            $s = Exam::normalize($a['state'], $c, $now);
            $end = $s['submittedAt'] ?? $s['pauseStartedAt'] ?? $now;
            return [
                'student' => $a['student'], 'startedAt' => $s['startedAt'], 'seconds' => max(0, $end - $s['startedAt'] - $s['pausedSeconds']),
                'status' => $s['submittedAt'] === null ? 'running' : 'submitted', 'autoSubmitted' => $s['autoSubmitted'],
                'score' => $a['score'], 'passed' => $a['passed'], 'signals' => Exam::signals($s),
            ];
        }, $this->store->attempts($examId));
    }

    /** @return array<string, mixed> a configuração que a tela precisa (sem a nota de corte, que vai no resumo) */
    private static function publicConfig(array $c): array
    {
        return array_intersect_key($c, array_flip(['allowBack', 'allowEdit', 'allowPause', 'maxPauses', 'maxPauseSeconds', 'totalSeconds', 'perQuestionSeconds', 'mode', 'blockCopy']));
    }

    /** A ordem pela semente: o SHA-256 de semente:etiqueta:id (a técnica do sorteio conferível da US58). @return list<string> */
    public static function order(int $seed, string $tag, array $ids): array
    {
        $ids = array_map('strval', $ids);
        usort($ids, static fn (string $a, string $b): int => strcmp(hash('sha256', "{$seed}:{$tag}:{$a}"), hash('sha256', "{$seed}:{$tag}:{$b}")));
        return $ids;
    }

    private static function pick(mixed $text, string $lang): string
    {
        return is_array($text) ? (string) ($text[$lang] ?? $text['pt-BR'] ?? '') : '';
    }
}
