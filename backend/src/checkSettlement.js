import { readFileSync } from "node:fs";
import { query } from "./db.js";
import assert from "node:assert/strict";
const sql=readFileSync(new URL("./settle.sql", import.meta.url),"utf8");
// Each execution gets its own variable scope. Never commit test data.
const run = n => "EXEC sp_executesql N'"+sql.replaceAll("'","''").replace("$1","@ref"+n).replace("$2","1")+"',N'@ref"+n+" char(32)',@ref"+n+"=@p"+n+";";
const result=await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
DECLARE @a uniqueidentifier=NEWID(),@b uniqueidentifier=NEWID(),@k uniqueidentifier=NEWID(),@c uniqueidentifier=NEWID(),
 @p1 char(32)=REPLACE(NEWID(),'-',''),@p2 char(32)=REPLACE(NEWID(),'-',''),@h char(66)='0x'+REPLACE(NEWID(),'-','')+REPLACE(NEWID(),'-','');
INSERT users(id,name,email,phone,dob,password_hash,kyc_status) VALUES
 (@a,'Fixture',@p1+'@example.invalid',LEFT(@p1,10),'19900101','disabled','verified'),
 (@b,'Fixture',@p2+'@example.invalid',LEFT(@p2,10),'19900101','disabled','verified');
INSERT kitties(id,name,created_by,contribution_paise,frequency,max_members,status) VALUES(@k,'Fixture',@a,10000,'monthly',2,'active');
INSERT kitty_members(kitty_id,user_id) VALUES(@k,@a),(@k,@b);
INSERT cycles(id,kitty_id,cycle_no,due_date,status) VALUES(@c,@k,1,GETDATE(),'collecting');
INSERT payment_intents(id,user_id,cycle_id,paise,method,asset,rate_paise,units,decimals,status)
 VALUES(@p1,@a,@c,10000,'binance','USDT',10000,100,2,'verifying');
INSERT binance_orders(ref,user_id,amount,checkout,status) VALUES(@p1,@a,1,'fixture','PENDING');
${run(1)}
IF EXISTS(SELECT 1 FROM contributions WHERE cycle_id=@c) THROW 50000,'Unpaid settlement',1;
UPDATE binance_orders SET status='PAID' WHERE ref=@p1;
${run(1)}
${run(1)}
IF NOT EXISTS(SELECT 1 FROM cycles WHERE id=@c AND status='collecting') THROW 50000,'Premature bidding',1;
INSERT payment_intents(id,user_id,cycle_id,paise,method,asset,rate_paise,units,decimals,status,chain_id,token,sender,treasury,tx_hash)
 VALUES(@p2,@b,@c,10000,'wallet','mUSDC',10000,1000000,6,'verifying',11155111,'token','payer','treasury',@h);
INSERT crypto_transactions(user_id,tx_hash,chain_id,token_address,from_address,to_address,amount_units,status)
 VALUES(@b,@h,11155111,'token','payer','treasury',999999,'confirmed');
${run(2)}
IF EXISTS(SELECT 1 FROM contributions WHERE cycle_id=@c AND user_id=@b) THROW 50000,'Underpayment',1;
UPDATE crypto_transactions SET amount_units=1000000 WHERE tx_hash=@h;
${run(2)}
${run(2)}
SELECT (SELECT COUNT(*) FROM ledger_entries WHERE cycle_id=@c) AS journal_count,
 (SELECT COUNT(*) FROM contributions WHERE cycle_id=@c) AS payments,
 (SELECT status FROM cycles WHERE id=@c) AS state,
 (SELECT COUNT(*) FROM payment_intents WHERE cycle_id=@c AND status='settled') AS settled;
ROLLBACK;`);
assert.deepEqual({...result.rows[0]},{journal_count:2,payments:2,state:"bidding",settled:2});
console.log("SQL settlement checks passed. Fixture transaction rolled back.");