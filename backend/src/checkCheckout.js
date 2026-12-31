import {query} from "./db.js";
import {randomUUID,randomBytes} from "node:crypto";
import argon2 from "argon2";
import assert from "node:assert/strict";
if(process.env.DB_SERVER!=="localhost" || process.env.CHAIN_ID!=="11155111") throw Error("Local Sepolia fixture only");
const [u,k,c]=Array.from({length:3},()=>randomUUID());
const email=u+"@example.invalid",password=randomUUID()+"Aa1",sender="0x"+randomBytes(20).toString("hex");
let cookie;
async function call(path,data,status=200){
 const res=await fetch("http://localhost:5173/api"+path,{method:data?"POST":"GET",headers:{"Content-Type":"application/json",...(cookie?{cookie}:{})},body:data?JSON.stringify(data):undefined});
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
 await call("/cycles/"+c+"/contribute",{},410);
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
 await call(url+"/cancel",{});
 assert.equal((await call(path)).rows.length,0);
 console.log("Login, amount override protection, idempotency, resume, start, invalid hash and cancellation passed");
} finally {
 await query(`SET XACT_ABORT ON; BEGIN TRAN;
 DELETE FROM payment_intents WHERE cycle_id=$1 AND user_id=$2;
 DELETE FROM wallets WHERE user_id=$2 AND address=$3;
 DELETE FROM cycles WHERE id=$1 AND kitty_id=$4;
 DELETE FROM kitty_members WHERE kitty_id=$4 AND user_id=$2;
 DELETE FROM kitties WHERE id=$4 AND created_by=$2;
 DELETE FROM audit_log WHERE user_id=$2;
 DELETE FROM users WHERE id=$2 AND email=$5; COMMIT;`,[c,u,sender,k,email]);
}