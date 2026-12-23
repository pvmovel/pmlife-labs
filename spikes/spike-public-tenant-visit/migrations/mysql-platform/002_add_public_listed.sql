-- US119: a instituição pública na plataforma PMLife. Desligada por padrão: nada muda para quem já existe.
-- Um ALTER simples, sem nada do MySQL 8 (roda no 5.7 da hospedagem).
ALTER TABLE tenants
  ADD COLUMN public_listed TINYINT(1) NOT NULL DEFAULT 0 AFTER active,
  ADD KEY idx_tenants_public (public_listed, active, db_state);
