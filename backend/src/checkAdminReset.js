import "dotenv/config";
import {query} from "./db.js";
import {randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import argon2 from "argon2";

if(process.env.DB_SERVER!=="localhost" || process.env.DB_NAME!=="KittyDb" || process.env.APP_URL!=="http://localhost:5173" || process.env.NODE_ENV==="production")
  throw Error("Local development database only");
const actor=randomUUID(),target=randomUUID();
const password=randomUUID()+"Aa1", replacement=randomUUID()+"Aa2";
async function call(route,body,cookie,status){
  const response=await fetch("http://localhost:5173/api"+route,{
    method:body?"POST":"GET",redirect:"error",
    headers:{"Content-Type":"application/json",...(cookie?{cookie}:{})},body:body ? JSON.stringify(body) : undefined
  });
  assert.equal(response.status,status,route+" returned "+response.status);
  return {data:await response.json(),cookie:response.headers.get("set-cookie")?.split(";")[0],cache:response.headers.get("cache-control")};
}
const login=(id,pw=password,status=200)=>call("/auth/login",{email:id+"@example.invalid",password:pw},null,status);
const route="/super/users/"+target+"/reset-link";
try{
  for(const [id,role] of [[actor,"superadmin"],[target,"member"]])
    await query("INSERT users(id,name,email,phone,dob,password_hash,role) VALUES($1,'Reset test',$2,$3,'19900101',$4,$5)",
      [id,id+"@example.invalid",id.slice(-10),await argon2.hash(password),role]);
  const admin=(await login(actor)).cookie,member=(await login(target)).cookie;
  await call(route,{password},null,401);
  await call(route,{password},member,403);
  await call(route,{password:"incorrect"},admin,403);
  await call("/super/users/"+randomUUID()+"/reset-link",{password},admin,409);
  console.log("Access control and missing target checks passed");
  async function issue(){
    const response=await call(route,{password},admin,200);
    assert.equal(response.cache,"no-store");
    const url=new URL(response.data.link);
    assert.equal(url.origin,process.env.APP_URL);
    assert.ok(/^#reset=[a-f0-9]{64}$/.test(url.hash));
    return url.hash.slice(7);
  }
  const first=await issue(),second=await issue();
  const reset=(token,status)=>call("/auth/reset",{token,password:replacement},null,status);
  await reset(first,400);
  await call("/auth/me",null,member,200);
  await reset(second,200);
  await reset(second,400);
  await call("/auth/me",null,member,401);
  await login(target,password,401);
  await login(target,replacement);
  await call("/auth/me",null,admin,200);
  const {rows}=await query("SELECT action FROM audit_log WHERE user_id=$1 AND action LIKE 'admin_reset_link:%'",[actor]);
  assert.equal(rows.length,2);
  assert.ok(rows.every(row=>row.action.toLowerCase()==="admin_reset_link:"+target));
  console.log("Replacement, single use, password update, session revocation and audit checks passed");
} finally {
  await query(`SET XACT_ABORT ON; BEGIN TRAN;
    DELETE FROM password_resets WHERE user_id IN ($1,$2);
    DELETE FROM audit_log WHERE user_id IN ($1,$2);
    DELETE FROM users WHERE id IN ($1,$2) AND name='Reset test' AND email LIKE '%@example.invalid';
    COMMIT;`,[actor,target]);
}