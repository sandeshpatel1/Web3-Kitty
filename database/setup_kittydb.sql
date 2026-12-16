/* Circle: full setup for a fresh database. Run once in SSMS (Windows Authentication). Safe to re-run. */
IF DB_ID(N'KittyDb') IS NULL CREATE DATABASE KittyDb;
GO
USE KittyDb;
GO
IF OBJECT_ID('users','U') IS NULL CREATE TABLE users(
 id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY DEFAULT NEWID(), name NVARCHAR(80) NOT NULL, email NVARCHAR(255) NOT NULL UNIQUE, phone VARCHAR(10) NOT NULL UNIQUE, dob DATE NOT NULL,
 password_hash NVARCHAR(255) NOT NULL, role VARCHAR(10) NOT NULL DEFAULT 'member' CHECK(role IN('member','admin')),
 kyc_status VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK(kyc_status IN('pending','verified','rejected')),
 failed_attempts INT NOT NULL DEFAULT 0, locked_until DATETIME2 NULL, created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF OBJECT_ID('password_resets','U') IS NULL CREATE TABLE password_resets(
 id BIGINT IDENTITY PRIMARY KEY, user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id), token_hash CHAR(64) NOT NULL UNIQUE,
 expires_at DATETIME2 NOT NULL, used BIT NOT NULL DEFAULT 0);
IF OBJECT_ID('kitties','U') IS NULL CREATE TABLE kitties(
 id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY DEFAULT NEWID(), name NVARCHAR(60) NOT NULL, created_by UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
 contribution_paise BIGINT NOT NULL CHECK(contribution_paise>0), frequency VARCHAR(10) NOT NULL CHECK(frequency IN('monthly','quarterly','yearly')),
 max_members INT NOT NULL CHECK(max_members>=2), max_discount_pct INT NOT NULL DEFAULT 30,
 status VARCHAR(10) NOT NULL DEFAULT 'open' CHECK(status IN('open','active','completed','cancelled')), created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF OBJECT_ID('kitty_members','U') IS NULL CREATE TABLE kitty_members(
 kitty_id UNIQUEIDENTIFIER NOT NULL REFERENCES kitties(id), user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id), has_won BIT NOT NULL DEFAULT 0,
 joined_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), PRIMARY KEY(kitty_id,user_id));
IF OBJECT_ID('cycles','U') IS NULL CREATE TABLE cycles(
 id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY DEFAULT NEWID(), kitty_id UNIQUEIDENTIFIER NOT NULL REFERENCES kitties(id), cycle_no INT NOT NULL, due_date DATE NOT NULL,
 status VARCHAR(12) NOT NULL DEFAULT 'collecting', winner_id UNIQUEIDENTIFIER NULL REFERENCES users(id), winning_discount_pct INT NULL, payout_paise BIGINT NULL, UNIQUE(kitty_id,cycle_no));
IF OBJECT_ID('contributions','U') IS NULL CREATE TABLE contributions(
 id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY DEFAULT NEWID(), cycle_id UNIQUEIDENTIFIER NOT NULL REFERENCES cycles(id), user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
 amount_paise BIGINT NOT NULL, idempotency_key NVARCHAR(100) NOT NULL UNIQUE, paid_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), UNIQUE(cycle_id,user_id));
IF OBJECT_ID('bids','U') IS NULL CREATE TABLE bids(
 id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY DEFAULT NEWID(), cycle_id UNIQUEIDENTIFIER NOT NULL REFERENCES cycles(id), user_id UNIQUEIDENTIFIER NOT NULL REFERENCES users(id),
 discount_pct INT NOT NULL CHECK(discount_pct>=0), created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), UNIQUE(cycle_id,user_id));
IF OBJECT_ID('ledger_entries','U') IS NULL CREATE TABLE ledger_entries(
 id BIGINT IDENTITY PRIMARY KEY, kitty_id UNIQUEIDENTIFIER NOT NULL REFERENCES kitties(id), cycle_id UNIQUEIDENTIFIER NULL REFERENCES cycles(id), user_id UNIQUEIDENTIFIER NULL REFERENCES users(id),
 entry_type VARCHAR(12) NOT NULL CHECK(entry_type IN('contribution','payout','dividend','penalty')), amount_paise BIGINT NOT NULL, created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF OBJECT_ID('audit_log','U') IS NULL CREATE TABLE audit_log(id BIGINT IDENTITY PRIMARY KEY, user_id UNIQUEIDENTIFIER NULL, action NVARCHAR(60) NOT NULL, ip VARCHAR(64) NULL, created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name='idx_members_user') CREATE INDEX idx_members_user ON kitty_members(user_id);
IF COL_LENGTH('users','city') IS NULL ALTER TABLE users ADD city NVARCHAR(80) NULL, state NVARCHAR(80) NULL;
IF OBJECT_ID('bank_accounts','U') IS NULL CREATE TABLE bank_accounts(
 user_id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY REFERENCES users(id), holder_name NVARCHAR(80) NOT NULL, bank_name NVARCHAR(80) NOT NULL,
 account_enc NVARCHAR(400) NOT NULL, account_last4 CHAR(4) NOT NULL, ifsc CHAR(11) NOT NULL, upi_id NVARCHAR(80) NULL,
 status VARCHAR(12) NOT NULL DEFAULT 'submitted' CHECK(status IN('submitted','verified','rejected')), updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
IF COL_LENGTH('cycles','anchor_hash') IS NULL ALTER TABLE cycles ADD anchor_hash CHAR(66) NULL, anchor_tx CHAR(66) NULL;
GO
SELECT name AS created_tables FROM sys.tables ORDER BY name;
