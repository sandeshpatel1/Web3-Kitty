SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRAN;
DECLARE @id CHAR(32)=$1,@uid UNIQUEIDENTIFIER,@cid UNIQUEIDENTIFIER,@kid UNIQUEIDENTIFIER,
 @amount BIGINT,@state VARCHAR(12),@method VARCHAR(10),@hash CHAR(66),@units BIGINT;
SELECT @uid=user_id,@cid=cycle_id,@amount=paise,@method=method,@hash=tx_hash,@units=units
 FROM payment_intents WITH(UPDLOCK,HOLDLOCK) WHERE id=@id AND status='verifying';
IF @uid IS NULL BEGIN COMMIT; RETURN; END;
IF EXISTS(SELECT 1 FROM payment_intents WHERE id=@id AND relay_nano IS NOT NULL AND
  (relay_receipt IS NULL OR relay_started IS NULL OR relay_reserved<>1 OR ton_network<>'testnet' OR chain_id<>11155111))
 BEGIN COMMIT; RETURN; END;
IF @method='ton' AND (@hash IS NULL OR @hash NOT LIKE 't:%') BEGIN COMMIT; RETURN; END;
IF @method='binance' AND NOT EXISTS(SELECT 1 FROM binance_orders
 WHERE ref=@id AND user_id=@uid AND status='PAID' AND amount*100=@units)
 BEGIN COMMIT; RETURN; END;
IF @method='wallet' AND NOT EXISTS(
 SELECT 1 FROM crypto_transactions t JOIN payment_intents i ON i.id=@id
 WHERE t.tx_hash=@hash AND t.status='confirmed' AND t.user_id=@uid AND t.amount_units=@units
 AND t.chain_id=i.chain_id AND t.token_address=i.token AND t.from_address=i.sender AND t.to_address=i.treasury
 AND t.from_address<>t.to_address AND t.purpose='test' AND t.kitty_id IS NULL)
 BEGIN COMMIT; RETURN; END;
SELECT @kid=kitty_id,@state=status FROM cycles WITH(UPDLOCK,HOLDLOCK) WHERE id=@cid;
IF @state<>'collecting' OR NOT EXISTS(
 SELECT 1 FROM kitties k JOIN kitty_members m ON m.kitty_id=k.id JOIN users u ON u.id=m.user_id
 WHERE k.id=@kid AND k.status='active' AND m.user_id=@uid AND k.contribution_paise=@amount
 AND ($2=0 OR u.kyc_status='verified'))
 OR EXISTS(SELECT 1 FROM contributions WHERE cycle_id=@cid AND user_id=@uid)
BEGIN
 UPDATE payment_intents SET status='review' WHERE id=@id;
 COMMIT; RETURN;
END;
INSERT INTO contributions(cycle_id,user_id,amount_paise,idempotency_key) VALUES(@cid,@uid,@amount,@id);
INSERT INTO ledger_entries(kitty_id,cycle_id,user_id,entry_type,amount_paise) VALUES(@kid,@cid,@uid,'contribution',@amount);
IF @method='wallet' UPDATE crypto_transactions SET purpose='contribution',kitty_id=@kid WHERE tx_hash=@hash;
UPDATE payment_intents SET status='settled',active=0,relay_reserved=0,settled_at=SYSUTCDATETIME() WHERE id=@id;
IF NOT EXISTS(SELECT 1 FROM kitty_members m WHERE m.kitty_id=@kid AND NOT EXISTS(
 SELECT 1 FROM contributions x WHERE x.cycle_id=@cid AND x.user_id=m.user_id))
 UPDATE cycles SET status='bidding' WHERE id=@cid;
COMMIT;