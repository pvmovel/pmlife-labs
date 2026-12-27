<?php
declare(strict_types=1);

// O servidor do programa: a matrícula no programa (que libera as disciplinas dele), a missão recusada pelo pré-requisito
// e os certificados (o de cada disciplina e o do programa), cada um emitido uma vez só. Onde fica guardado é o
// ProgramStore: o MySQL é a técnica do produto (o verify e o CI a provam no 5.7); a sessão do PHP é a demo pública do labs.

require_once __DIR__ . '/Program.php';

interface ProgramStore
{
    /** 'active', 'pending' ou null (sem matrícula). */
    public function enrollment(int $userId, string $programId): ?string;

    public function enroll(int $userId, string $programId, string $status): void;

    /** @return array<string, list<string>> as missões concluídas, por disciplina */
    public function missions(int $userId): array;

    /** Idempotente: a missão concluída duas vezes conta uma. */
    public function complete(int $userId, string $courseId, string $missionId, string $at): void;

    /** @return list<array{kind: string, subjectId: string, hours: int, disciplines: list<string>, code: string, issuedAt: string}> */
    public function certificates(int $userId): array;

    /** Grava o certificado se ainda não existe; false se outro pedido gravou antes (a chave única decide). */
    public function issue(int $userId, string $kind, string $subjectId, int $hours, array $disciplines, string $code, string $at): bool;
}

final class MysqlProgramStore implements ProgramStore
{
    public function __construct(private readonly PDO $pdo, private readonly int $tenantId)
    {
    }

    public function enrollment(int $userId, string $programId): ?string
    {
        $st = $this->pdo->prepare('SELECT status FROM poc_program_enrollments WHERE tenant_id = ? AND user_id = ? AND program_id = ?');
        $st->execute([$this->tenantId, $userId, $programId]);
        $s = $st->fetchColumn();
        return $s === false ? null : (string) $s;
    }

    public function enroll(int $userId, string $programId, string $status): void
    {
        // A matrícula ativa nunca volta a pendente.
        $st = $this->pdo->prepare("INSERT INTO poc_program_enrollments (tenant_id, user_id, program_id, status, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
            ON DUPLICATE KEY UPDATE status = IF(status = 'active', 'active', VALUES(status))");
        $st->execute([$this->tenantId, $userId, $programId, $status]);
    }

    public function missions(int $userId): array
    {
        $st = $this->pdo->prepare('SELECT course_id, mission_id FROM poc_program_completions WHERE tenant_id = ? AND user_id = ? ORDER BY completed_at, course_id, mission_id');
        $st->execute([$this->tenantId, $userId]);
        $out = [];
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $out[$r['course_id']][] = $r['mission_id'];
        }
        return $out;
    }

    public function complete(int $userId, string $courseId, string $missionId, string $at): void
    {
        $st = $this->pdo->prepare('INSERT IGNORE INTO poc_program_completions (tenant_id, user_id, course_id, mission_id, completed_at) VALUES (?, ?, ?, ?, ?)');
        $st->execute([$this->tenantId, $userId, $courseId, $missionId, $at]);
    }

    public function certificates(int $userId): array
    {
        $st = $this->pdo->prepare('SELECT kind, subject_id, hours, disciplines, code, issued_at FROM poc_program_certificates WHERE tenant_id = ? AND user_id = ? ORDER BY id');
        $st->execute([$this->tenantId, $userId]);
        return array_map(static fn (array $r): array => [
            'kind' => $r['kind'], 'subjectId' => $r['subject_id'], 'hours' => (int) $r['hours'],
            'disciplines' => json_decode($r['disciplines'], true, 4, JSON_THROW_ON_ERROR), 'code' => $r['code'], 'issuedAt' => $r['issued_at'],
        ], $st->fetchAll(PDO::FETCH_ASSOC));
    }

    public function issue(int $userId, string $kind, string $subjectId, int $hours, array $disciplines, string $code, string $at): bool
    {
        $st = $this->pdo->prepare('INSERT IGNORE INTO poc_program_certificates (tenant_id, user_id, kind, subject_id, hours, disciplines, code, issued_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        $st->execute([$this->tenantId, $userId, $kind, $subjectId, $hours, json_encode(array_values($disciplines), JSON_THROW_ON_ERROR), $code, $at]);
        return $st->rowCount() === 1;
    }
}

/** A demo pública: cada visitante tem os alunos dele na sessão do PHP, e nada fica no banco. */
final class SessionProgramStore implements ProgramStore
{
    /** @param array $data a sessão, por referência */
    public function __construct(private array &$data)
    {
        $this->data += ['enrollments' => [], 'missions' => [], 'certificates' => []];
    }

    public function enrollment(int $userId, string $programId): ?string
    {
        return $this->data['enrollments']["{$userId}:{$programId}"] ?? null;
    }

    public function enroll(int $userId, string $programId, string $status): void
    {
        $key = "{$userId}:{$programId}";
        if (($this->data['enrollments'][$key] ?? null) !== 'active') {
            $this->data['enrollments'][$key] = $status;
        }
    }

    public function missions(int $userId): array
    {
        return $this->data['missions'][$userId] ?? [];
    }

    public function complete(int $userId, string $courseId, string $missionId, string $at): void
    {
        $list = $this->data['missions'][$userId][$courseId] ?? [];
        if (!in_array($missionId, $list, true)) {
            $this->data['missions'][$userId][$courseId] = [...$list, $missionId];
        }
    }

    public function certificates(int $userId): array
    {
        return array_values($this->data['certificates'][$userId] ?? []);
    }

    public function issue(int $userId, string $kind, string $subjectId, int $hours, array $disciplines, string $code, string $at): bool
    {
        $key = "{$kind}:{$subjectId}";
        if (isset($this->data['certificates'][$userId][$key])) {
            return false;
        }
        $this->data['certificates'][$userId][$key] = ['kind' => $kind, 'subjectId' => $subjectId, 'hours' => $hours, 'disciplines' => array_values($disciplines), 'code' => $code, 'issuedAt' => $at];
        return true;
    }
}

final class ProgramService
{
    /**
     * @param array $program o documento do programa (válido)
     * @param array<string, list<string>> $missions as missões de cada disciplina
     * @param string|null $code o código de matrícula, na regra 'code'
     * @param Closure(): string $clock o instante (UTC, 'Y-m-d H:i:s')
     */
    public function __construct(
        private readonly ProgramStore $store,
        private readonly array $program,
        private readonly array $missions,
        private readonly ?string $code,
        private readonly Closure $clock,
    ) {
    }

    /** As disciplinas concluídas: as que têm todas as missões feitas. */
    private function completed(array $done): array
    {
        $out = [];
        foreach ($this->missions as $courseId => $list) {
            if ($list !== [] && array_diff($list, $done[$courseId] ?? []) === []) {
                $out[] = $courseId;
            }
        }
        return $out;
    }

    /** O que a tela recebe: a matrícula, as missões (vazias, o endpoint as manda como {}), as disciplinas concluídas e os certificados. */
    public function state(int $userId, string $persona): array
    {
        $missions = $this->store->missions($userId);
        return [
            'persona' => $persona,
            'enrollment' => $this->store->enrollment($userId, $this->program['programId']),
            'missions' => $missions,
            'completed' => $this->completed($missions),
            'certificates' => $this->store->certificates($userId),
        ];
    }

    /** @return array{0: int, 1: array} */
    public function enroll(int $userId, string $persona, ?string $code = null): array
    {
        $rule = $this->program['enrollment'];
        if ($rule === 'code' && ($this->code === null || !is_string($code) || !hash_equals($this->code, $code))) {
            return [422, ['error' => ['code' => 'INVALID_CODE']]];
        }
        $this->store->enroll($userId, $this->program['programId'], $rule === 'approval' ? 'pending' : 'active');
        return [200, ['data' => $this->state($userId, $persona)]];
    }

    /** @return array{0: int, 1: array} */
    public function mission(int $userId, string $persona, mixed $courseId, mixed $missionId): array
    {
        if (!is_string($courseId) || !isset($this->missions[$courseId])) {
            return [404, ['error' => ['code' => 'DISCIPLINE_NOT_FOUND']]];
        }
        if (!is_string($missionId) || !in_array($missionId, $this->missions[$courseId], true)) {
            return [404, ['error' => ['code' => 'MISSION_NOT_FOUND']]];
        }
        if ($this->store->enrollment($userId, $this->program['programId']) !== 'active') {
            return [403, ['error' => ['code' => 'NOT_ENROLLED']]];
        }
        $done = $this->store->missions($userId);
        $status = Program::status($this->program, $this->completed($done), true);
        $discipline = array_values(array_filter($status['disciplines'], static fn (array $d): bool => $d['courseId'] === $courseId))[0];
        if ($discipline['state'] === 'locked') {
            return [403, ['error' => ['code' => 'PREREQUISITE_MISSING', 'missing' => $discipline['missing']]]];
        }
        $now = ($this->clock)();
        $this->store->complete($userId, $courseId, $missionId, $now);
        $this->certify($userId);
        return [200, ['data' => $this->state($userId, $persona)]];
    }

    /**
     * Emite o que falta: o certificado de cada disciplina concluída e, com o programa concluído, o do programa, com as
     * horas e a lista das disciplinas. Dois pedidos ao mesmo tempo gravam um só (a chave única), e os dois leem o mesmo.
     */
    public function certify(int $userId): void
    {
        $completed = $this->completed($this->store->missions($userId));
        $issued = [];
        foreach ($this->store->certificates($userId) as $c) {
            $issued["{$c['kind']}:{$c['subjectId']}"] = true;
        }
        $status = Program::status($this->program, $completed, $this->store->enrollment($userId, $this->program['programId']) === 'active');
        $now = ($this->clock)();
        foreach ($status['disciplines'] as $d) {
            if ($d['state'] === 'done' && !isset($issued["discipline:{$d['courseId']}"])) {
                $this->store->issue($userId, 'discipline', $d['courseId'], $d['hours'], [$d['courseId']], self::code(), $now);
            }
        }
        if ($status['certificate'] && !isset($issued["program:{$this->program['programId']}"])) {
            $done = array_column(array_filter($status['disciplines'], static fn (array $d): bool => $d['state'] === 'done'), 'courseId');
            $this->store->issue($userId, 'program', $this->program['programId'], $status['hours'], $done, self::code(), $now);
        }
    }

    /** O código de verificação: 12 caracteres hexadecimais, aleatórios. */
    public static function code(): string
    {
        return strtoupper(bin2hex(random_bytes(6)));
    }
}
