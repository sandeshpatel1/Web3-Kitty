SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRAN;
IF COL_LENGTH('payment_intents','ton_recipient') IS NULL
BEGIN
 DECLARE @ck sysname=(SELECT name FROM sys.check_constraints WHERE parent_object_id=OBJECT_ID('payment_intents') AND definition LIKE '%method%' AND definition LIKE '%binance%');
 IF @ck IS NULL THROW 50001,'Payment method constraint missing',1;
 DECLARE @ddl nvarchar(500)=N'ALTER TABLE payment_intents DROP CONSTRAINT '+QUOTENAME(@ck);
 EXEC sp_executesql @ddl;
 ALTER TABLE payment_intents ADD CONSTRAINT ck_payment_method CHECK(method IN ('wallet','binance','ton'));
 ALTER TABLE payment_intents ADD ton_recipient VARCHAR(48) NULL,ton_network VARCHAR(8) NULL;
END;
COMMIT;