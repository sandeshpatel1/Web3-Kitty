SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT ON;
BEGIN TRAN;

IF OBJECT_ID('platform_state','U') IS NULL
BEGIN
  CREATE TABLE platform_state(
    id INT PRIMARY KEY CHECK(id=1),
    config_version BIGINT NOT NULL DEFAULT 1,
    paused_all BIT NOT NULL DEFAULT 0,
    updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
  INSERT INTO platform_state(id,config_version,paused_all) VALUES(1,1,0);
END;

IF OBJECT_ID('payment_gateways','U') IS NULL
BEGIN
  CREATE TABLE payment_gateways(
    gateway_key VARCHAR(40) PRIMARY KEY,
    adapter_type VARCHAR(24) NOT NULL CHECK(adapter_type IN('evm_erc20','ton_native','binance_pay','solana_spl','lightning','onramp_hosted')),
    display_name NVARCHAR(80) NOT NULL,
    enabled BIT NOT NULL DEFAULT 0,
    is_default BIT NOT NULL DEFAULT 0,
    is_testnet BIT NOT NULL DEFAULT 1,
    chain_id INT NULL,
    token_address VARCHAR(80) NULL,
    token_symbol VARCHAR(16) NOT NULL,
    token_decimals INT NOT NULL DEFAULT 6,
    min_confirmations INT NOT NULL DEFAULT 3,
    active_treasury VARCHAR(120) NULL,
    treasury_version INT NOT NULL DEFAULT 1,
    rate_paise INT NULL,
    kyc_required BIT NOT NULL DEFAULT 0,
    min_units BIGINT NOT NULL DEFAULT 1,
    max_units BIGINT NOT NULL DEFAULT 9000000000000000000,
    rpc_url_enc NVARCHAR(1024) NULL,
    secret_json_enc NVARCHAR(2048) NULL,
    explorer_url VARCHAR(255) NULL,
    sort_order INT NOT NULL DEFAULT 10,
    created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
END;

IF OBJECT_ID('treasury_versions','U') IS NULL
BEGIN
  CREATE TABLE treasury_versions(
    id BIGINT IDENTITY PRIMARY KEY,
    gateway_key VARCHAR(40) NOT NULL REFERENCES payment_gateways(gateway_key),
    version INT NOT NULL,
    address VARCHAR(120) NOT NULL,
    changed_by UNIQUEIDENTIFIER NULL REFERENCES users(id),
    approved_by UNIQUEIDENTIFIER NULL REFERENCES users(id),
    reason NVARCHAR(240) NULL,
    effective_from DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    retired_at DATETIME2 NULL,
    UNIQUE(gateway_key, version)
  );
END;

IF OBJECT_ID('gateway_rotation_requests','U') IS NULL
BEGIN
  CREATE TABLE gateway_rotation_requests(
    id UNIQUEIDENTIFIER PRIMARY KEY DEFAULT NEWID(),
    gateway_key VARCHAR(40) NOT NULL REFERENCES payment_gateways(gateway_key),
    old_treasury VARCHAR(120) NULL,
    new_treasury VARCHAR(120) NOT NULL,
    reason NVARCHAR(240) NOT NULL,
    requested_by UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
    approved_by UNIQUEIDENTIFIER NULL REFERENCES users(id),
    status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK(status IN('pending','executed','cancelled')),
    execute_after DATETIME2 NOT NULL,
    created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    applied_at DATETIME2 NULL
  );
  CREATE INDEX idx_rot_status ON gateway_rotation_requests(status, created_at DESC);
END;

IF OBJECT_ID('admin_security_events','U') IS NULL
BEGIN
  CREATE TABLE admin_security_events(
    id BIGINT IDENTITY PRIMARY KEY,
    actor_id UNIQUEIDENTIFIER NULL REFERENCES users(id),
    action VARCHAR(64) NOT NULL,
    gateway_key VARCHAR(40) NULL,
    before_json NVARCHAR(MAX) NULL,
    after_json NVARCHAR(MAX) NULL,
    ip VARCHAR(64) NULL,
    user_agent NVARCHAR(255) NULL,
    created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
  CREATE INDEX idx_sec_events_created ON admin_security_events(created_at DESC);
END;

IF COL_LENGTH('crypto_transactions','gateway_key') IS NULL
  ALTER TABLE crypto_transactions ADD gateway_key VARCHAR(40) NULL, treasury_version INT NULL;

IF COL_LENGTH('payment_intents','gateway_key') IS NULL
  ALTER TABLE payment_intents ADD gateway_key VARCHAR(40) NULL, treasury_version INT NULL;

COMMIT;
