-- Spike da US100, o banco da PLATAFORMA: as contas, as sessões, as instituições de cada conta e o diário da exclusão.
-- No produto são as tabelas users, sessions e memberships (migration 004) e duas novas: account_deletions e
-- account_deletion_steps. Sem FK para os bancos das instituições (ADR-017): o diário guarda o passo de cada banco.
-- Sem recursos exclusivos do MySQL 8 (a hospedagem é 5.7).
CREATE TABLE IF NOT EXISTS spike_lh_users (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(254) NOT NULL,
    display_name VARCHAR(40) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    status VARCHAR(10) NOT NULL,
    terms_version VARCHAR(20) NOT NULL,
    created_at DATETIME NOT NULL,
    UNIQUE KEY uq_spike_lh_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS spike_lh_sessions (
    id CHAR(64) NOT NULL PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    created_at DATETIME NOT NULL,
    KEY ix_spike_lh_sessions_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS spike_lh_memberships (
    user_id INT UNSIGNED NOT NULL,
    tenant_id SMALLINT UNSIGNED NOT NULL,
    PRIMARY KEY (user_id, tenant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- O pedido de exclusão: um por conta. state: pending (na carência), cancelled (entrou de novo), running (o Cron pegou;
-- claimed_at diz quando, e um Cron que parou é retomado 10 min depois) e done. anon_code é sorteado quando o Cron
-- pega o pedido, e é o mesmo em todos os bancos.
CREATE TABLE IF NOT EXISTS spike_lh_deletions (
    user_id INT UNSIGNED NOT NULL PRIMARY KEY,
    requested_at DATETIME NOT NULL,
    scheduled_for DATETIME NOT NULL,
    state VARCHAR(10) NOT NULL,
    anon_code CHAR(5) NULL,
    claimed_at DATETIME NULL,
    done_at DATETIME NULL,
    KEY ix_spike_lh_deletions_due (state, scheduled_for)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- O diário: o banco de cada instituição já tratado. A retomada pula o que está aqui.
CREATE TABLE IF NOT EXISTS spike_lh_deletion_steps (
    user_id INT UNSIGNED NOT NULL,
    tenant_id SMALLINT UNSIGNED NOT NULL,
    done_at DATETIME NOT NULL,
    PRIMARY KEY (user_id, tenant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
