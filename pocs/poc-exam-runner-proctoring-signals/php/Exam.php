<?php
declare(strict_types=1);

// As regras do simulado (US99), iguais às de src/Domain/Exam.ts: os mesmos casos de cases/ rodam nos dois lados.
//
// O servidor decide tudo pelo relógio dele: cada operação primeiro passa o tempo até agora (normalize). O fim do tempo
// da questão a fecha e avança (decisão do Pablo); o fim do tempo total envia a prova sozinha no instante do prazo, com o
// que foi guardado. A resposta tem 2 s de tolerância (a rede); a que chega depois é recusada e vira um sinal. Os sinais
// (as saídas da aba, as trocas de aparelho, as respostas atrasadas e os IPs em hash) nunca mudam a nota nem bloqueiam.
//
// A tentativa é um array com as mesmas chaves do AttemptState do TypeScript (os instantes em segundos Unix).

final class Exam
{
    public const GRACE_SECONDS = 2;
    public const MAX_EXITS_PER_REQUEST = 20;
    public const MAX_IPS = 5;

    /** @return array<string, mixed> a configuração com os padrões (sem o bloco, o quiz de antes) */
    public static function config(array $raw = []): array
    {
        $bool = static fn (string $k, bool $d): bool => is_bool($raw[$k] ?? null) ? $raw[$k] : $d;
        $positive = static fn (string $k): ?int => is_int($raw[$k] ?? null) && $raw[$k] > 0 ? $raw[$k] : null;
        return [
            'allowBack' => $bool('allowBack', true),
            'allowEdit' => $bool('allowEdit', true),
            'allowPause' => $bool('allowPause', false),
            'maxPauses' => $positive('maxPauses') ?? 2,
            'maxPauseSeconds' => ($positive('maxPauseMinutes') ?? 10) * 60,
            'totalSeconds' => ($m = $positive('totalMinutes')) === null ? null : $m * 60,
            'perQuestionSeconds' => $positive('perQuestionSeconds'),
            'mode' => ($raw['mode'] ?? null) === 'study' ? 'study' : 'exam',
            'blockCopy' => $bool('blockCopy', false),
            'passPercent' => is_int($raw['passPercent'] ?? null) || is_float($raw['passPercent'] ?? null) ? $raw['passPercent'] : 70,
        ];
    }

    /** @param list<string> $ids @return array<string, mixed> */
    public static function start(array $ids, string $device, ?string $ip, int $now): array
    {
        return [
            'startedAt' => $now, 'pausedSeconds' => 0, 'pauseStartedAt' => null, 'pauses' => 0,
            'current' => 0, 'currentSince' => $now,
            'slots' => array_map(static fn (string $id): array => ['id' => $id, 'spent' => 0, 'answer' => null, 'answeredAt' => null, 'flagged' => false, 'closedBy' => null], $ids),
            'submittedAt' => null, 'autoSubmitted' => false,
            'device' => $device, 'takeovers' => 0, 'tabExits' => 0, 'lateAnswers' => 0, 'ips' => $ip === null ? [] : [$ip],
        ];
    }

    private static function accumulate(array $s, int|float $t): array
    {
        if ($s['currentSince'] === null) {
            return $s;
        }
        $s['slots'][$s['current']]['spent'] += (int) max(0, $t - $s['currentSince']);
        $s['currentSince'] = (int) max($s['currentSince'], $t);
        return $s;
    }

    private static function totalDeadline(array $s, array $c): float
    {
        return $c['totalSeconds'] === null ? INF : (float) ($s['startedAt'] + $s['pausedSeconds'] + $c['totalSeconds']);
    }

    private static function nextOpen(array $s, array $c): int
    {
        for ($i = $s['current'] + 1; $i < count($s['slots']); $i++) {
            if ($s['slots'][$i]['closedBy'] === null) {
                return $i;
            }
        }
        if ($c['allowBack']) {
            for ($i = 0; $i < $s['current']; $i++) {
                if ($s['slots'][$i]['closedBy'] === null) {
                    return $i;
                }
            }
        }
        return -1;
    }

    /** Passa o tempo até $t: a pausa longa volta sozinha, a questão sem tempo fecha e avança, o tempo total envia. */
    public static function normalize(array $s, array $c, int $t): array
    {
        for ($guard = 0; $guard <= count($s['slots']) + 2; $guard++) {
            if ($s['submittedAt'] !== null) {
                return $s;
            }
            if ($s['pauseStartedAt'] !== null) {
                $end = $s['pauseStartedAt'] + $c['maxPauseSeconds'];
                if ($t < $end) {
                    return $s;
                }
                $s['pausedSeconds'] += $c['maxPauseSeconds'];
                $s['pauseStartedAt'] = null;
                $s['currentSince'] = $end;
                continue;
            }
            $since = $s['currentSince'] ?? $t;
            $total = self::totalDeadline($s, $c);
            $question = $c['perQuestionSeconds'] === null ? INF : (float) ($since + ($c['perQuestionSeconds'] - $s['slots'][$s['current']]['spent']));
            if (min($total, $question) > $t) {
                return $s;
            }
            if ($total <= $question) {
                $s = self::accumulate($s, $total);
                return ['currentSince' => null, 'submittedAt' => (int) $total, 'autoSubmitted' => true] + $s;
            }
            $s['slots'][$s['current']]['spent'] = $c['perQuestionSeconds'];
            $s['slots'][$s['current']]['closedBy'] = 'time';
            $s['currentSince'] = (int) $question;
            $next = self::nextOpen($s, $c);
            if ($next < 0) {
                return ['currentSince' => null, 'submittedAt' => (int) $question, 'autoSubmitted' => true] + $s;
            }
            $s['current'] = $next;
        }
        return $s;
    }

    /** As saídas da aba (no máximo 20 por pedido) e o IP novo, em hash. */
    public static function addSignals(array $s, mixed $exits, ?string $ip): array
    {
        $s['tabExits'] += is_int($exits) ? min(self::MAX_EXITS_PER_REQUEST, max(0, $exits)) : 0;
        if ($ip !== null && !in_array($ip, $s['ips'], true) && count($s['ips']) < self::MAX_IPS) {
            $s['ips'][] = $ip;
        }
        return $s;
    }

    /** O aparelho novo assume a prova: a troca é contada; o mesmo aparelho não conta. @return array{0: array, 1: ?string} */
    public static function takeover(array $s, string $device): array
    {
        if ($s['submittedAt'] !== null) {
            return [$s, 'ATTEMPT_CLOSED'];
        }
        if ($s['device'] === $device) {
            return [$s, null];
        }
        $s['device'] = $device;
        $s['takeovers']++;
        return [$s, null];
    }

    /**
     * Uma operação do aparelho $device em $now: ['op' => 'goTo'|'answer'|'mark'|'pause'|'resume'|'submit'|'view', ...].
     *
     * @return array{0: array<string, mixed>, 1: ?string} a tentativa depois dela e o código de recusa
     */
    public static function apply(array $state, array $c, array $op, string $device, int $now): array
    {
        if ($device !== $state['device']) {
            return [$state, 'EXAM_MOVED'];
        }
        if ($op['op'] === 'view') {
            return [self::normalize($state, $c, $now), null];
        }
        if ($op['op'] === 'answer') {
            return self::answer($state, $c, $op['index'], $op['value'], $now);
        }
        $s = self::normalize($state, $c, $now);
        if ($s['submittedAt'] !== null) {
            return [$s, 'ATTEMPT_CLOSED'];
        }
        $n = count($s['slots']);
        $valid = static fn (mixed $i): bool => is_int($i) && $i >= 0 && $i < $n;
        switch ($op['op']) {
            case 'goTo':
                $i = $op['index'];
                if (!$valid($i)) {
                    return [$s, 'INVALID_QUESTION'];
                }
                if ($s['pauseStartedAt'] !== null) {
                    return [$s, 'EXAM_PAUSED'];
                }
                if ($i === $s['current']) {
                    return [$s, null];
                }
                if (!$c['allowBack'] && $i < $s['current']) {
                    return [$s, 'BACK_NOT_ALLOWED'];
                }
                if (!$c['allowBack'] && $i > $s['current'] + 1) {
                    return [$s, 'SKIP_NOT_ALLOWED'];
                }
                if ($s['slots'][$i]['closedBy'] !== null) {
                    return [$s, 'QUESTION_CLOSED'];
                }
                $s = self::accumulate($s, $now);
                if (!$c['allowBack']) {
                    $s['slots'][$s['current']]['closedBy'] = 'left';
                }
                $s['current'] = $i;
                $s['currentSince'] = $now;
                return [$s, null];
            case 'mark':
                if (!$valid($op['index'])) {
                    return [$s, 'INVALID_QUESTION'];
                }
                $s['slots'][$op['index']]['flagged'] = (bool) $op['flagged'];
                return [$s, null];
            case 'pause':
                if (!$c['allowPause']) {
                    return [$s, 'PAUSE_NOT_ALLOWED'];
                }
                if ($s['pauseStartedAt'] !== null) {
                    return [$s, 'ALREADY_PAUSED'];
                }
                if ($s['pauses'] >= $c['maxPauses']) {
                    return [$s, 'PAUSE_LIMIT'];
                }
                $s = self::accumulate($s, $now);
                return [['pauseStartedAt' => $now, 'currentSince' => null, 'pauses' => $s['pauses'] + 1] + $s, null];
            case 'resume':
                if ($s['pauseStartedAt'] === null) {
                    return [$s, 'NOT_PAUSED'];
                }
                return [['pausedSeconds' => $s['pausedSeconds'] + ($now - $s['pauseStartedAt']), 'pauseStartedAt' => null, 'currentSince' => $now] + $s, null];
            case 'submit':
                if ($s['pauseStartedAt'] !== null) {
                    $s['pausedSeconds'] += $now - $s['pauseStartedAt'];
                    $s['pauseStartedAt'] = null;
                } else {
                    $s = self::accumulate($s, $now);
                }
                return [['currentSince' => null, 'submittedAt' => $now, 'autoSubmitted' => false] + $s, null];
        }
        return [$s, 'INVALID_QUESTION'];
    }

    /** @return array{0: array<string, mixed>, 1: ?string} */
    private static function answer(array $state, array $c, mixed $index, mixed $value, int $now): array
    {
        // A tolerância: o tempo passa só até now - 2 s; a resposta que chegou nesse intervalo ainda vale.
        $s = self::normalize($state, $c, max($state['startedAt'], $now - self::GRACE_SECONDS));
        $late = static function (string $code) use (&$s): array {
            $s['lateAnswers']++;
            return [$s, $code];
        };
        if ($s['submittedAt'] !== null) {
            return $s['autoSubmitted'] ? $late('EXAM_TIME_UP') : [$s, 'ATTEMPT_CLOSED'];
        }
        if (!is_int($index) || $index < 0 || $index >= count($s['slots'])) {
            return [$s, 'INVALID_QUESTION'];
        }
        if ($s['pauseStartedAt'] !== null) {
            return [$s, 'EXAM_PAUSED'];
        }
        $slot = $s['slots'][$index];
        if ($slot['closedBy'] === 'time') {
            return $late('QUESTION_TIME_UP');
        }
        if ($index !== $s['current']) {
            return [$s, 'NOT_CURRENT'];
        }
        if ($slot['answer'] !== null && (!$c['allowEdit'] || $c['mode'] === 'study')) {
            return [$s, 'ANSWER_LOCKED'];
        }
        $s['slots'][$index]['answer'] = $value;
        $s['slots'][$index]['answeredAt'] = $now;
        return [self::normalize($s, $c, $now), null];
    }

    /** O relógio e o mapa em $now, sem passar o tempo. @return array<string, mixed> */
    public static function progressView(array $s, array $c, int $now): array
    {
        $at = $s['submittedAt'] ?? $s['pauseStartedAt'] ?? $now;
        $elapsed = $at - $s['startedAt'] - $s['pausedSeconds'];
        $running = $s['submittedAt'] === null && $s['pauseStartedAt'] === null && $s['currentSince'] !== null;
        $spent = $s['slots'][$s['current']]['spent'] + ($running ? max(0, $now - $s['currentSince']) : 0);
        return [
            'status' => $s['submittedAt'] !== null ? 'submitted' : ($s['pauseStartedAt'] !== null ? 'paused' : 'running'),
            'current' => $s['current'],
            'remainingTotal' => $c['totalSeconds'] === null ? null : max(0, $c['totalSeconds'] - $elapsed),
            'remainingQuestion' => $c['perQuestionSeconds'] === null || $s['submittedAt'] !== null ? null : max(0, $c['perQuestionSeconds'] - $spent),
            'remainingPause' => $s['pauseStartedAt'] === null ? null : max(0, $s['pauseStartedAt'] + $c['maxPauseSeconds'] - $now),
            'pausesLeft' => $c['allowPause'] ? max(0, $c['maxPauses'] - $s['pauses']) : 0,
            'slots' => array_map(static fn (array $x): array => ['status' => $x['closedBy'] !== null ? 'closed' : ($x['answer'] !== null ? 'answered' : 'open'), 'flagged' => $x['flagged']], $s['slots']),
        ];
    }

    /** Certo? A múltipla compara os conjuntos; a resposta vazia ou de outro tipo é errada. */
    public static function isCorrect(array $q, mixed $value): bool
    {
        if ($value === null) {
            return false;
        }
        if ($q['kind'] === 'single') {
            return is_string($value) && $value === $q['key'];
        }
        if (!is_array($value) || !is_array($q['key']) || !array_is_list($value) || array_filter($value, 'is_string') !== $value) {
            return false;
        }
        $given = array_values(array_unique($value));
        $key = $q['key'];
        sort($given, SORT_STRING);
        sort($key, SORT_STRING);
        return $given === $key;
    }

    /** A nota e as salas para revisar (as das questões erradas ou sem resposta, sem repetir, na ordem). @return array<string, mixed> */
    public static function grade(array $keys, array $slots, int|float $passPercent): array
    {
        $byId = array_column($keys, null, 'id');
        $results = array_map(static fn (array $slot): array => ['id' => $slot['id'], 'correct' => isset($byId[$slot['id']]) && self::isCorrect($byId[$slot['id']], $slot['answer'])], $slots);
        $correct = count(array_filter($results, static fn (array $r): bool => $r['correct']));
        $total = count($slots);
        $rooms = [];
        foreach ($results as $r) {
            $ref = $byId[$r['id']]['roomRef'] ?? null;
            if ($r['correct'] || !is_array($ref) || in_array($ref, $rooms, true)) {
                continue;
            }
            $rooms[] = $ref;
        }
        return ['correct' => $correct, 'total' => $total, 'score' => $total === 0 ? 0 : intdiv($correct * 100, $total), 'passed' => $total > 0 && $correct * 100 >= $passPercent * $total, 'results' => $results, 'rooms' => $rooms];
    }

    /** Os sinais da tentativa, só os que aconteceram. @return list<array{code: string, count: int}> */
    public static function signals(array $s): array
    {
        $all = [
            ['code' => 'tab-exits', 'count' => $s['tabExits']],
            ['code' => 'device-switches', 'count' => $s['takeovers']],
            ['code' => 'late-answers', 'count' => $s['lateAnswers']],
            ['code' => 'ip-changes', 'count' => max(0, count($s['ips']) - 1)],
        ];
        return array_values(array_filter($all, static fn (array $x): bool => $x['count'] > 0));
    }
}
