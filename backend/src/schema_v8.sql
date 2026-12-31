SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRAN;
IF COL_LENGTH('payment_intents','relay_nano') IS NULL
BEGIN
 ALTER TABLE payment_intents ADD relay_nano BIGINT NULL, relay_sender VARCHAR(48) NULL,
   relay_started DATETIME2 NULL, relay_receipt CHAR(64) NULL, relay_reserved BIT NOT NULL DEFAULT 0;
END;
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('payment_intents') AND name='unique_relay_receipt')
 EXEC('CREATE UNIQUE INDEX unique_relay_receipt ON payment_intents(relay_receipt) WHERE relay_receipt IS NOT NULL');
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('payment_intents') AND name='single_test_relay')
 EXEC('CREATE UNIQUE INDEX single_test_relay ON payment_intents(relay_reserved) WHERE relay_reserved=1');
COMMIT;