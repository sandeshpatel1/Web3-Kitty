SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT ON;
BEGIN TRAN;
IF OBJECT_ID('payment_intents','U') IS NULL
BEGIN
 CREATE TABLE payment_intents(
 id CHAR(32) PRIMARY KEY, user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
 cycle_id UNIQUEIDENTIFIER NOT NULL REFERENCES cycles(id), paise BIGINT NOT NULL CHECK(paise>0),
 method VARCHAR(10) NOT NULL CHECK(method IN('wallet','binance')),
 asset VARCHAR(16) NOT NULL, rate_paise INT NOT NULL CHECK(rate_paise>0),
 units BIGINT NOT NULL CHECK(units>0), decimals INT NOT NULL,
 chain_id INT NULL, token CHAR(42) NULL, treasury CHAR(42) NULL, sender CHAR(42) NULL,
 tx_hash CHAR(66) NULL, created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
 expires_at DATETIME2 NOT NULL DEFAULT DATEADD(minute,15,SYSUTCDATETIME()),
 status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK(status IN('open','starting','verifying','settled','expired','review','failed')),
 active BIT NOT NULL DEFAULT 1, settled_at DATETIME2 NULL);
END;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('payment_intents') AND name='one_active_checkout')
 CREATE UNIQUE INDEX one_active_checkout ON payment_intents(user_id,cycle_id) WHERE active=1;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('payment_intents') AND name='one_payment_hash')
 CREATE UNIQUE INDEX one_payment_hash ON payment_intents(tx_hash) WHERE tx_hash IS NOT NULL;
COMMIT;