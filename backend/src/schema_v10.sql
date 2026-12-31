SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT ON;
BEGIN TRAN;

IF OBJECT_ID('open_payment_requests','U') IS NULL
BEGIN
  CREATE TABLE open_payment_requests(
    id CHAR(32) PRIMARY KEY,
    user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
    gateway_key VARCHAR(40) NULL,
    chain_id INT NOT NULL,
    token_address CHAR(42) NOT NULL,
    token_symbol VARCHAR(16) NOT NULL,
    token_decimals INT NOT NULL,
    treasury CHAR(42) NOT NULL,
    treasury_version INT NOT NULL DEFAULT 1,
    base_units BIGINT NOT NULL CHECK(base_units > 0),
    exact_units BIGINT NOT NULL CHECK(exact_units > 0),
    start_block BIGINT NOT NULL DEFAULT 0,
    min_confirmations INT NOT NULL DEFAULT 3,
    status VARCHAR(16) NOT NULL DEFAULT 'awaiting' CHECK(status IN('awaiting','pending','confirmed','expired')),
    tx_hash CHAR(66) NULL,
    from_address CHAR(42) NULL,
    block_number BIGINT NULL,
    confirmations INT NOT NULL DEFAULT 0,
    created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
    expires_at DATETIME2 NOT NULL,
    confirmed_at DATETIME2 NULL
  );
  CREATE UNIQUE INDEX uq_open_req_amount ON open_payment_requests(chain_id, token_address, treasury, exact_units)
    WHERE status IN('awaiting','pending');
  CREATE UNIQUE INDEX uq_open_req_txhash ON open_payment_requests(tx_hash)
    WHERE tx_hash IS NOT NULL;
  CREATE INDEX idx_open_req_user ON open_payment_requests(user_id, created_at DESC);
END;

COMMIT;
