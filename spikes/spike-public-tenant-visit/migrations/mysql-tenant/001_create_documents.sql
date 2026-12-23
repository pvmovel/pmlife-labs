-- O banco de cada instituição (ADR-017): os documentos publicados, os rascunhos, os vínculos com os cursos da
-- plataforma e, só para provar que nada vaza, as pessoas e o progresso.
CREATE TABLE course_documents (
  kind VARCHAR(16) NOT NULL,
  slug VARCHAR(64) NOT NULL,
  version INT UNSIGNED NOT NULL,
  content MEDIUMTEXT NOT NULL,
  sha256 CHAR(64) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (kind, slug, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE course_document_drafts (
  kind VARCHAR(16) NOT NULL,
  slug VARCHAR(64) NOT NULL,
  content MEDIUMTEXT NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (kind, slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE course_links (
  course_id VARCHAR(64) NOT NULL PRIMARY KEY,
  adopted_version INT UNSIGNED NOT NULL,
  overlay_version INT UNSIGNED NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE people (
  id INT UNSIGNED NOT NULL PRIMARY KEY,
  tenant_id INT UNSIGNED NOT NULL,
  email VARCHAR(190) NOT NULL,
  display_name VARCHAR(120) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE quest_completions (
  tenant_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  quest_id VARCHAR(64) NOT NULL,
  completed_at DATETIME NOT NULL,
  PRIMARY KEY (tenant_id, user_id, quest_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
