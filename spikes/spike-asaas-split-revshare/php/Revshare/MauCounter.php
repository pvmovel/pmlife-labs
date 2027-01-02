<?php
declare(strict_types=1);

namespace Spike\Revshare;

use PDO;

/**
 * Conta os alunos ativos no mês de uma instituição, no banco dela: quem fez progresso ou entrou no campus no mês civil
 * (UTC), com matrícula ativa. A equipe e as contas anonimizadas não contam, e cada pessoa conta uma vez (o UNION tira a
 * repetição entre o progresso e a entrada). Só MySQL 5.7: tabela derivada e EXISTS, sem CTE nem window function.
 */
final class MauCounter
{
    public function __construct(private readonly PDO $pdo, private readonly string $database)
    {
        if (preg_match('/^[a-z0-9_]{1,64}$/', $database) !== 1) {
            throw new \InvalidArgumentException('DATABASE_NAME_INVALID');
        }
    }

    /** Os alunos ativos no mês ("AAAA-MM"). */
    public function count(int $tenantId, string $month): int
    {
        $range = Rules::monthRange($month);
        $db = "`{$this->database}`";
        $sql = "SELECT COUNT(*) FROM (
                  SELECT a.person_id FROM (
                    SELECT person_id FROM {$db}.spike_rs_progress WHERE tenant_id = ? AND at >= ? AND at < ?
                    UNION
                    SELECT person_id FROM {$db}.spike_rs_visits WHERE tenant_id = ? AND day >= ? AND day < ?
                  ) a
                  JOIN {$db}.spike_rs_people p ON p.tenant_id = ? AND p.id = a.person_id AND p.staff = 0 AND p.anonymized = 0
                  WHERE EXISTS (SELECT 1 FROM {$db}.spike_rs_enrollments e WHERE e.tenant_id = ? AND e.person_id = a.person_id AND e.status = 'active')
                ) x";
        $st = $this->pdo->prepare($sql);
        $st->execute([$tenantId, "{$range['from']} 00:00:00", "{$range['to']} 00:00:00", $tenantId, $range['from'], $range['to'], $tenantId, $tenantId]);
        return (int) $st->fetchColumn();
    }

    /** Se a pessoa já estuda (uma matrícula ativa): a trava da cota nunca pega quem já estuda. */
    public function isStudent(int $tenantId, int $personId): bool
    {
        $st = $this->pdo->prepare("SELECT 1 FROM `{$this->database}`.spike_rs_enrollments WHERE tenant_id = ? AND person_id = ? AND status = 'active' LIMIT 1");
        $st->execute([$tenantId, $personId]);
        return $st->fetchColumn() !== false;
    }

    /**
     * A matrícula nova, se a cota deixa: com a trava, MAU_QUOTA_REACHED e nada gravado. Quem já estuda entra sempre.
     * A contagem e a gravação ficam na mesma transação, com a linha da pessoa travada (FOR UPDATE).
     */
    public function enroll(int $tenantId, int $personId, string $course, string $month, ?int $quota): ?string
    {
        $this->pdo->beginTransaction();
        try {
            $lock = $this->pdo->prepare("SELECT id FROM `{$this->database}`.spike_rs_people WHERE tenant_id = ? AND id = ? FOR UPDATE");
            $lock->execute([$tenantId, $personId]);
            if ($lock->fetchColumn() === false) {
                $this->pdo->rollBack();
                return 'PERSON_NOT_FOUND';
            }
            $problem = Rules::enrollProblem($this->count($tenantId, $month), $quota, $this->isStudent($tenantId, $personId));
            if ($problem === null) {
                $this->pdo->prepare("INSERT INTO `{$this->database}`.spike_rs_enrollments (tenant_id, person_id, course, status) VALUES (?, ?, ?, 'active') ON DUPLICATE KEY UPDATE status = 'active'")->execute([$tenantId, $personId, $course]);
            }
            $this->pdo->commit();
            return $problem;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
