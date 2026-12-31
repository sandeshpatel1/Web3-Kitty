import {testRelay,relayBlocker,deliver} from "./relay.js";
import {treasuryState,tonConfig,tonReceipts,matchTon} from "./ton.js";
import { Router } from "express";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { formatUnits } from "ethers";
import { query } from "./db.js";
import { requireAuth } from "./auth.js";
import { cfg, enabled, provider, verifyTx } from "./crypto.js";
import { configured, checkoutUrl, requestPay } from "./binanceClient.js";
import { quote, matches } from "./quote.js";

const r = Router();
r.use(requireAuth);
const sql = readFileSync(new URL("./settle.sql",import.meta.url),"utf8");
const kyc = () => Number(process.env.REQUIRE_KYC_FOR_CRYPTO === "1");
const test = [80002,11155111].includes(cfg.chainId);
const fail = (res,error,status=409) => res.status(status).json({error});
const find = async (id,user) => (await query(`SELECT i.*,DATEDIFF_BIG(second,'19700101',relay_started) AS broadcast_time, CONVERT(varchar(20),units) AS exact_units,
 DATEDIFF_BIG(second,'19700101',i.created_at) AS started,DATEDIFF_BIG(second,'19700101',expires_at) AS deadline,
 b.checkout,b.status AS merchant_status FROM payment_intents i LEFT JOIN binance_orders b ON b.ref=i.id
 WHERE i.id=$1 AND i.user_id=$2`,[id,user])).rows[0];
function current(i){
  if(i.relay_nano!=null){
    const relay=testRelay();
    if(!relay || relay.sender!==i.relay_sender || relay.recipient!==i.ton_recipient || i.ton_network!=="testnet") return false;
  }
  if(i.method==="ton"){const c=tonConfig();return !!c && i.ton_recipient===c.recipient && i.ton_network===c.network;}
  return i.method==="binance" ? configured() : enabled() && i.chain_id===cfg.chainId &&
    i.token===cfg.token.toLowerCase() && i.treasury===cfg.treasury.toLowerCase() && i.decimals===cfg.decimals;
}
function present(i){
  return {relayTon:i.relay_nano==null?null:formatUnits(String(i.relay_nano),9),relayStarted:!!i.relay_started,relayReceipt:i.relay_receipt,id:i.id,status:i.status,method:i.method,amount:formatUnits(i.exact_units,i.decimals),units:i.exact_units,
    paise:i.paise,asset:i.asset,rate:i.rate_paise,expires:Number(i.deadline)*1000,hash:i.tx_hash,
    network:i.method==="ton"?i.ton_network:cfg.chainName,tonRecipient:i.ton_recipient,test:i.method==="ton"?i.ton_network==="testnet":i.method==="wallet" && test,chainId:i.chain_id,token:i.token,treasury:i.treasury,sender:i.sender,
    available:current(i),checkout:i.merchant_status==="PENDING" ? i.checkout : null};
}
async function expire(){
  await query(`UPDATE payment_intents SET active=0,status='expired' WHERE status='open' AND expires_at<SYSUTCDATETIME();
   UPDATE i SET active=0,status='failed' FROM payment_intents i JOIN binance_orders b ON i.id=b.ref
    WHERE i.status='verifying' AND b.status IN ('EXPIRED','CANCELED','ERROR');`);
}
r.get("/",async(req,res)=>{
  await expire();
  const {rows}=await query("SELECT id,cycle_id FROM payment_intents WHERE user_id=$1 AND active=1",[req.user.sub]);
  res.json({relay:!!testRelay() && enabled(),ton:tonConfig()?.network || null,wallet:enabled() && (test || !!process.env.WALLET_RATE_PAISE),binance:configured() && !!process.env.BINANCE_RATE_PAISE,rows});
});
r.post("/",async(req,res)=>{
  const {cycleId,sender}=req.body||{}, user=req.user.sub;
  const cross=req.body?.method==="relay",method=cross?"wallet":req.body?.method;
  const relay=cross?testRelay():null;
  if(cross && !relay) return fail(res,"Sepolia to TON test relay unavailable");
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(cycleId) || !["wallet","binance","ton"].includes(method))
    return fail(res,"Invalid checkout",400);
  const wallet=method==="wallet",ton=method==="ton",tc=tonConfig();
  if(wallet && String(sender).toLowerCase()===cfg.treasury.toLowerCase()) return fail(res,"Use a different wallet from the treasury");
  const rate=Number(ton ? tc?.rate : wallet ? (test ? 10000 : process.env.WALLET_RATE_PAISE) : process.env.BINANCE_RATE_PAISE);
  if(ton ? !tc : wallet ? !enabled() || !/^0x[a-f0-9]{40}$/.test(sender) : !configured()) return fail(res,"Payment method unavailable");
  const {rows:[due]}=await query(`SELECT k.contribution_paise AS paise FROM cycles c JOIN kitties k ON k.id=c.kitty_id
    JOIN kitty_members m ON m.kitty_id=k.id JOIN users u ON u.id=m.user_id
    WHERE c.id=$1 AND m.user_id=$2 AND k.status='active' AND c.status='collecting'
    AND ($3=0 OR u.kyc_status='verified') AND NOT EXISTS(SELECT 1 FROM contributions WHERE cycle_id=c.id AND user_id=m.user_id)`,[cycleId,user,kyc()]);
  if(!due) return fail(res,"Check membership, KYC and unpaid cycle status");
  if(wallet && !(await query("SELECT 1 AS ok FROM wallets WHERE address=$1 AND user_id=$2",[sender,user])).rows.length)
    return fail(res,"Link this wallet first under Crypto payments");
  const decimals=ton?9:wallet?cfg.decimals:2;
  let units;
  try { units=quote(due.paise,rate,decimals); } catch { return fail(res,"A valid payment rate is required"); }
  if(method==="binance" && BigInt(units)>999999999n) return fail(res,"Order exceeds the merchant checkout limit");
  const nano=cross?quote(due.paise,relay.rate,9):null;
  if(cross && BigInt(nano)>1000000000n) return fail(res,"Test relay limit is 1 TON per checkout.");
  await expire();
  const id=randomBytes(16).toString("hex");
  try {
    await query(`INSERT INTO payment_intents(id,user_id,cycle_id,paise,method,asset,rate_paise,units,decimals,chain_id,token,treasury,sender,ton_recipient,ton_network,relay_nano,relay_sender)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,[id,user,cycleId,due.paise,method,ton?"TON":wallet?cfg.symbol:"USDT",rate,units,decimals,
      wallet?cfg.chainId:null,wallet?cfg.token.toLowerCase():null,wallet?cfg.treasury.toLowerCase():null,wallet?sender:null,ton||cross?tc.recipient:null,ton||cross?tc.network:null,nano,relay?.sender??null]);
  } catch(e){
    const old=(await query("SELECT id FROM payment_intents WHERE user_id=$1 AND cycle_id=$2 AND active=1",[user,cycleId])).rows[0];
    if(!old) throw e;
    return res.json(present(await find(old.id,user)));
  }
  res.json(present(await find(id,user)));
});
r.param("id",async(req,res,next,id)=>{
  if(!/^[a-f0-9]{32}$/.test(id)) return fail(res,"Invalid reference",400);
  req.intent=await find(id,req.user.sub);
  if(!req.intent) return fail(res,"Checkout unavailable",404);
  next();
});
r.get("/:id",async(req,res)=>{
  const i=req.intent;
  const data=present(i);
  if(i.status==="open" && i.relay_nano!=null && current(i))
    data.blocker=await relayBlocker(testRelay(),BigInt(i.relay_nano));
  res.json(data);
});
r.post("/:id/start",async(req,res)=>{
  const i=req.intent;
  if(i.status!=="open" || !current(i)) return fail(res,"Refresh checkout before continuing");
  if(i.relay_nano!=null){
    const reason=await relayBlocker(testRelay(),BigInt(i.relay_nano));
    if(reason) return fail(res,reason);
  }
  if(i.method==="ton"){
    const state=await treasuryState(tonConfig());
    if(state==="unavailable") return fail(res,"Could not check the TON treasury. Retry shortly.",503);
    if(state!=="active") return fail(res,"TON treasury is "+state+". Contact the administrator before sending. You can cancel this quote to choose another method.");
  }
  const {rows}=await query(`UPDATE payment_intents SET relay_reserved=CASE WHEN relay_nano IS NULL THEN 0 ELSE 1 END,status=CASE WHEN method='ton' THEN 'verifying' ELSE 'starting' END OUTPUT inserted.id
   WHERE id=$1 AND status='open' AND expires_at>SYSUTCDATETIME()
   AND (relay_nano IS NULL OR NOT EXISTS(SELECT 1 FROM payment_intents WITH(UPDLOCK,HOLDLOCK) WHERE relay_reserved=1))
   AND EXISTS(SELECT 1 FROM users WHERE id=$2 AND ($3=0 OR kyc_status='verified'))
   AND NOT EXISTS(SELECT 1 FROM contributions WHERE cycle_id=$4 AND user_id=$2)`,[i.id,req.user.sub,kyc(),i.cycle_id]);
  if(!rows.length) return fail(res,"Quote expired or unavailable. The test relay handles one checkout at a time.");
  if(i.method==="binance"){
    const amount=Number(i.exact_units)/100;
    let url;
    try {
      const result=await requestPay("v3/order",{env:{terminalType:"WEB"},merchantTradeNo:i.id,
        orderAmount:amount,currency:"USDT",orderExpireTime:Number(i.deadline)*1000,description:"Circle contribution",
        goodsDetails:[{goodsType:"02",goodsCategory:"Z000",referenceGoodsId:i.id,goodsName:"Circle contribution"}]});
      url=checkoutUrl(result.checkoutUrl);
    } catch {
      await query("UPDATE payment_intents SET status='review' WHERE id=$1",[i.id]);
      return fail(res,"Merchant order could not be verified. Contact support.",502);
    }
    await query(`SET XACT_ABORT ON; BEGIN TRAN;
      INSERT INTO binance_orders(ref,user_id,amount,checkout) VALUES($1,$2,$3,$4);
      UPDATE payment_intents SET status='verifying' WHERE id=$1; COMMIT;`,[i.id,req.user.sub,amount.toFixed(2),url]);
  }
  res.json(present(await find(i.id,req.user.sub)));
});

async function inspect(i,hash){
  if(!current(i)) return "Network settings changed";
  const receipt=await provider.getTransactionReceipt(hash);
  if(!receipt) return "Waiting for mining. Check the original hash again.";
  const tx=await provider.getTransaction(hash);
  const block=await provider.getBlock(receipt.blockNumber);
  const v=await verifyTx(hash,i.user_id);
  if(!tx || tx.from.toLowerCase()!==i.sender || tx.to?.toLowerCase()!==i.token ||
    tx.data.toLowerCase()!=="0xa9059cbb"+i.treasury.slice(2).padStart(64,"0")+BigInt(i.exact_units).toString(16).padStart(64,"0") ||
    !["pending","confirmed"].includes(v.status) || !matches(i,v,block.timestamp))
    return "Transfer does not match this quote. Do not send again. Contact support.";
  const {rows}=await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
    DECLARE @id CHAR(32)=$1,@hash CHAR(66)=$2,@ok INT=0;
    IF EXISTS(SELECT 1 FROM payment_intents WITH(UPDLOCK,HOLDLOCK) WHERE id=@id AND active=1
      AND (status='starting' OR (status='verifying' AND tx_hash=@hash)))
    AND NOT EXISTS(SELECT 1 FROM payment_intents WITH(UPDLOCK,HOLDLOCK) WHERE tx_hash=@hash AND id<>@id)
    AND NOT EXISTS(SELECT 1 FROM crypto_transactions WITH(UPDLOCK,HOLDLOCK) WHERE tx_hash=@hash AND
      (user_id<>$3 OR status NOT IN('pending','confirmed') OR purpose<>'test'))
    BEGIN
      UPDATE payment_intents SET tx_hash=@hash,status='verifying' WHERE id=@id;
      IF NOT EXISTS(SELECT 1 FROM crypto_transactions WHERE tx_hash=@hash)
        INSERT INTO crypto_transactions(user_id,tx_hash,chain_id,token_address,from_address,to_address,amount_units,block_number,status)
          SELECT user_id,@hash,chain_id,token,sender,treasury,units,$4,'pending' FROM payment_intents WHERE id=@id;
      IF $5=1 UPDATE crypto_transactions SET status='confirmed',confirmed_at=COALESCE(confirmed_at,SYSUTCDATETIME())
        WHERE tx_hash=@hash AND status='pending';
      SET @ok=1;
    END;
    COMMIT; SELECT @ok AS ok;`,[i.id,hash,i.user_id,v.block,Number(v.status==="confirmed")]);
  if(!rows[0]?.ok) return "Transfer already allocated or unavailable";
  if(v.status==="confirmed"){
    if(i.relay_nano!=null){
      const fresh=await find(i.id,i.user_id);
      if(!await deliver(fresh,query)) return;
    }
    await query(sql,[i.id,kyc()]);
  }
}
r.post("/:id/verify",async(req,res)=>{
  const i=req.intent, hash=String(req.body?.hash||"").trim().toLowerCase();
  if(i.status==="settled") return res.json(present(i));
  if(i.method!=="wallet" || !["starting","verifying"].includes(i.status) || !/^0x[a-f0-9]{64}$/.test(hash))
    return fail(res,"Invalid payment reference",400);
  const error=await inspect(i,hash);
  if(error) return fail(res,error);
  res.json(present(await find(i.id,req.user.sub)));
});
r.post("/:id/cancel",async(req,res)=>{
  const {rows}=await query(`UPDATE payment_intents SET active=0,relay_reserved=0,status='expired' OUTPUT inserted.id
    WHERE id=$1 AND (status='open' OR (method='wallet' AND status='starting' AND tx_hash IS NULL))`,[req.intent.id]);
  if(!rows.length) return fail(res,"Payment is already being processed");
  res.json({ok:true});
});
export function startMatching(){
  async function tick(){
    try {
      await expire();
      const tc=tonConfig();
      if(tc) try {
        const pending=(await query("SELECT id,user_id FROM payment_intents WHERE method='ton' AND status='verifying'")).rows;
        if(pending.length){
          const receipts=await tonReceipts(tc);
          for(const p of pending){
            const i=await find(p.id,p.user_id);
            if(!current(i)) continue;
            const match=matchTon(receipts,tc,i);
            if(match) await query("UPDATE payment_intents SET tx_hash=$1 WHERE id=$2 AND status='verifying' AND tx_hash IS NULL",["t:"+match.hash,i.id]);
            if(i.tx_hash || match) await query(sql,[i.id,kyc()]);
            else if(Date.now()>Number(i.deadline)*1000+120000)
              await query("UPDATE payment_intents SET status='review' WHERE id=$1 AND status='verifying' AND tx_hash IS NULL",[i.id]);
          }
        }
      } catch { console.warn("TON receipt verification retry"); }
      const {rows}=await query(`SELECT i.id,i.user_id FROM payment_intents i LEFT JOIN binance_orders b ON b.ref=i.id
       WHERE i.status='verifying' AND (i.method='wallet' OR b.status='PAID')`);
      for(const row of rows){
        try {
          const i=await find(row.id,row.user_id);
          if(i.method==="binance") await query(sql,[i.id,kyc()]);
          else await inspect(i,i.tx_hash);
        } catch {console.warn("Payment verification retry",row.id);}
      }
    } catch {console.warn("Check payment intent migration");}
    finally {setTimeout(tick,15000).unref();}
  }
  tick();
}
export default r;
