-- PoC da US80: o painel de engajamento lê só o que o banco da instituição já guarda. Estas tabelas repetem as colunas e
-- os ÍNDICES das tabelas do produto (as migrations da instituição 001, 002, 003, 008, 010 e 014), com o prefixo da demo
-- e só as colunas que o painel lê ou que os índices pedem. Nenhuma coluna nem índice novo: o desempenho medido aqui é o
-- do produto. Sem recursos exclusivos do MySQL 8 (a hospedagem é 5.7). Idempotente: CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS poc_engagement_people (
    id INT UNSIGNED NOT NULL PRIMARY KEY,
    display_name VARCHAR(40) NOT NULL,
    role VARCHAR(20) NOT NULL,
    staff TINYINT(1) NOT NULL DEFAULT 0,
    active TINYINT(1) NOT NULL DEFAULT 1,
    updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_engagement_cohorts (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tenant_id INT UNSIGNED NOT NULL,
    course_id VARCHAR(40) NOT NULL,
    slug VARCHAR(20) NOT NULL,
    starts_at DATETIME NOT NULL,
    ends_at DATETIME NULL,
    capacity TINYINT UNSIGNED NOT NULL DEFAULT 12,
    UNIQUE KEY uq_poc_engagement_cohorts (tenant_id, course_id, slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_engagement_enrollments (
    tenant_id INT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    course_id VARCHAR(40) NOT NULL,
    status VARCHAR(10) NOT NULL,
    cohort_id INT UNSIGNED NULL,
    staff TINYINT(1) NOT NULL DEFAULT 0,
    requested_at DATETIME NOT NULL,
    decided_at DATETIME NULL,
    PRIMARY KEY (tenant_id, user_id, course_id),
    KEY idx_poc_engagement_enrollments_course (tenant_id, course_id, status),
    KEY idx_poc_engagement_enrollments_cohort (cohort_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_engagement_quest_completions (
    user_id INT UNSIGNED NOT NULL,
    track_id VARCHAR(40) NOT NULL,
    quest_id VARCHAR(40) NOT NULL,
    course_version INT UNSIGNED NOT NULL DEFAULT 1,
    completed_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL,
    PRIMARY KEY (user_id, track_id, quest_id),
    KEY idx_poc_engagement_qc_track (track_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_engagement_quiz_attempts (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    course_id VARCHAR(40) NOT NULL,
    quiz_id VARCHAR(40) NOT NULL,
    quest_id VARCHAR(40) NOT NULL,
    started_at DATETIME NOT NULL,
    submitted_at DATETIME NULL DEFAULT NULL,
    KEY idx_poc_engagement_quiz_learner (user_id, course_id, quiz_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_engagement_flashcard_states (
    user_id INT UNSIGNED NOT NULL,
    course_id VARCHAR(40) NOT NULL,
    card_id VARCHAR(40) NOT NULL,
    box TINYINT UNSIGNED NOT NULL,
    reviewed_at BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (user_id, course_id, card_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_engagement_chat_messages (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    course_id VARCHAR(40) NOT NULL,
    cohort_id INT UNSIGNED NOT NULL,
    channel VARCHAR(8) NOT NULL,
    sender_id INT UNSIGNED NOT NULL,
    body VARCHAR(500) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    KEY idx_poc_engagement_chat_cohort (cohort_id, id),
    KEY idx_poc_engagement_chat_sender (sender_id, created_at),
    KEY idx_poc_engagement_chat_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Só da demo: quando os dados sintéticos foram gerados (a demo gera de novo a cada dia, com as datas de hoje).
CREATE TABLE IF NOT EXISTS poc_engagement_meta (
    id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    seeded_at DATETIME NOT NULL,
    learners INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
