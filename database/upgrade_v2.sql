/* Run once in SSMS on your existing KittyDb: adds profile fields and the bank_accounts table. Safe to re-run. */
USE KittyDb;
GO
IF COL_LENGTH('users','city') IS NULL ALTER TABLE users ADD city NVARCHAR(80) NULL, state NVARCHAR(80) NULL;
GO
IF OBJECT_ID('bank_accounts','U') IS NULL CREATE TABLE bank_accounts(
 user_id UNIQUEIDENTIFIER NOT NULL PRIMARY KEY REFERENCES users(id), holder_name NVARCHAR(80) NOT NULL, bank_name NVARCHAR(80) NOT NULL,
 account_enc NVARCHAR(400) NOT NULL, account_last4 CHAR(4) NOT NULL, ifsc CHAR(11) NOT NULL, upi_id NVARCHAR(80) NULL,
 status VARCHAR(12) NOT NULL DEFAULT 'submitted' CHECK(status IN('submitted','verified','rejected')), updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME());
GO
SELECT name AS tables_now FROM sys.tables ORDER BY name;
