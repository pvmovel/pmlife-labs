-- Spike da US98: a revogação do certificado. A tabela da demo repete a dos certificados do produto (US45) e ganha as
-- duas colunas novas que a migration da instituição vai acrescentar: revoked_at (quando, em UTC; NULL = vale) e
-- revoked_reason (o motivo, só para o admin). No produto, cada instituição tem o próprio banco, e a coluna tenant_id
-- marca a instituição, como em toda tabela do banco dela. Sem recursos exclusivos do MySQL 8 (a hospedagem é 5.7).
CREATE TABLE IF NOT EXISTS spike_revocable_certificates (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code CHAR(20) NOT NULL,
    tenant_id SMALLINT UNSIGNED NOT NULL,
    student_name VARCHAR(40) NOT NULL,
    course_id VARCHAR(40) NOT NULL,
    course_title VARCHAR(120) NOT NULL,
    institution_name VARCHAR(80) NOT NULL,
    completed_on DATE NOT NULL,
    issued_at DATETIME NOT NULL,
    salt CHAR(32) NOT NULL,
    identity_hash CHAR(64) NOT NULL,
    revoked_at DATETIME NULL,
    revoked_reason VARCHAR(20) NULL,
    UNIQUE KEY uq_spike_revocable_code (code),
    KEY ix_spike_revocable_tenant (tenant_id, issued_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A auditoria: cada revogação e cada desfazer, com o motivo, a nota, quem fez e quando. Desfazer não apaga nada: o
-- histórico fica. A nota só aparece aqui (decisão do Pablo, 2026-12-25).
CREATE TABLE IF NOT EXISTS spike_revocation_audit (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tenant_id SMALLINT UNSIGNED NOT NULL,
    certificate_id INT UNSIGNED NOT NULL,
    action VARCHAR(10) NOT NULL,
    reason VARCHAR(20) NULL,
    note VARCHAR(1200) NULL,
    actor VARCHAR(40) NOT NULL,
    at DATETIME NOT NULL,
    KEY ix_spike_revocation_audit_cert (certificate_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
