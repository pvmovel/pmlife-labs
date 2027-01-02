-- US103 (spike): o que a contagem dos alunos ativos no mês lê no banco de cada instituição. No PMLife, são as tabelas
-- que já existem (as pessoas, as matrículas, o progresso e a entrada no campus); aqui, uma versão mínima delas.
-- Toda tabela nasce com tenant_id, como no banco da instituição. Só MySQL 5.7 (sem CTE, window function nem CHECK).
-- Roda de novo sem erro (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS spike_rs_people (
  tenant_id INT UNSIGNED NOT NULL,
  id INT UNSIGNED NOT NULL,
  staff TINYINT(1) NOT NULL DEFAULT 0,
  anonymized TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS spike_rs_enrollments (
  tenant_id INT UNSIGNED NOT NULL,
  person_id INT UNSIGNED NOT NULL,
  course VARCHAR(64) NOT NULL,
  status ENUM('active', 'pending', 'ended') NOT NULL,
  PRIMARY KEY (tenant_id, person_id, course),
  KEY idx_rs_enroll_status (tenant_id, status, person_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- O progresso: cada missão, quiz ou flashcard feito, com o instante em UTC.
CREATE TABLE IF NOT EXISTS spike_rs_progress (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id INT UNSIGNED NOT NULL,
  person_id INT UNSIGNED NOT NULL,
  at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_rs_progress_month (tenant_id, at, person_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- A entrada no campus: uma linha por pessoa e por dia (o INSERT IGNORE da entrada repetida não cresce a tabela).
CREATE TABLE IF NOT EXISTS spike_rs_visits (
  tenant_id INT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  person_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (tenant_id, day, person_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
