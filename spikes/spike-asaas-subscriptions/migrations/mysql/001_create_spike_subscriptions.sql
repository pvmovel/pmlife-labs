-- Os pacotes, as formações e as assinaturas no banco da instituição (US101): toda tabela com tenant_id, o dinheiro em
-- centavos (INT), a chave do gateway cifrada e o CPF só mascarado. O acesso não é guardado: sai das cobranças no dia.
-- Roda no MySQL 5.7 (o da hospedagem) e no 8.4, sem CHECK nem nada do 8. As disciplinas e os planos da oferta ficam em
-- TEXT com JSON (o 5.7 tem o tipo JSON, mas o texto deixa a migração para o PostgreSQL igual).

CREATE TABLE spike_subs_gateway_accounts (
  tenant_id INT UNSIGNED NOT NULL,
  account_id VARCHAR(64) NOT NULL,
  wallet_id VARCHAR(64) NOT NULL,
  api_key_cipher VARCHAR(512) NOT NULL,
  pmlife_wallet_id VARCHAR(64) NOT NULL,
  PRIMARY KEY (tenant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE spike_subs_offers (
  tenant_id INT UNSIGNED NOT NULL,
  id VARCHAR(64) NOT NULL,
  title VARCHAR(120) NOT NULL,
  kind VARCHAR(10) NOT NULL,
  program VARCHAR(64) NULL,
  items_json TEXT NOT NULL,
  plans_json TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE spike_subs_contracts (
  id CHAR(32) NOT NULL,
  tenant_id INT UNSIGNED NOT NULL,
  offer_id VARCHAR(64) NOT NULL,
  period VARCHAR(12) NOT NULL,
  session_key CHAR(32) NOT NULL,
  payer VARCHAR(10) NOT NULL,
  buyer_name VARCHAR(80) NOT NULL,
  buyer_cpf_mask CHAR(14) NOT NULL,
  amount_cents INT UNSIGNED NOT NULL,
  revshare_bp SMALLINT UNSIGNED NOT NULL,
  subscription_id VARCHAR(64) NULL,
  status VARCHAR(10) NOT NULL,
  revoked TINYINT(1) NOT NULL DEFAULT 0,
  cancelled_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_spike_subs_subscription (subscription_id),
  KEY ix_spike_subs_session (tenant_id, session_key),
  KEY ix_spike_subs_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE spike_subs_charges (
  payment_id VARCHAR(64) NOT NULL,
  tenant_id INT UNSIGNED NOT NULL,
  contract_id CHAR(32) NOT NULL,
  due_date DATE NOT NULL,
  state VARCHAR(12) NOT NULL,
  invoice_url VARCHAR(255) NULL,
  net_cents INT UNSIGNED NULL,
  pmlife_cents INT UNSIGNED NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (payment_id),
  KEY ix_spike_subs_charges_contract (tenant_id, contract_id, due_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE spike_subs_events (
  event_id VARCHAR(80) NOT NULL,
  tenant_id INT UNSIGNED NOT NULL,
  reference VARCHAR(64) NOT NULL,
  event VARCHAR(48) NOT NULL,
  received_at DATETIME NOT NULL,
  PRIMARY KEY (event_id),
  KEY ix_spike_subs_events_reference (tenant_id, reference)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
