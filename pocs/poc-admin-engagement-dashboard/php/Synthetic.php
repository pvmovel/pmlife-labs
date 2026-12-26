<?php
declare(strict_types=1);

// Os dados sintéticos da demo: uma instituição fictícia com 2 cursos e 3 turmas, alunos com nomes inventados e as ações
// espalhadas nos últimos 45 dias, sempre no passado. Determinístico (a mesma semente dá os mesmos dados): o verify
// compara o painel da memória com o do MySQL sobre as mesmas linhas. A queda proposital: no "Análise de dados", muitos
// param na Estatística (na missão "Desvio padrão"); no "Inglês para o trabalho", nas Reuniões ("Resumir decisões").

final class Synthetic
{
    public const TENANT = 1;
    public const STAFF_ID = 900_000;
    private const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fábio', 'Gabi', 'Heitor', 'Iara', 'João', 'Kátia', 'Léo', 'Marina', 'Nuno', 'Olívia', 'Paulo', 'Quézia', 'Rafa', 'Sofia', 'Tiago', 'Úrsula', 'Vítor', 'Wanda', 'Xavier', 'Yara', 'Zeca', 'Bia', 'Caio', 'Duda', 'Enzo'];
    private const LAST = ['Araújo', 'Barros', 'Campos', 'Dias', 'Esteves', 'Farias', 'Gomes', 'Holanda', 'Lima', 'Moura', 'Neves', 'Pires', 'Queiroz', 'Rocha', 'Sales', 'Teles', 'Vale', 'Ximenes', 'Lopes', 'Torres'];
    private const QUIZZES = ['p5', 's5', 'e5', 'y5', 'a3', 'r4', 'm3'];

    private int $seed;

    private function __construct(int $seed)
    {
        $this->seed = $seed;
    }

    /** Um inteiro em [min, max], de um gerador congruente (o mesmo em qualquer PHP). */
    private function rand(int $min, int $max): int
    {
        $this->seed = ($this->seed * 1103515245 + 12345) % 2147483648;
        return $min + intdiv($this->seed, 65536) % ($max - $min + 1);
    }

    public static function name(int $i): string
    {
        // O sobrenome varia com o nome: (11·q + 7·a) mod 20 é único para q < 20 (11 e 20 são primos entre si).
        $n = self::FIRST[$i % 30] . ' ' . self::LAST[(11 * (intdiv($i, 30) % 20) + 7 * ($i % 30)) % 20];
        return $i < 600 ? $n : $n . ' ' . (intdiv($i, 600) + 1);
    }

    /**
     * As linhas das tabelas, com as datas a partir de `now`.
     *
     * @param array{courses: list<array>} $content
     * @return array<string, list<array<string, mixed>>>
     */
    public static function dataset(array $content, string $now, int $dataLearners = 40): array
    {
        $g = new self(20261225);
        $nowS = (int) Engagement::momentSeconds($now);
        $at = static fn (int $secondsAgo): string => gmdate('Y-m-d H:i:s', $nowS - max(0, $secondsAgo));
        $courses = [];
        foreach ($content['courses'] as $c) {
            $courses[$c['id']] = array_merge(...array_map(static fn (array $p): array => array_column($p['missions'], 'id'), $c['phases']));
        }
        $out = ['people' => [], 'cohorts' => [], 'enrollments' => [], 'completions' => [], 'quiz' => [], 'flashcards' => [], 'chat' => []];
        $out['cohorts'] = [
            ['id' => 1, 'course_id' => 'dados', 'slug' => 'turma-a', 'starts_at' => $at(60 * 86400)],
            ['id' => 2, 'course_id' => 'dados', 'slug' => 'turma-b', 'starts_at' => $at(50 * 86400)],
            ['id' => 3, 'course_id' => 'idiomas', 'slug' => 'turma-a', 'starts_at' => $at(55 * 86400)],
        ];
        $first = (int) round($dataLearners * 0.75);
        $plan = [];
        for ($i = 1; $i <= $dataLearners; $i++) {
            $plan[] = [$i, 'dados', $i % 2 === 1 ? 1 : 2];
        }
        for ($j = 1; $j <= 24; $j++) {
            $plan[] = [$first + $j, 'idiomas', $j % 10 === 0 ? null : 3];
        }
        $people = [];
        foreach ($plan as [$id, $course, $cohort]) {
            $people[$id] = true;
            $status = $id % 13 === 7 ? 'pending' : ($id % 29 === 11 ? 'rejected' : 'active');
            $out['enrollments'][] = ['user_id' => $id, 'course_id' => $course, 'status' => $status, 'cohort_id' => $cohort, 'staff' => 0, 'requested_at' => $at(58 * 86400)];
            if ($status !== 'active') {
                continue;
            }
            $missions = $courses[$course];
            $depth = $course === 'dados' ? $g->dataDepth() : $g->languageDepth();
            $r = $g->rand(0, 99);
            $lastAgo = ($r < 30 ? $g->rand(0, 6) : ($r < 55 ? $g->rand(7, 29) : $g->rand(30, 45))) * 86400 + $g->rand(0, 86399);
            $t = $lastAgo;
            for ($k = $depth - 1; $k >= 0; $k--) {
                $m = $missions[$k];
                $out['completions'][] = ['user_id' => $id, 'track_id' => $course, 'quest_id' => $m, 'completed_at' => $at($t)];
                if (in_array($m, self::QUIZZES, true)) {
                    $out['quiz'][] = ['user_id' => $id, 'course_id' => $course, 'quiz_id' => "quiz-{$m}", 'quest_id' => $m, 'started_at' => $at($t + 600)];
                }
                $t += $g->rand(4, 30) * 3600;
            }
            $next = $missions[$depth] ?? null;
            if ($next !== null && in_array($next, self::QUIZZES, true) && $g->rand(0, 99) < 60) {
                $out['quiz'][] = ['user_id' => $id, 'course_id' => $course, 'quiz_id' => "quiz-{$next}", 'quest_id' => $next, 'started_at' => $at($g->rand(0, 5) * 86400 + $g->rand(0, 86399))];
            }
            if ($g->rand(0, 99) < 40) {
                $reviewAgo = $g->rand(0, 12) * 86400 + $g->rand(0, 86399);
                for ($c = 1; $c <= 3; $c++) {
                    $out['flashcards'][] = ['user_id' => $id, 'course_id' => $course, 'card_id' => "card-{$c}", 'box' => $g->rand(1, 5), 'reviewed_at' => ($nowS - $reviewAgo - $c * 60) * 1000 + $g->rand(0, 999)];
                }
            }
            if ($cohort !== null && $g->rand(0, 99) < 25) {
                $out['chat'][] = ['course_id' => $course, 'cohort_id' => $cohort, 'sender_id' => $id, 'created_at' => $at($g->rand(0, 20) * 86400 + $g->rand(0, 86399)) . '.' . str_pad((string) $g->rand(0, 999), 3, '0', STR_PAD_LEFT)];
            }
        }
        foreach (array_keys($people) as $id) {
            // Uma pessoa desligada da instituição (o vínculo desativado) não entra no painel.
            $out['people'][] = ['id' => $id, 'display_name' => self::name($id), 'role' => 'student', 'staff' => 0, 'active' => $id === 3 ? 0 : 1];
        }
        // A equipe matriculada (o tutor que faz as missões para testar) não conta.
        $out['people'][] = ['id' => self::STAFF_ID, 'display_name' => 'Prof. Rui Mendes', 'role' => 'student', 'staff' => 1, 'active' => 1];
        $out['enrollments'][] = ['user_id' => self::STAFF_ID, 'course_id' => 'dados', 'status' => 'active', 'cohort_id' => 1, 'staff' => 1, 'requested_at' => $at(58 * 86400)];
        foreach (array_slice($courses['dados'], 0, 12) as $k => $m) {
            $out['completions'][] = ['user_id' => self::STAFF_ID, 'track_id' => 'dados', 'quest_id' => $m, 'completed_at' => $at((20 - $k) * 3600)];
        }
        return $out;
    }

    /** Quantas missões, em ordem, o aluno do "Análise de dados" (30 missões) concluiu: a maioria para na Estatística. */
    private function dataDepth(): int
    {
        $r = $this->rand(0, 99);
        return match (true) {
            $r < 8 => $this->rand(0, 4),
            $r < 20 => $this->rand(5, 9),
            $r < 35 => 10,
            $r < 70 => 11,
            $r < 82 => $this->rand(15, 19),
            $r < 90 => $this->rand(20, 29),
            default => 30,
        };
    }

    /** O mesmo no "Inglês para o trabalho" (13 missões): a maioria para em "Resumir decisões". */
    private function languageDepth(): int
    {
        $r = $this->rand(0, 99);
        return match (true) {
            $r < 10 => $this->rand(0, 2),
            $r < 25 => $this->rand(3, 4),
            $r < 60 => 5,
            $r < 80 => $this->rand(7, 9),
            default => $this->rand(10, 13),
        };
    }
}
