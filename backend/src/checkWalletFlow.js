import "dotenv/config";
import "express-async-errors";
import express from "express";
import cookieParser from "cookie-parser";
import {Interface} from "ethers";
import {cfg,provider} from "./crypto.js";
import intents from "./intents.js";
import auth from "./auth.js";
import {query} from "./db.js";
import {randomUUID,randomBytes} from "node:crypto";
import argon2 from "argon2";
import assert from "node:assert/strict";
if(process.env.DB_SERVER!=="localhost" || process.env.CHAIN_ID!=="11155111") throw Error("Local Sepolia fixture only");
const [u,k,c]=Array.from({length:3},()=>randomUUID());
const email=u+"@example.invalid",password=randomUUID()+"Aa1",sender="0x"+randomBytes(20).toString("hex");
const hash="0x"+randomBytes(32).toString("hex");
const abi=new Interface(["function transfer(address,uint256)","event Transfer(address indexed from,address indexed to,uint256 value)"]);
const event=abi.encodeEventLog("Transfer",[sender,cfg.treasury,1000000]);
provider.getTransactionReceipt=async()=>({blockNumber:12345,status:1,logs:[{...event,address:cfg.token}],confirmations:async()=>cfg.minConf});
provider.getBlock=async()=>({timestamp:Math.floor(Date.now()/1000)});
provider.getTransaction=async()=>({from:sender,to:cfg.token,data:abi.encodeFunctionData("transfer",[cfg.treasury,1000000])});
const app=express();
app.use(express.json(),cookieParser());
app.use("/api/auth",auth);
app.use("/api/payment-intents",intents);
const server=app.listen(0,"127.0.0.1");
let cookie;
async function call(path,data,status=200){
 const res=await fetch("http://127.0.0.1:"+server.address().port+"/api"+path,{method:data?"POST":"GET",headers:{"Content-Type":"application/json",...(cookie?{cookie}:{})},body:data?JSON.stringify(data):undefined});
 console.log(path,res.status); const json=await res.json().catch(()=>({}));
 assert.equal(res.status,status,path+" "+(json.error||""));
 if(path==="/auth/login") cookie=res.headers.get("set-cookie").split(";")[0];
 return json;
}
try{
 await query(`SET XACT_ABORT ON; BEGIN TRAN;
 INSERT users(id,name,email,phone,dob,password_hash,kyc_status) VALUES($1,'Checkout fixture',$2,$3,'19900101',$4,'verified');
 INSERT kitties(id,name,created_by,contribution_paise,frequency,max_members,status) VALUES($5,'Checkout fixture',$1,10000,'monthly',2,'active');
 INSERT kitty_members(kitty_id,user_id) VALUES($5,$1);
 INSERT cycles(id,kitty_id,cycle_no,due_date,status) VALUES($6,$5,1,GETDATE(),'collecting');
 INSERT wallets(user_id,address,chain_id) VALUES($1,$7,11155111); COMMIT;`,
 [u,email,"8"+String(Math.floor(Math.random()*1e9)).padStart(9,"0"),await argon2.hash(password),k,c,sender]);
 await call("/auth/login",{email,password});

 const path="/payment-intents",body={cycleId:c,method:"wallet",sender,amount:1};
 const first=await call(path,body);
 assert.equal(first.units,"1000000");
 assert.equal((await call(path,body)).id,first.id);
 assert.equal((await call(path)).rows.length,1);
 const url=path+"/"+first.id;
 assert.equal((await call(url)).status,"open");
 assert.equal((await call(url+"/start",{})).status,"starting");
 await call(url+"/start",{},409);
 await call(url+"/verify",{hash:"bad"},400);
 assert.equal((await call(url+"/verify",{hash})).status,"settled");
 assert.equal((await call(url+"/verify",{hash})).status,"settled");
 const result=await query("SELECT amount_paise FROM ledger_entries WHERE cycle_id=$1 AND user_id=$2",[c,u]);
 assert.equal(result.rows.length,1);
 assert.equal(Number(result.rows[0].amount_paise),10000);
 assert.equal((await call(path)).rows.length,0);
 console.log("Simulated ERC-20 receipt, real SQL matching and replay passed");
} finally {
 server.close();
 await query(`SET XACT_ABORT ON; BEGIN TRAN;
 DELETE FROM ledger_entries WHERE cycle_id=$1 AND user_id=$2;
 DELETE FROM contributions WHERE cycle_id=$1 AND user_id=$2;
 DELETE FROM crypto_transactions WHERE user_id=$2 AND tx_hash=$6;
 DELETE FROM payment_intents WHERE cycle_id=$1 AND user_id=$2;
 DELETE FROM wallets WHERE user_id=$2 AND address=$3;
 DELETE FROM cycles WHERE id=$1 AND kitty_id=$4;
 DELETE FROM kitty_members WHERE kitty_id=$4 AND user_id=$2;
 DELETE FROM kitties WHERE id=$4 AND created_by=$2;
 DELETE FROM audit_log WHERE user_id=$2;
 DELETE FROM users WHERE id=$2 AND email=$5; COMMIT;`,[c,u,sender,k,email,hash]);
}