-- A venda avulsa no banco da instituição (US89): toda tabela com tenant_id, o dinheiro em centavos (INT), a chave do
-- gateway cifrada e o CPF só mascarado. Roda no MySQL 5.7 (o da hospedagem) e no 8.4, sem CHECK nem nada do 8.

CREATE TABLE spike_sales_gateway_accounts (
  tenant_id INT UNSIGNED NOT NULL,
  account_id VARCHAR(64) NOT NULL,
  wallet_id VARCHAR(64) NOT NULL,
  api_key_cipher VARCHAR(512) NOT NULL,
  pmlife_wallet_id VARCHAR(64) NOT NULL,
  PRIMARY KEY (tenant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE spike_sales_offers (
  tenant_id INT UNSIGNED NOT NULL,
  id VARCHAR(64) NOT NULL,
  title VARCHAR(120) NOT NULL,
  item VARCHAR(64) NOT NULL,
  full_cents INT UNSIGNED NOT NULL,
  current_cents INT UNSIGNED NOT NULL,
  floor_cents INT UNSIGNED NOT NULL,
  access_days SMALLINT UNSIGNED NULL,
  PRIMARY KEY (tenant_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE spike_sales_purchases (
  id CHAR(32) NOT NULL,
  tenant_id INT UNSIGNED NOT NULL,
  offer_id VARCHAR(64) NOT NULL,
  session_key CHAR(32) NOT NULL,
  payer VARCHAR(10) NOT NULL,
  buyer_name VARCHAR(80) NOT NULL,
  buyer_cpf_mask CHAR(14) NOT NULL,
  amount_cents INT UNSIGNED NOT NULL,
  revshare_bp SMALLINT UNSIGNED NOT NULL,
  state VARCHAR(12) NOT NULL,
  payment_id VARCHAR(64) NULL,
  invoice_url VARCHAR(255) NULL,
  access_until DATETIME NULL,
  revoke_certificate TINYINT(1) NOT NULL DEFAULT 0,
  net_cents INT UNSIGNED NULL,
  pmlife_cents INT UNSIGNED NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_spike_sales_payment (payment_id),
  KEY ix_spike_sales_session (tenant_id, session_key),
  KEY ix_spike_sales_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE spike_sales_events (
  event_id VARCHAR(80) NOT NULL,
  tenant_id INT UNSIGNED NOT NULL,
  payment_id VARCHAR(64) NOT NULL,
  event VARCHAR(48) NOT NULL,
  received_at DATETIME NOT NULL,
  PRIMARY KEY (event_id),
  KEY ix_spike_sales_events_payment (tenant_id, payment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
