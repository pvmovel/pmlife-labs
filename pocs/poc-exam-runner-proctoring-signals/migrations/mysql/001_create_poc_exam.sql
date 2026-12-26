-- O simulado (US99) no MySQL 5.7 da hospedagem: sem CTE, sem window function e sem JSON nativo. No produto, as colunas
-- de poc_exam_attempts entram em quiz_attempts e a tabela de respostas vira quiz_attempt_answers (a migration 017 da
-- instituição). Idempotente: o verify e o CI a aplicam a cada execução.
--
-- poc_exam_attempts: o relógio do servidor (o início, as pausas, a questão atual e desde quando ela conta), o envio (o
--   do aluno ou o automático, no prazo), o aparelho ativo e os sinais (as saídas da aba, as trocas, as respostas
--   atrasadas e os IPs, só em hash). A `version` faz a gravação condicional: dois pedidos ao mesmo tempo não gravam os
--   dois, e o envio automático acontece uma vez só.
-- poc_exam_answers: uma linha por questão sorteada, na ordem da prova, com a resposta (JSON em TEXT), o tempo gasto, a
--   marcação de dúvida e por que fechou (o tempo dela ou a saída sem poder voltar).
CREATE TABLE IF NOT EXISTS poc_exam_people (
    id INT UNSIGNED NOT NULL PRIMARY KEY,
    display_name VARCHAR(80) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_exam_attempts (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tenant_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    quiz_id VARCHAR(40) NOT NULL,
    seed INT UNSIGNED NOT NULL,
    version INT UNSIGNED NOT NULL DEFAULT 1,
    started_at DATETIME NOT NULL,
    paused_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    pause_started_at DATETIME NULL DEFAULT NULL,
    pauses TINYINT UNSIGNED NOT NULL DEFAULT 0,
    current_index SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    current_since DATETIME NULL DEFAULT NULL,
    submitted_at DATETIME NULL DEFAULT NULL,
    auto_submitted TINYINT(1) NOT NULL DEFAULT 0,
    score TINYINT UNSIGNED NULL DEFAULT NULL,
    passed TINYINT(1) NULL DEFAULT NULL,
    device_hash CHAR(32) NOT NULL,
    takeovers SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    tab_exits SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    late_answers SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    ip_hashes VARCHAR(170) NOT NULL DEFAULT '',
    KEY idx_poc_exam_learner (tenant_id, user_id, quiz_id),
    KEY idx_poc_exam_quiz (tenant_id, quiz_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_exam_answers (
    attempt_id INT UNSIGNED NOT NULL,
    question_id VARCHAR(40) NOT NULL,
    position SMALLINT UNSIGNED NOT NULL,
    spent_seconds INT UNSIGNED NOT NULL DEFAULT 0,
    answer TEXT NULL,
    answered_at DATETIME NULL DEFAULT NULL,
    flagged TINYINT(1) NOT NULL DEFAULT 0,
    closed_by VARCHAR(4) NULL DEFAULT NULL,
    PRIMARY KEY (attempt_id, question_id),
    KEY idx_poc_exam_answers_order (attempt_id, position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
