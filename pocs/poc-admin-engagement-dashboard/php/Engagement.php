<?php
declare(strict_types=1);

// As regras do painel de engajamento (US80), iguais às de src/Domain/Engagement.ts: os dois lados rodam os casos de
// cases/. O curso vem como o JSON de src/Content/courses.json; cada aluno é
// ['id', 'name', 'cohortId', 'status', 'lastActivity' => 'AAAA-MM-DD hh:mm:ss' (UTC) | null, 'completed' => list].

final class Engagement
{
    private const DAY = 86400;

    /** O momento em segundos (UTC); fora do formato, null. */
    public static function momentSeconds(?string $m): ?int
    {
        if ($m === null || preg_match('/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/', $m, $p) !== 1) {
            return null;
        }
        return gmmktime((int) $p[4], (int) $p[5], (int) $p[6], (int) $p[2], (int) $p[3], (int) $p[1]);
    }

    /** Ativo nos últimos N dias: a última ação em [agora − N dias, agora]; a ação "no futuro" não conta. */
    public static function isActive(?string $last, string $now, int $days): bool
    {
        $t = self::momentSeconds($last);
        $n = self::momentSeconds($now);
        return $t !== null && $n !== null && $t <= $n && $t >= $n - $days * self::DAY;
    }

    /** As fases concluídas em sequência; a fase sem missão passa. */
    public static function phasesDone(array $course, array $completed): int
    {
        $done = array_flip($completed);
        $k = 0;
        foreach ($course['phases'] as $phase) {
            foreach ($phase['missions'] as $m) {
                if (!isset($done[$m['id']])) {
                    return $k;
                }
            }
            $k++;
        }
        return $k;
    }

    /** O percentual inteiro, para cima a partir de ,5; sem base, 0. */
    public static function percent(int $part, int $whole): int
    {
        return $whole <= 0 ? 0 : (int) floor($part * 100 / $whole + 0.5);
    }

    /** O ponto de parada: a fase em que mais alunos pararam (a maior queda em alunos; no empate, a mais cedo), ou null. */
    public static function stopPoint(array $course, array $enrolled): ?array
    {
        $done = array_map(static fn (array $l): int => self::phasesDone($course, $l['completed']), $enrolled);
        $best = null;
        $bestLost = 0;
        foreach ($course['phases'] as $k => $phase) {
            $reached = count(array_filter($done, static fn (int $d): bool => $d >= $k));
            $completed = count(array_filter($done, static fn (int $d): bool => $d > $k));
            if ($reached - $completed > $bestLost) {
                $bestLost = $reached - $completed;
                $stopped = array_values(array_filter($enrolled, static fn (array $l, int $i): bool => $done[$i] === $k, ARRAY_FILTER_USE_BOTH));
                $best = ['phaseId' => $phase['id'], 'reached' => $reached, 'completed' => $completed, 'dropPercent' => self::percent($reached - $completed, $reached), 'mission' => self::stuckMission($phase, $stopped)];
            }
        }
        return $best;
    }

    private static function stuckMission(array $phase, array $stopped): ?array
    {
        $counts = [];
        foreach ($stopped as $l) {
            $done = array_flip($l['completed']);
            foreach ($phase['missions'] as $m) {
                if (!isset($done[$m['id']])) {
                    $counts[$m['id']] = ($counts[$m['id']] ?? 0) + 1;
                    break;
                }
            }
        }
        $out = null;
        foreach ($phase['missions'] as $m) {
            $n = $counts[$m['id']] ?? 0;
            if ($n > 0 && ($out === null || $n > $out['stuck'])) {
                $out = ['id' => $m['id'], 'stuck' => $n];
            }
        }
        return $out;
    }

    /** O painel de um curso (ou de uma turma), como o report() do TypeScript. */
    public static function report(array $course, array $cohorts, array $learners, string $now, ?int $cohortId = null): array
    {
        $scoped = $cohortId === null ? $learners : array_values(array_filter($learners, static fn (array $l): bool => $l['cohortId'] === $cohortId));
        $enrolled = array_values(array_filter($scoped, static fn (array $l): bool => $l['status'] === 'active'));
        $done = array_map(static fn (array $l): int => self::phasesDone($course, $l['completed']), $enrolled);
        $phases = count($course['phases']);
        $finished = count(array_filter($done, static fn (int $d): bool => $d === $phases));
        $count = static fn (array $list, int $days): int => count(array_filter($list, static fn (array $l): bool => self::isActive($l['lastActivity'], $now, $days)));
        $funnel = [];
        foreach ($course['phases'] as $k => $p) {
            $n = count(array_filter($done, static fn (int $d): bool => $d > $k));
            $funnel[] = ['phaseId' => $p['id'], 'completed' => $n, 'percent' => self::percent($n, count($enrolled))];
        }
        $rows = [];
        foreach ($cohorts as $c) {
            if ($cohortId !== null && $c['id'] !== $cohortId) {
                continue;
            }
            $in = array_values(array_filter($enrolled, static fn (array $l): bool => $l['cohortId'] === $c['id']));
            $d = array_map(static fn (array $l): int => self::phasesDone($course, $l['completed']), $in);
            $byPhase = [];
            for ($k = 0; $k < $phases; $k++) {
                $byPhase[] = count(array_filter($d, static fn (int $x): bool => $x > $k));
            }
            $rows[] = ['cohortId' => $c['id'], 'enrolled' => count($in), 'active7' => $count($in, 7), 'active30' => $count($in, 30), 'completedByPhase' => $byPhase];
        }
        $list = [];
        foreach ($enrolled as $i => $l) {
            $list[] = ['name' => $l['name'], 'phase' => $done[$i] === $phases ? null : $done[$i], 'lastActivity' => $l['lastActivity']];
        }
        usort($list, static function (array $a, array $b): int {
            if ($a['lastActivity'] !== $b['lastActivity']) {
                if ($a['lastActivity'] === null) {
                    return -1;
                }
                if ($b['lastActivity'] === null) {
                    return 1;
                }
                return strcmp($a['lastActivity'], $b['lastActivity']);
            }
            return strcmp($a['name'], $b['name']);
        });
        return [
            'summary' => ['enrolled' => count($enrolled), 'pending' => count(array_filter($scoped, static fn (array $l): bool => $l['status'] === 'pending')), 'active7' => $count($enrolled, 7), 'active30' => $count($enrolled, 30), 'completed' => $finished, 'completedPercent' => self::percent($finished, count($enrolled))],
            'funnel' => $funnel,
            'stop' => self::stopPoint($course, $enrolled),
            'cohorts' => $rows,
            'learners' => $list,
        ];
    }

    /** O que o papel vê de um curso: 'learners' (master e tutor), 'aggregate' (autor) ou 'none'. */
    public static function visibility(array $viewer, string $courseId): string
    {
        if (in_array($viewer['tenantRole'], ['tenant_admin', 'tutor'], true)) {
            return 'learners';
        }
        $role = $viewer['courseRoles'][$courseId] ?? null;
        return $role === 'tutor' ? 'learners' : ($role === 'author' ? 'aggregate' : 'none');
    }

    /** O relatório como o papel pode ver: sem a lista por aluno no 'aggregate'; no 'none', null. */
    public static function forViewer(array $report, string $visibility): ?array
    {
        return $visibility === 'none' ? null : ($visibility === 'aggregate' ? ['learners' => []] + $report : $report);
    }

    public static function csvCell(string|int $value): string
    {
        if (is_int($value)) {
            return (string) $value;
        }
        $safe = preg_match('/^[=+\-@\t\r]/', $value) === 1 ? "'{$value}" : $value;
        return preg_match('/[;"\r\n]/', $safe) === 1 ? '"' . str_replace('"', '""', $safe) . '"' : $safe;
    }

    public static function csv(array $rows): string
    {
        return implode("\r\n", array_map(static fn (array $r): string => implode(';', array_map([self::class, 'csvCell'], $r)), $rows)) . "\r\n";
    }
}
