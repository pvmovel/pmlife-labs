-- O banco da plataforma (como o da US47): o cadastro das instituições, a auditoria e o limite por IP.
CREATE TABLE tenants (
  id INT UNSIGNED NOT NULL PRIMARY KEY,
  slug VARCHAR(20) NOT NULL,
  name VARCHAR(120) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  db_state VARCHAR(10) NOT NULL DEFAULT 'none',
  UNIQUE KEY uq_tenants_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id INT UNSIGNED NOT NULL,
  actor_id INT UNSIGNED NOT NULL,
  actor_role VARCHAR(20) NOT NULL,
  action VARCHAR(60) NOT NULL,
  detail VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL,
  KEY idx_audit_tenant (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- O limite por IP: o IP nunca é gravado, só o hash dele (LGPD), numa janela de 1 minuto.
CREATE TABLE visit_rate_limit (
  bucket CHAR(64) NOT NULL,
  window_start INT UNSIGNED NOT NULL,
  hits INT UNSIGNED NOT NULL,
  PRIMARY KEY (bucket, window_start)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
