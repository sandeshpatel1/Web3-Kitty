IF COL_LENGTH('users','kyc_note') IS NULL ALTER TABLE users ADD kyc_note NVARCHAR(200) NULL;
DECLARE @old SYSNAME = (SELECT TOP 1 name FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('users') AND name<>'ck_users_role' AND definition LIKE '%role%');
IF @old IS NOT NULL EXEC('ALTER TABLE users DROP CONSTRAINT ' + @old);
IF NOT EXISTS(SELECT 1 FROM sys.check_constraints WHERE name='ck_users_role') ALTER TABLE users ADD CONSTRAINT ck_users_role CHECK(role IN('member','admin','superadmin'));
IF OBJECT_ID('wallets','U') IS NULL CREATE TABLE wallets(
 id BIGINT IDENTITY PRIMARY KEY, user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id), address CHAR(42) NOT NULL UNIQUE,
 chain_id INT NOT NULL, linked_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF OBJECT_ID('wallet_nonces','U') IS NULL CREATE TABLE wallet_nonces(
 user_id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY REFERENCES users(id), nonce CHAR(32) NOT NULL, expires_at DATETIME2 NOT NULL);
IF OBJECT_ID('crypto_transactions','U') IS NULL CREATE TABLE crypto_transactions(
 id BIGINT IDENTITY PRIMARY KEY, user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id), kitty_id UNIQUEIDENTIFIER NULL REFERENCES kitties(id),
 tx_hash CHAR(66) NOT NULL UNIQUE, chain_id INT NOT NULL, from_address CHAR(42) NULL, to_address CHAR(42) NULL, token_address CHAR(42) NULL,
 amount_units BIGINT NULL, purpose VARCHAR(12) NOT NULL DEFAULT 'test' CHECK(purpose IN('test','contribution','payout')),
 status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK(status IN('pending','confirmed','failed','rejected')), reason NVARCHAR(200) NULL,
 block_number BIGINT NULL, created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), confirmed_at DATETIME2 NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='idx_crypto_user') CREATE INDEX idx_crypto_user ON crypto_transactions(user_id);

IF OBJECT_ID('deposit_claims','U') IS NULL CREATE TABLE deposit_claims(
 id INT IDENTITY PRIMARY KEY, user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
 tx_hash CHAR(66) NOT NULL, chain_id INT NOT NULL, token CHAR(42) NOT NULL,
 treasury CHAR(42) NOT NULL, units BIGINT NOT NULL, sender CHAR(42) NOT NULL,
 created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
 status VARCHAR(10) NOT NULL DEFAULT 'review' CHECK(status IN('review','confirmed','rejected')),
 reviewer UNIQUEIDENTIFIER NULL REFERENCES users(id), reviewed_at DATETIME2 NULL,
 UNIQUE(user_id,tx_hash));

IF OBJECT_ID('binance_orders','U') IS NULL CREATE TABLE binance_orders(
 ref CHAR(32) PRIMARY KEY, user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
 amount DECIMAL(14,2) NOT NULL CHECK(amount>0), checkout VARCHAR(2048) NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'PENDING', created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
 checked_at DATETIME2 NULL, paid_at DATETIME2 NULL);
