-- 001: a cota e as imagens da biblioteca da PoC da placa (prefixo poc_is_). Idempotente e compatível com o MySQL 5.7
-- (sem CTE, window function, CHECK nem JSON). No PMLife, cada instituição tem o próprio banco; aqui o tenant_id fica
-- na tabela para provar o isolamento num banco de teste só.
CREATE TABLE IF NOT EXISTS poc_is_quota (
    tenant_id INT UNSIGNED NOT NULL PRIMARY KEY,
    quota_bytes BIGINT UNSIGNED NOT NULL,
    used_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS poc_is_images (
    id CHAR(32) NOT NULL PRIMARY KEY,
    tenant_id INT UNSIGNED NOT NULL,
    storage_key CHAR(32) NOT NULL,
    mime VARCHAR(32) NOT NULL,
    size_bytes INT UNSIGNED NOT NULL,
    width SMALLINT UNSIGNED NOT NULL,
    height SMALLINT UNSIGNED NOT NULL,
    sha256 CHAR(64) NOT NULL,
    name VARCHAR(120) NOT NULL,
    origin VARCHAR(8) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY poc_is_images_tenant (tenant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
