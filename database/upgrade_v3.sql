/* Run once in SSMS: adds on-chain anchor columns for closed cycles. Safe to re-run. */
USE KittyDb;
GO
IF COL_LENGTH('cycles','anchor_hash') IS NULL ALTER TABLE cycles ADD anchor_hash CHAR(66) NULL, anchor_tx CHAR(66) NULL;
GO
/* Make yourself the admin (put your own email): */
-- UPDATE users SET role='admin' WHERE email='you@example.com';
SELECT 'ok' AS upgrade_v3;
