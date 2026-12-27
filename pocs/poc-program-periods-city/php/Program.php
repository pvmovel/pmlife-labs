<?php
declare(strict_types=1);

// O Programa (US73, ADR-043), igual ao src/Domain/Program.ts: o validador do documento, as horas mínimas e a situação do
// aluno. Os casos de cases/ rodam nos dois lados (scripts/verify.php e o Vitest).

final class Program
{
    public const LOCALES = ['pt-BR', 'en-US'];
    public const ENROLLMENT_RULES = ['free', 'approval', 'code'];
    public const LIMITS = ['periods' => 12, 'perList' => 12, 'disciplines' => 60, 'phases' => 30, 'hours' => 2000, 'title' => 80];
    private const SLUG = '/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/';

    /** O objeto do JSON (decodificado como array): o array associativo, ou o vazio (o `{}` que o PHP lê como `[]`). */
    private static function isObj(mixed $v): bool
    {
        return is_array($v) && ($v === [] || !array_is_list($v));
    }

    private static function isSlug(mixed $v): bool
    {
        return is_string($v) && strlen($v) >= 2 && strlen($v) <= 40 && preg_match(self::SLUG, $v) === 1;
    }

    private static function isHours(mixed $v): bool
    {
        return is_int($v) && $v >= 1 && $v <= self::LIMITS['hours'];
    }

    private static function isText(mixed $v): bool
    {
        if (!self::isObj($v) || count($v) !== count(self::LOCALES)) {
            return false;
        }
        foreach (self::LOCALES as $l) {
            if (!isset($v[$l]) || !is_string($v[$l]) || trim($v[$l]) === '' || mb_strlen($v[$l]) > self::LIMITS['title']) {
                return false;
            }
        }
        return true;
    }

    private static function isStringList(mixed $v): bool
    {
        return is_array($v) && array_is_list($v) && count($v) <= self::LIMITS['perList'] && array_reduce($v, static fn (bool $ok, mixed $x): bool => $ok && is_string($x), true);
    }

    private static function validPhases(mixed $phases): bool
    {
        if (!is_array($phases) || !array_is_list($phases) || count($phases) < 1 || count($phases) > self::LIMITS['phases']) {
            return false;
        }
        $ids = [];
        foreach ($phases as $p) {
            if (!self::isObj($p) || count($p) !== 2 || !self::isSlug($p['phaseId'] ?? null) || isset($ids[$p['phaseId']]) || !self::isHours($p['workloadHours'] ?? null)) {
                return false;
            }
            $ids[$p['phaseId']] = true;
        }
        return true;
    }

    /**
     * Valida o documento como chega do editor. A ordem dos problemas é a do TypeScript; a lista vazia quer dizer que o
     * documento pode ser publicado.
     *
     * @return list<array{code: string, at: string}>
     */
    public static function validate(mixed $input): array
    {
        if (!self::isObj($input)) {
            return [['code' => 'NOT_AN_OBJECT', 'at' => '']];
        }
        $out = [];
        $add = static function (string $code, string $at) use (&$out): void {
            $out[] = ['code' => $code, 'at' => $at];
        };

        if (!self::isSlug($input['programId'] ?? null)) {
            $add('INVALID_ID', 'programId');
        }
        if (!self::isText($input['title'] ?? null)) {
            $add('INVALID_TITLE', 'title');
        }
        if (!in_array($input['enrollment'] ?? null, self::ENROLLMENT_RULES, true)) {
            $add('INVALID_ENROLLMENT', 'enrollment');
        }

        // O catálogo: as disciplinas do programa, cada uma uma vez (a disciplina ➔ a posição dela).
        $catalog = [];
        $d = $input['disciplines'] ?? null;
        $disciplines = is_array($d) && array_is_list($d) && count($d) >= 1 && count($d) <= self::LIMITS['disciplines'] ? $d : null;
        if ($disciplines === null) {
            $add('INVALID_DISCIPLINES', 'disciplines');
        }
        foreach ($disciplines ?? [] as $i => $disc) {
            $at = "disciplines.{$i}";
            if (!self::isObj($disc)) {
                $add('INVALID_DISCIPLINE', $at);
                continue;
            }
            $courseId = $disc['courseId'] ?? null;
            if (!self::isSlug($courseId)) {
                $add('INVALID_COURSE_ID', "{$at}.courseId");
            } elseif (isset($catalog[$courseId])) {
                $add('DUPLICATE_DISCIPLINE', "{$at}.courseId");
            } else {
                $catalog[$courseId] = $i;
            }
            if (!self::isText($disc['title'] ?? null)) {
                $add('INVALID_TITLE', "{$at}.title");
            }
            if (!self::isHours($disc['workloadHours'] ?? null)) {
                $add('INVALID_WORKLOAD', "{$at}.workloadHours");
            }
            if (array_key_exists('phases', $disc)) {
                if (!self::validPhases($disc['phases'])) {
                    $add('INVALID_PHASES', "{$at}.phases");
                } elseif (self::isHours($disc['workloadHours'] ?? null) && array_sum(array_column($disc['phases'], 'workloadHours')) !== $disc['workloadHours']) {
                    $add('PHASE_HOURS_MISMATCH', "{$at}.phases");
                }
            }
        }

        // Os períodos: cada disciplina do catálogo em um lugar só.
        $periodOf = [];
        $periodIds = [];
        $p = $input['periods'] ?? null;
        $periods = is_array($p) && array_is_list($p) && count($p) >= 1 && count($p) <= self::LIMITS['periods'] ? $p : null;
        if ($periods === null) {
            $add('INVALID_PERIODS', 'periods');
        }
        foreach ($periods ?? [] as $i => $period) {
            $at = "periods.{$i}";
            if (!self::isObj($period)) {
                $add('INVALID_PERIOD', $at);
                continue;
            }
            $id = $period['id'] ?? null;
            if (!self::isSlug($id)) {
                $add('INVALID_PERIOD_ID', "{$at}.id");
            } elseif (isset($periodIds[$id])) {
                $add('DUPLICATE_PERIOD', "{$at}.id");
            } else {
                $periodIds[$id] = true;
            }
            if (!self::isText($period['title'] ?? null)) {
                $add('INVALID_TITLE', "{$at}.title");
            }
            $lists = ['required' => [], 'electives' => []];
            foreach (['required', 'electives'] as $key) {
                $list = $period[$key] ?? null;
                if (!self::isStringList($list)) {
                    $add('INVALID_LIST', "{$at}.{$key}");
                    continue;
                }
                $lists[$key] = $list;
                foreach ($list as $j => $courseId) {
                    if (!isset($catalog[$courseId])) {
                        $add('UNKNOWN_DISCIPLINE', "{$at}.{$key}.{$j}");
                    } elseif (isset($periodOf[$courseId])) {
                        $add('DUPLICATE_DISCIPLINE', "{$at}.{$key}.{$j}");
                    } else {
                        $periodOf[$courseId] = $i;
                    }
                }
            }
            $min = $period['minElectives'] ?? null;
            if (!is_int($min) || $min < 0) {
                $add('INVALID_MIN_ELECTIVES', "{$at}.minElectives");
            } elseif ($min > count($lists['electives'])) {
                $add('MIN_ELECTIVES_TOO_HIGH', "{$at}.minElectives");
            }
            if ($lists['required'] === [] && $lists['electives'] === []) {
                $add('EMPTY_PERIOD', $at);
            }
        }
        if ($periods !== null) {
            foreach ($catalog as $courseId => $i) {
                if (!isset($periodOf[$courseId])) {
                    $add('UNPLACED_DISCIPLINE', "disciplines.{$i}");
                }
            }
        }

        // Os pré-requisitos: de disciplinas conhecidas, sem círculo e sempre de um período anterior.
        if (!array_key_exists('prerequisites', $input) || $input['prerequisites'] === []) {
            return $out;
        }
        $raw = $input['prerequisites'];
        if (!self::isObj($raw)) {
            $add('INVALID_PREREQUISITES', 'prerequisites');
            return $out;
        }
        $graph = [];
        foreach ($raw as $key => $list) {
            if (isset($catalog[$key]) && self::isStringList($list)) {
                $graph[$key] = array_values(array_filter($list, static fn (string $x): bool => isset($catalog[$x])));
            }
        }
        $reaches = static function (string $from, string $to) use ($graph): bool {
            $seen = [];
            $queue = [$from];
            while ($queue !== []) {
                $cur = array_shift($queue);
                if ($cur === $to) {
                    return true;
                }
                if (isset($seen[$cur])) {
                    continue;
                }
                $seen[$cur] = true;
                array_push($queue, ...($graph[$cur] ?? []));
            }
            return false;
        };
        foreach ($raw as $key => $list) {
            $key = (string) $key;
            $at = "prerequisites.{$key}";
            if (!isset($catalog[$key])) {
                $add('UNKNOWN_DISCIPLINE', $at);
                continue;
            }
            if (!self::isStringList($list) || $list === [] || count(array_unique($list)) !== count($list)) {
                $add('INVALID_LIST', $at);
                continue;
            }
            foreach ($list as $j => $req) {
                if (!isset($catalog[$req])) {
                    $add('UNKNOWN_DISCIPLINE', "{$at}.{$j}");
                } elseif ($reaches($req, $key)) {
                    $add('PREREQUISITE_CYCLE', "{$at}.{$j}");
                } elseif (isset($periodOf[$req], $periodOf[$key]) && $periodOf[$req] >= $periodOf[$key]) {
                    $add('PREREQUISITE_NOT_EARLIER', "{$at}.{$j}");
                }
            }
        }
        return $out;
    }

    /** @return array<string, int> */
    private static function hoursOf(array $doc): array
    {
        return array_column($doc['disciplines'], 'workloadHours', 'courseId');
    }

    /** As horas mínimas para concluir: as obrigatórias e, em cada período, as optativas mais curtas até o mínimo. */
    public static function minimumHours(array $doc): int
    {
        $hours = self::hoursOf($doc);
        $sum = 0;
        foreach ($doc['periods'] as $p) {
            foreach ($p['required'] as $c) {
                $sum += $hours[$c] ?? 0;
            }
            $electives = array_map(static fn (string $c): int => $hours[$c] ?? 0, $p['electives']);
            sort($electives);
            $sum += array_sum(array_slice($electives, 0, $p['minElectives']));
        }
        return $sum;
    }

    /**
     * A situação do aluno no programa, a partir das disciplinas que ele concluiu (ids fora do programa não contam).
     *
     * @param list<string> $completed
     */
    public static function status(array $doc, array $completed, bool $enrolled): array
    {
        $done = array_fill_keys($completed, true);
        $hours = self::hoursOf($doc);
        $prerequisites = self::isObj($doc['prerequisites'] ?? []) ? ($doc['prerequisites'] ?? []) : [];
        $disciplines = [];
        $periods = [];
        foreach ($doc['periods'] as $p) {
            foreach (['required' => 'required', 'electives' => 'elective'] as $list => $kind) {
                foreach ($p[$list] as $courseId) {
                    $missing = array_values(array_filter($prerequisites[$courseId] ?? [], static fn (string $r): bool => !isset($done[$r])));
                    $state = isset($done[$courseId]) ? 'done' : (!$enrolled ? 'enroll' : ($missing !== [] ? 'locked' : 'available'));
                    $disciplines[] = ['courseId' => $courseId, 'periodId' => $p['id'], 'kind' => $kind, 'state' => $state, 'missing' => $missing, 'hours' => $hours[$courseId] ?? 0];
                }
            }
            $missingRequired = array_values(array_filter($p['required'], static fn (string $c): bool => !isset($done[$c])));
            $electivesDone = array_values(array_filter($p['electives'], static fn (string $c): bool => isset($done[$c])));
            $counted = min(count($electivesDone), $p['minElectives']);
            $periods[] = ['id' => $p['id'], 'missingRequired' => $missingRequired, 'electivesDone' => $electivesDone, 'electivesCounted' => $counted, 'minElectives' => $p['minElectives'], 'complete' => $missingRequired === [] && $counted === $p['minElectives']];
        }
        $complete = array_reduce($periods, static fn (bool $ok, array $p): bool => $ok && $p['complete'], true);
        $sum = 0;
        foreach ($disciplines as $d) {
            if ($d['state'] === 'done') {
                $sum += $d['hours'];
            }
        }
        return [
            'enrolled' => $enrolled,
            'disciplines' => $disciplines,
            'periods' => $periods,
            'complete' => $complete,
            'certificate' => $enrolled && $complete,
            'hours' => $sum,
            'minimumHours' => self::minimumHours($doc),
        ];
    }
}
