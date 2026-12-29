-- Spike da US100, o banco de cada INSTITUIÇÃO (um banco por instituição, ADR-017). Toda tabela tem tenant_id.
-- No produto: a réplica people (com o avatar, migration 013) ganha birthdate e status; guardians e retention_policies
-- são novas; os documentos com guarda são os certificados (migration 009) e, com a US89, os pagamentos. Aqui os três
-- tipos ficam numa tabela só, spike_lh_documents, com a coluna type. Sem recursos exclusivos do MySQL 8.
CREATE TABLE IF NOT EXISTS spike_lh_settings (
    tenant_id SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    serves_minors TINYINT(1) NOT NULL,
    regulated TINYINT(1) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- birthdate só na instituição que atende menores (NULL nas outras). status: active ou pending_guardian.
CREATE TABLE IF NOT EXISTS spike_lh_people (
    tenant_id SMALLINT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    display_name VARCHAR(40) NOT NULL,
    avatar VARCHAR(60) NULL,
    birthdate DATE NULL,
    status VARCHAR(16) NOT NULL,
    PRIMARY KEY (tenant_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- O responsável pelo aluno menor: o CPF cifrado (sodium secretbox, a chave no arquivo de ambiente), nunca em claro.
CREATE TABLE IF NOT EXISTS spike_lh_guardians (
    tenant_id SMALLINT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    name VARCHAR(80) NOT NULL,
    cpf_cipher VARCHAR(255) NOT NULL,
    consent_at DATETIME NOT NULL,
    terms_version VARCHAR(20) NOT NULL,
    PRIMARY KEY (tenant_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Os documentos com guarda legal. Na exclusão, cada um é anonimizado na hora (anonymized_at) ou fica com o nome até
-- hold_until (ou para sempre: hold_permanent = 1), com o anon_code guardado para o Cron da guarda trocar o nome depois.
CREATE TABLE IF NOT EXISTS spike_lh_documents (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tenant_id SMALLINT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    type VARCHAR(30) NOT NULL,
    title VARCHAR(120) NOT NULL,
    holder_name VARCHAR(40) NOT NULL,
    issued_at DATETIME NOT NULL,
    anon_code CHAR(5) NULL,
    hold_until DATETIME NULL,
    hold_permanent TINYINT(1) NOT NULL DEFAULT 0,
    anonymized_at DATETIME NULL,
    KEY ix_spike_lh_documents_user (tenant_id, user_id),
    KEY ix_spike_lh_documents_hold (tenant_id, hold_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- O chat: na exclusão, o texto sai (body NULL, removed_at) e o autor aparece como o "Anônimo #XXXXX" da people.
CREATE TABLE IF NOT EXISTS spike_lh_chat (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tenant_id SMALLINT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    body VARCHAR(500) NULL,
    at DATETIME NOT NULL,
    removed_at DATETIME NULL,
    KEY ix_spike_lh_chat_user (tenant_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Os arquivos enviados: na exclusão, a linha sai (no produto, o arquivo fora do webroot também).
CREATE TABLE IF NOT EXISTS spike_lh_files (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tenant_id SMALLINT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    name VARCHAR(160) NOT NULL,
    at DATETIME NOT NULL,
    KEY ix_spike_lh_files_user (tenant_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- O progresso fica, sem o nome (só o user_id, que na plataforma já é do "Anônimo"): as estatísticas da instituição.
CREATE TABLE IF NOT EXISTS spike_lh_progress (
    tenant_id SMALLINT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    mission VARCHAR(40) NOT NULL,
    done_at DATETIME NOT NULL,
    PRIMARY KEY (tenant_id, user_id, mission)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A política de guarda: os anos por tipo (NULL = permanente). Sem linha, vale o padrão das regras.
CREATE TABLE IF NOT EXISTS spike_lh_retention (
    tenant_id SMALLINT UNSIGNED NOT NULL,
    doc_type VARCHAR(30) NOT NULL,
    years SMALLINT UNSIGNED NULL,
    updated_by VARCHAR(40) NOT NULL,
    updated_at DATETIME NOT NULL,
    PRIMARY KEY (tenant_id, doc_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
